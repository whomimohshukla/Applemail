import { Router } from "express";
import { requireAuth } from "../middleware/require-auth.js";
import {
  initiateGmailAuth,
  handleGmailCallback,
  getEmailAccount,
  disconnectEmailAccount,
  refreshEmailTokens,
  getContactOutKey,
  saveContactOutKey,
  testContactOut,
} from "../controllers/integrations.controller.js";

export const integrationsRouter = Router();

// Gmail OAuth
integrationsRouter.get("/gmail/auth", requireAuth, initiateGmailAuth);
integrationsRouter.get("/gmail/callback", handleGmailCallback); // No auth required - callback handles session

// Email account management
integrationsRouter.get("/email", requireAuth, getEmailAccount);
integrationsRouter.post("/email/disconnect", requireAuth, disconnectEmailAccount);
integrationsRouter.post("/email/refresh", requireAuth, refreshEmailTokens);

// ContactOut key + diagnostic lab
integrationsRouter.get("/contactout/key", requireAuth, getContactOutKey);
integrationsRouter.post("/contactout/key", requireAuth, saveContactOutKey);
integrationsRouter.post("/contactout/test", requireAuth, testContactOut);
