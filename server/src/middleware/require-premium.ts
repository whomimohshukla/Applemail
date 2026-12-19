import type { RequestHandler } from "express";
import { hasPremiumAccess } from "../services/subscription.service.js";

export const PREMIUM_REQUIRED_MESSAGE =
  "Starter or Pro is required to see emails and contact details. Upgrade to unlock them.";

/**
 * Blocks premium-only endpoints. The client hides these actions for free users,
 * but this check is the actual enforcement so no request can bypass the paywall.
 */
export const requirePremium: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    if (!(await hasPremiumAccess(userId))) {
      res.status(402).json({
        error: PREMIUM_REQUIRED_MESSAGE,
        code: "PREMIUM_REQUIRED"
      });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
};
