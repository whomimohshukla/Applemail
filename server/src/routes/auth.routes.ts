import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { finishOAuth, getCurrentUser, logout, sendEmailCode, startOAuth, verifyEmailCode } from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/require-auth.js";

export const authRouter = Router();

const oauthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false
});
const emailCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false
});
const emailVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false
});

authRouter.get("/me", requireAuth, getCurrentUser);
authRouter.post("/logout", requireAuth, logout);
authRouter.post("/email/code", emailCodeLimiter, sendEmailCode);
authRouter.post("/email/verify", emailVerifyLimiter, verifyEmailCode);
authRouter.get("/:provider/callback", oauthLimiter, finishOAuth);
authRouter.get("/:provider", oauthLimiter, startOAuth);
