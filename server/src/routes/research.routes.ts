import { Router, raw } from "express";
import {
  getModels,
  getResearchRun,
  getResearchRuns,
  getResume,
  runResearch,
  uploadResume
} from "../controllers/research.controller.js";
import { getCompanyLeads, updateCompanyLeadStatus } from "../controllers/company-leads.controller.js";
import { requireAuth } from "../middleware/require-auth.js";
import { researchRateLimiter, resumeUploadRateLimiter } from "../middleware/rate-limit.js";

export const researchRouter = Router();

researchRouter.use(requireAuth);
researchRouter.get("/models", getModels);
researchRouter.get("/resume", getResume);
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
