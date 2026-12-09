import { Router } from "express";
import { finishOAuth, getAuthProviders, getCurrentUser, logout, sendEmailCode, startOAuth, verifyEmailCode } from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/require-auth.js";
import { emailCodeRateLimiter, emailVerifyRateLimiter, oauthRateLimiter } from "../middleware/rate-limit.js";

export const authRouter = Router();

authRouter.get("/me", requireAuth, getCurrentUser);
authRouter.post("/logout", requireAuth, logout);
authRouter.post("/email/code", emailCodeRateLimiter, sendEmailCode);
authRouter.post("/email/verify", emailVerifyRateLimiter, verifyEmailCode);
authRouter.get("/providers", getAuthProviders);
authRouter.get("/:provider/callback", oauthRateLimiter, finishOAuth);
authRouter.get("/:provider", oauthRateLimiter, startOAuth);
