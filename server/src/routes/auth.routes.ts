import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { finishOAuth, getCurrentUser, logout, startOAuth } from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/require-auth.js";

export const authRouter = Router();

const oauthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false
});

authRouter.get("/me", requireAuth, getCurrentUser);
authRouter.post("/logout", requireAuth, logout);
authRouter.get("/:provider/callback", oauthLimiter, finishOAuth);
authRouter.get("/:provider", oauthLimiter, startOAuth);
