import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import {
  analyzeResume,
  draftResearchPrompt,
  extractResumeText,
  getConfiguredModels,
  getModelErrorCategory,
  getModelErrorMessage,
  getModelReadiness,
  isModelConfigured
} from "../services/resume.service.js";
import {
  modelIdSchema,
  researchRequestSchema,
  resumeProfileSchema
} from "../services/research.schemas.js";
import {
  getResearchSynthesisErrorMessage,
  getTavilyErrorMessage,
  researchCompanies,
  ResearchResultsError,
  ResearchSynthesisError,
  TavilySearchError
} from "../services/company-research.agent.js";
import { findOrCreateCompanyLead } from "../services/company-leads.service.js";

const resumeFileNameSchema = z.string().trim().min(1).max(180).refine(
  (fileName) => /\.(pdf|docx)$/i.test(fileName),
  "Upload a PDF or DOCX resume."
);
export const getModels: RequestHandler = (_req, res) => {
  res.json(getModelReadiness());
};

export const getResume: RequestHandler = async (req, res, next) => {
  try {
    const resume = await prisma.resume.findUnique({
      where: { userId: req.session.userId! },
      select: { fileName: true, profile: true, updatedAt: true }
    });
    if (!resume) {
      res.json({ resume: null });
      return;
    }

    const profile = resumeProfileSchema.parse(resume.profile);
    res.json({
      resume: {
        fileName: resume.fileName,
        profile,
        suggestedPrompt: draftResearchPrompt(profile),
        updatedAt: resume.updatedAt
      }
    });
  } catch (error) {
    next(error);
  }
};

export const uploadResume: RequestHandler = async (req, res, next) => {
  try {
    if (getConfiguredModels().length === 0) {
      res.status(503).json({ error: "Configure OPENAI_API_KEY or GEMINI_API_KEY in server/.env to analyze a resume." });
      return;
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: "Upload a PDF or DOCX resume." });
      return;
    }

    let rawFileName = req.header("x-resume-name") ?? "";
    try {
      rawFileName = decodeURIComponent(rawFileName);
    } catch {
      res.status(400).json({ error: "The uploaded file name is invalid." });
      return;
    }
    const fileName = resumeFileNameSchema.safeParse(rawFileName);
    if (!fileName.success) {
      res.status(400).json({ error: fileName.error.issues[0]?.message ?? "Choose a PDF or DOCX file." });
      return;
    }
    const modelId = modelIdSchema.safeParse(req.header("x-ai-model"));
    if (!modelId.success) {
      res.status(400).json({ error: "Select a supported AI model before uploading your resume." });
      return;
    }
    if (!isModelConfigured(modelId.data)) {
      res.status(400).json({ error: "The selected model's provider API key is not configured in server/.env." });
      return;
    }

    const mimeType = req.header("content-type")?.split(";")[0]?.trim();
    const supportedTypes: Record<string, RegExp> = {
      "application/pdf": /\.pdf$/i,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": /\.docx$/i
    };
    if (!mimeType || !supportedTypes[mimeType]?.test(fileName.data)) {
      res.status(400).json({ error: "The file extension and file type do not match." });
      return;
    }

    const text = await extractResumeText(req.body, mimeType);
    let profile: Awaited<ReturnType<typeof analyzeResume>>;
    try {
      profile = await analyzeResume(text, modelId.data);
    } catch (error) {
      console.error("Resume analysis provider request failed.", {
        modelId: modelId.data,
        category: getModelErrorCategory(error)
      });
      res.status(502).json({
        error: getModelErrorMessage(error, modelId.data)
      });
      return;
    }
    const resume = await prisma.resume.upsert({
      where: { userId: req.session.userId! },
      create: {
        userId: req.session.userId!,
        fileName: fileName.data,
        profile,
        chunks: [text]
      },
      update: {
        fileName: fileName.data,
        profile,
        chunks: [text]
      },
      select: { fileName: true, profile: true, chunks: true, updatedAt: true }
    });
    const storedProfile = resumeProfileSchema.parse(resume.profile);
    res.status(201).json({
      resume: {
        fileName: resume.fileName,
        profile: storedProfile,
        suggestedPrompt: draftResearchPrompt(storedProfile),
        updatedAt: resume.updatedAt
      }
    });
  } catch (error) {
    if (error instanceof Error && /resume file|readable text|resume text/i.test(error.message)) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
};

