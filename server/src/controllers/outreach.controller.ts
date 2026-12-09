import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../config/database.js";
import { resumeProfileSchema } from "../services/research.schemas.js";
import {
  discoverCompanyPeople,
  findEmailForContact,
  generateOutreachEmail,
  getCompanyOutreachDetail,
  getContactOutKey,
  resolveOutreachModelId,
  saveContactEmail,
  saveDiscoveredContacts,
  sendOutreachEmail
} from "../services/outreach.service.js";
import { getTavilyErrorMessage, TavilySearchError } from "../services/company-research.agent.js";
import { getModelErrorMessage } from "../services/resume.service.js";
import { hasPremiumAccess } from "../services/subscription.service.js";

const idSchema = z.string().trim().min(1).max(64);

const discoverSchema = z.object({
  modelId: z.string().trim().min(1).max(120).optional(),
  maxContacts: z.number().int().min(1).max(8).default(6)
}).strict();

const draftSchema = z.object({
  contactId: z.string().trim().min(1).max(64),
  modelId: z.string().trim().min(1).max(120).optional()
}).strict();

const emailSchema = z.object({
  email: z.string().trim().email().max(320).optional()
}).strict();

const sendSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10_000),
  coverLetter: z.string().trim().max(12_000).optional(),
  followUpSubject: z.string().trim().max(200).optional(),
  followUpBody: z.string().trim().max(4_000).optional(),
  followUpDays: z.number().int().min(1).max(30).default(4)
}).strict();

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export const getCompanyDetail: RequestHandler = async (req, res, next) => {
  try {
    const leadId = idSchema.safeParse(param(req.params.leadId));
    if (!leadId.success) {
      res.status(400).json({ error: "Choose a valid company." });
      return;
    }
    const detail = await getCompanyOutreachDetail(req.session.userId!, leadId.data);
    if (!detail) {
      res.status(404).json({ error: "Company not found." });
      return;
    }
    res.json(detail);
  } catch (error) {
    next(error);
  }
};

export const discoverContacts: RequestHandler = async (req, res, next) => {
  try {
    const leadId = idSchema.safeParse(param(req.params.leadId));
    const input = discoverSchema.safeParse(req.body ?? {});
    if (!leadId.success || !input.success) {
      res.status(400).json({ error: "Choose a valid company and try again." });
      return;
    }

    const userId = req.session.userId!;
    const [lead, resume] = await Promise.all([
      prisma.companyLead.findFirst({ where: { id: leadId.data, userId } }),
      prisma.resume.findUnique({ where: { userId } })
    ]);
    if (!lead) {
      res.status(404).json({ error: "Company not found." });
      return;
    }
    if (!resume) {
      res.status(409).json({ error: "Upload a resume before finding people." });
      return;
    }

    const profile = resumeProfileSchema.parse(resume.profile);
    const detail = await getCompanyOutreachDetail(userId, leadId.data);
    if (!detail) {
      res.status(404).json({ error: "Company not found." });
      return;
    }

    const modelId = await resolveOutreachModelId(userId, leadId.data, input.data.modelId ?? detail.modelId);
    let people;
    try {
      people = await discoverCompanyPeople({
        companyName: lead.name,
        website: lead.website,
        industry: lead.industry,
        location: lead.location,
        prompt: detail.prompt,
        profile,
        modelId
      });
    } catch (error) {
      if (error instanceof TavilySearchError) {
        res.status(502).json({ error: getTavilyErrorMessage(error) });
        return;
      }
      res.status(502).json({
        error: error instanceof Error ? error.message : getModelErrorMessage(error, modelId)
      });
      return;
    }

    if (people.length === 0) {
      res.status(404).json({ error: "No named people were verified from public sources for this company. Try another company or search again later." });
      return;
    }

    const apiKey = (await hasPremiumAccess(userId)) ? await getContactOutKey(userId) : null;
    const saved = await saveDiscoveredContacts({
      userId,
      leadId: leadId.data,
      companyName: lead.name,
      website: lead.website,
      people: people.slice(0, input.data.maxContacts),
      apiKey
    });
    const updated = await getCompanyOutreachDetail(userId, leadId.data);
    res.json({
      ...updated,
      discovered: people.slice(0, input.data.maxContacts).length,
      emailsFound: saved.emailsFound,
      warnings: saved.warnings
    });
  } catch (error) {
    next(error);
  }
};

export const findContactEmail: RequestHandler = async (req, res, next) => {
  try {
    const leadId = idSchema.safeParse(param(req.params.leadId));
    const contactId = idSchema.safeParse(param(req.params.contactId));
    const input = emailSchema.safeParse(req.body ?? {});
    if (!leadId.success || !contactId.success || !input.success) {
      res.status(400).json({ error: "Choose a valid contact and enter a valid email address." });
      return;
    }
    const contact = await prisma.contact.findFirst({
      where: { id: contactId.data, companyLeadId: leadId.data, userId: req.session.userId! },
      select: { id: true }
    });
    if (!contact) {
      res.status(404).json({ error: "Contact not found for this company." });
      return;
    }

    const userId = req.session.userId!;
    const updated = input.data.email
      ? await saveContactEmail({
          userId,
          leadId: leadId.data,
          contactId: contactId.data,
          email: input.data.email
        })
      : await findEmailForContact(userId, contactId.data);
    const detail = await getCompanyOutreachDetail(userId, leadId.data);
    res.json({ contact: updated, detail });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Could not find an email for this contact."
    });
  }
};

export const draftContactEmail: RequestHandler = async (req, res, next) => {
  try {
    const leadId = idSchema.safeParse(param(req.params.leadId));
    const contactId = idSchema.safeParse(param(req.params.contactId));
    const input = draftSchema.safeParse(req.body ?? {});
    if (!leadId.success || !contactId.success || !input.success) {
      res.status(400).json({ error: "Choose a valid contact and try again." });
      return;
    }

    const userId = req.session.userId!;
    const detail = await getCompanyOutreachDetail(userId, leadId.data);
    if (!detail) {
      res.status(404).json({ error: "Company not found." });
      return;
    }
    const contact = detail.contacts.find((item) => item.id === contactId.data);
    if (!contact) {
      res.status(404).json({ error: "Contact not found for this company." });
      return;
    }

    const modelId = await resolveOutreachModelId(userId, leadId.data, input.data.modelId ?? detail.modelId);
    const draft = await generateOutreachEmail({
      userId,
      leadId: leadId.data,
      contactId: contactId.data,
      modelId
    });
    res.json({ draft, modelId });
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : "Could not write an email for this contact."
    });
  }
};

export const sendContactEmail: RequestHandler = async (req, res, next) => {
  try {
    const leadId = idSchema.safeParse(param(req.params.leadId));
    const contactId = idSchema.safeParse(param(req.params.contactId));
    const input = sendSchema.safeParse(req.body);
    if (!leadId.success || !contactId.success || !input.success) {
      res.status(400).json({ error: "Check the email subject and body before sending." });
      return;
    }

    const result = await sendOutreachEmail({
      userId: req.session.userId!,
      leadId: leadId.data,
      contactId: contactId.data,
      ...input.data
    });
    res.status(201).json({
      message: result.message,
      followUp: result.followUp
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Could not send this email."
    });
  }
};
