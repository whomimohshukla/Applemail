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
} from "../controllers/campaigns.controller.js";

export const campaignsRouter = Router();

// All campaign routes require authentication
campaignsRouter.use(requireAuth);

// Campaign CRUD
campaignsRouter.post("/", requirePremium, createNewCampaign);
campaignsRouter.get("/", getUserCampaigns);
campaignsRouter.get("/:campaignId", getCampaign);
campaignsRouter.patch("/:campaignId", updateCampaign);
campaignsRouter.delete("/:campaignId", deleteCampaign);

// Campaign execution
campaignsRouter.post("/:campaignId/start", requirePremium, startCampaignExecution);
campaignsRouter.post("/:campaignId/pause", pauseCampaignExecution);
campaignsRouter.post("/:campaignId/cancel", cancelCampaignExecution);

// Campaign stats
campaignsRouter.get("/:campaignId/stats", getCampaignStatistics);

// Test email
campaignsRouter.post("/messages/:messageId/send", requirePremium, sendTestEmail);