export const runResearch: RequestHandler = async (req, res, next) => {
  try {
    const input = researchRequestSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Check the prompt, selected model, and research filters." });
      return;
    }
    if (!isModelConfigured(input.data.modelId)) {
      res.status(400).json({ error: "The selected model's provider API key is not configured in server/.env." });
      return;
    }
    if (getConfiguredModels().length === 0 || !env.TAVILY_API_KEY) {
      res.status(503).json({
        error: "Company research is not configured. Add OPENAI_API_KEY or GEMINI_API_KEY, and TAVILY_API_KEY to server/.env."
      });
      return;
    }
    const resume = await prisma.resume.findUnique({
      where: { userId: req.session.userId! },
      select: { profile: true }
    });
    if (!resume) {
      res.status(409).json({ error: "Upload a resume before starting company research." });
      return;
    }
    const profile = resumeProfileSchema.parse(resume.profile);
    const researchRun = await prisma.researchRun.create({
      data: {
        userId: req.session.userId!,
        prompt: input.data.prompt,
        filters: input.data.filters,
        modelId: input.data.modelId,
        status: "PENDING"
      }
    });
    let companies: Awaited<ReturnType<typeof researchCompanies>>;
    try {
      companies = await researchCompanies({
        profile,
        prompt: input.data.prompt,
        filters: input.data.filters,
        modelId: input.data.modelId
      });
    } catch (error) {
      const errorMessage = error instanceof TavilySearchError
        ? getTavilyErrorMessage(error)
        : error instanceof ResearchSynthesisError
          ? getResearchSynthesisErrorMessage(error)
          : error instanceof ResearchResultsError
            ? error.message
            : getModelErrorMessage(error, input.data.modelId);
      console.error("Company research provider request failed.", {
        modelId: input.data.modelId,
        category: error instanceof TavilySearchError
          ? `tavily_${error.category}`
          : error instanceof ResearchSynthesisError
            ? `synthesis_${error.category}`
            : error instanceof ResearchResultsError
              ? "empty_search_results"
              : getModelErrorCategory(error)
      });
      await prisma.researchRun.update({
        where: { id: researchRun.id },
        data: { status: "FAILED", error: errorMessage }
      });
      res.status(502).json({
        error: errorMessage
      });
      return;
    }

    const run = await prisma.$transaction(async (transaction) => {
      const uniqueResults: Array<{
        company: (typeof companies)[number];
        saved: Awaited<ReturnType<typeof findOrCreateCompanyLead>>;
      }> = [];
      for (const company of companies) {
        const saved = await findOrCreateCompanyLead(
          transaction,
          req.session.userId!,
          { ...company, evidence: company.evidence }
        );
        const existingIndex = uniqueResults.findIndex((result) => result.saved.lead.id === saved.lead.id);
        if (existingIndex === -1) {
          uniqueResults.push({ company, saved });
        } else if (company.score > uniqueResults[existingIndex]!.company.score) {
          uniqueResults[existingIndex] = {
            company,
            saved: { ...saved, seenBefore: uniqueResults[existingIndex]!.saved.seenBefore }
          };
        }
      }

      return transaction.researchRun.update({
        where: { id: researchRun.id },
        data: {
          status: "COMPLETED",
          error: null,
          companies: {
            create: uniqueResults.map(({ company, saved }) => ({
              ...company,
              leadId: saved.lead.id,
              seenBefore: saved.seenBefore,
              evidence: company.evidence
            }))
          }
        },
        include: {
          companies: {
            orderBy: { score: "desc" },
            include: { lead: { select: { id: true, status: true } } }
          }
        }
      });
    });
    res.status(201).json({ run });
  } catch (error) {
    next(error);
  }
};

export const getResearchRuns: RequestHandler = async (req, res, next) => {
  try {
    await prisma.researchRun.updateMany({
      where: {
        userId: req.session.userId!,
        status: "PENDING",
        createdAt: { lt: new Date(Date.now() - 30 * 60 * 1000) }
      },
      data: {
        status: "FAILED",
        error: "This research run did not finish. You can reopen it and try again."
      }
    });
    const runs = await prisma.researchRun.findMany({
      where: { userId: req.session.userId! },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        prompt: true,
        filters: true,
        modelId: true,
        status: true,
        error: true,
        createdAt: true,
        _count: { select: { companies: true } }
      }
    });
    res.json({ runs });
  } catch (error) {
    next(error);
  }
};

export const getResearchRun: RequestHandler = async (req, res, next) => {
  try {
    const runId = z.string().cuid().safeParse(req.params.runId);
    if (!runId.success) {
      res.status(400).json({ error: "This research run could not be found." });
      return;
    }

    const run = await prisma.researchRun.findFirst({
      where: { id: runId.data, userId: req.session.userId! },
      include: {
        companies: {
          orderBy: { score: "desc" },
          include: { lead: { select: { id: true, status: true } } }
        }
      }
    });
    if (!run) {
      res.status(404).json({ error: "This research run could not be found." });
      return;
    }
    res.json({ run });
  } catch (error) {
    next(error);
  }
};
