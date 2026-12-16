import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../config/database.js";
import { bumpCacheVersion } from "../services/cache.service.js";
import {
  getConfiguredModels,
  getModelErrorMessage,
  isModelConfigured
} from "../services/resume.service.js";
import {
  getTavilyErrorMessage,
  isWebSearchConfigured,
  TavilySearchError
} from "../services/company-research.agent.js";
import {
  assertResearchAllowed,
  invalidateBillingCache,
  ResearchLimitError
} from "../services/subscription.service.js";
import {
  findLead,
  LeadFinderError,
  leadFinderSaveSchema,
  saveLeadFinderPeople,
  validateLeadFinderQuery
} from "../services/lead-finder.service.js";

const discoverSchema = z.object({
  input: z.string().trim().min(2).max(500),
  modelId: z.string().trim().min(1).max(120).optional()
}).strict();

export const discoverLeadFinder: RequestHandler = async (req, res, next) => {
  try {
    const parsed = discoverSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Paste a LinkedIn URL, company website, person name, or company name (2–500 characters)."
      });
      return;
    }

    try {
      validateLeadFinderQuery(parsed.data.input);
    } catch (error) {
      if (error instanceof LeadFinderError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }

    const userId = req.session.userId!;
    try {
      await assertResearchAllowed(userId);
    } catch (limitError) {
      if (limitError instanceof ResearchLimitError) {
        res.status(limitError.status).json({
          error: limitError.message,
          code: limitError.code,
          details: limitError.details
        });
        return;
      }
      throw limitError;
    }

    if (!isWebSearchConfigured()) {
      res.status(503).json({
        error: "Lead Finder is not configured. Add TINYFISH_API_KEY, STEEL_API_KEY, or TAVILY_API_KEY to server/.env."
      });
      return;
    }
    if (getConfiguredModels().length === 0) {
      res.status(503).json({
        error: "Lead Finder needs an AI model. Add OPENAI_API_KEY or GEMINI_API_KEY to server/.env."
      });
      return;
    }
    if (parsed.data.modelId && !isModelConfigured(parsed.data.modelId)) {
      res.status(400).json({ error: "The selected model's provider API key is not configured in server/.env." });
      return;
    }

    const modelId = parsed.data.modelId ??
      getConfiguredModels().find((model) => model.id === "google/gemini-2.5-flash")?.id ??
      getConfiguredModels()[0]!.id;
    const cleanQuery = parsed.data.input.trim().replace(/\s+/g, " ");
    const run = await prisma.researchRun.create({
      data: {
        userId,
        prompt: `Lead Finder: ${cleanQuery.slice(0, 240)}`,
        filters: { mode: "lead-finder" },
        modelId,
        status: "PENDING"
      }
    });
    await bumpCacheVersion("runs", userId);
    await invalidateBillingCache(userId);

    let result;
    try {
      result = await findLead({
        userId,
        query: parsed.data.input,
        modelId
      });
    } catch (error) {
      const friendly = error instanceof LeadFinderError
        ? error.message
        : error instanceof TavilySearchError
          ? getTavilyErrorMessage(error)
          : getModelErrorMessage(error, modelId);
      await prisma.researchRun.update({
        where: { id: run.id },
        data: { status: "FAILED", error: friendly }
      });
      await bumpCacheVersion("runs", userId);
      if (error instanceof LeadFinderError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      res.status(502).json({ error: friendly });
      return;
    }

    await prisma.researchRun.update({
      where: { id: run.id },
      data: { status: "COMPLETED", error: null }
    });
    await bumpCacheVersion("runs", userId);
    res.json({ result });
  } catch (error) {
    next(error);
  }
};

export const saveLeadFinderResult: RequestHandler = async (req, res, next) => {
  try {
    const input = leadFinderSaveSchema.safeParse(req.body ?? {});
    if (!input.success) {
      res.status(400).json({ error: "Check the selected company and people, then try again." });
      return;
    }
    const saved = await saveLeadFinderPeople(req.session.userId!, input.data);
    res.status(201).json(saved);
  } catch (error) {
    if (error instanceof LeadFinderError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  }
};
