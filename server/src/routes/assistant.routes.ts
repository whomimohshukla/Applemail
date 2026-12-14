import { Router } from "express";
import { chatWithAssistant } from "../controllers/assistant.controller.js";
import { assistantRateLimiter } from "../middleware/rate-limit.js";
import { requireAuth } from "../middleware/require-auth.js";

export const assistantRouter = Router();

// The assistant spends AI credits, so it must require a signed-in account
// even though it can answer generically without a resume.
assistantRouter.post("/chat", requireAuth, assistantRateLimiter, chatWithAssistant);
