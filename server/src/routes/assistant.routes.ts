import { Router } from "express";
import { chatWithAssistant } from "../controllers/assistant.controller.js";
import { assistantRateLimiter } from "../middleware/rate-limit.js";

export const assistantRouter = Router();

assistantRouter.post("/chat", assistantRateLimiter, chatWithAssistant);
