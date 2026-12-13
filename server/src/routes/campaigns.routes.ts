import { Router } from "express";
import { requireAuth } from "../middleware/require-auth.js";
import { requirePremium } from "../middleware/require-premium.js";
import {
  createNewCampaign,
  getUserCampaigns,
  getCampaign,
  updateCampaign,
  startCampaignExecution,
  pauseCampaignExecution,
  cancelCampaignExecution,
  getCampaignStatistics,
  sendTestEmail,
  deleteCampaign,
  getSentMessages,
  generateCampaignDraftTemplate,
  generateCampaignRecipient,
  updateCampaignRecipientMessage,
} from "../controllers/campaigns.controller.js";

export const campaignsRouter = Router();

// All campaign routes require authentication
campaignsRouter.use(requireAuth);

// Sent history + AI drafting helpers (declared before /:campaignId)
campaignsRouter.get("/sent", getSentMessages);
campaignsRouter.post("/draft-template", requirePremium, generateCampaignDraftTemplate);

// Campaign CRUD
campaignsRouter.post("/", requirePremium, createNewCampaign);
campaignsRouter.get("/", getUserCampaigns);
campaignsRouter.get("/:campaignId", getCampaign);
campaignsRouter.patch("/:campaignId", updateCampaign);
campaignsRouter.delete("/:campaignId", deleteCampaign);

// Per-recipient email drafting/editing
campaignsRouter.post("/:campaignId/contacts/:contactId/message/generate", requirePremium, generateCampaignRecipient);
campaignsRouter.put("/:campaignId/contacts/:contactId/message", requirePremium, updateCampaignRecipientMessage);

// Campaign execution
campaignsRouter.post("/:campaignId/start", requirePremium, startCampaignExecution);
campaignsRouter.post("/:campaignId/pause", pauseCampaignExecution);
campaignsRouter.post("/:campaignId/cancel", cancelCampaignExecution);

// Campaign stats
campaignsRouter.get("/:campaignId/stats", getCampaignStatistics);

// Test email
campaignsRouter.post("/messages/:messageId/send", requirePremium, sendTestEmail);
