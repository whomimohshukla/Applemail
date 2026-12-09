import { Router, raw } from "express";
import {
  getModels,
  getResearchRun,
  getResearchRuns,
  getResearchPreferences,
  getResume,
  runResearch,
  uploadResume,
  updateResearchPreferences,
  updateResumeProfile
} from "../controllers/research.controller.js";
import { getCompanyLeads, updateCompanyLeadStatus } from "../controllers/company-leads.controller.js";
import {
  discoverContacts,
  draftContactEmail,
  findContactEmail,
  getCompanyDetail,
  polishContactEmail,
  sendContactEmail
} from "../controllers/outreach.controller.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requirePremium } from "../middleware/require-premium.js";
import { outreachRateLimiter, researchRateLimiter, resumeUploadRateLimiter } from "../middleware/rate-limit.js";

export const researchRouter = Router();

researchRouter.use(requireAuth);
researchRouter.get("/models", getModels);
researchRouter.get("/resume", getResume);
researchRouter.patch("/resume/profile", updateResumeProfile);
researchRouter.get("/preferences", getResearchPreferences);
researchRouter.put("/preferences", updateResearchPreferences);
researchRouter.post(
  "/resume",
  resumeUploadRateLimiter,
  raw({
    type: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ],
    limit: "8mb"
  }),
  uploadResume
);
researchRouter.post("/run", researchRateLimiter, runResearch);
researchRouter.get("/runs", getResearchRuns);
researchRouter.get("/runs/:runId", getResearchRun);
researchRouter.get("/leads", getCompanyLeads);
researchRouter.patch("/leads/:leadId", updateCompanyLeadStatus);
researchRouter.get("/leads/:leadId", getCompanyDetail);
researchRouter.post("/leads/:leadId/discover", outreachRateLimiter, discoverContacts);
researchRouter.post("/leads/:leadId/contacts/:contactId/email", outreachRateLimiter, requirePremium, findContactEmail);
researchRouter.post("/leads/:leadId/contacts/:contactId/draft", outreachRateLimiter, requirePremium, draftContactEmail);
researchRouter.post("/leads/:leadId/contacts/:contactId/polish", outreachRateLimiter, requirePremium, polishContactEmail);
researchRouter.post("/leads/:leadId/contacts/:contactId/send", outreachRateLimiter, requirePremium, sendContactEmail);
