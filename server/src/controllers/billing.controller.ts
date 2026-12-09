import type { RequestHandler } from "express";
import { z } from "zod";
import { hasPremiumAccess, createRazorpayOrder, confirmRazorpayPayment, cancelSubscription, getBillingSummary } from "../services/subscription.service.js";

export const PREMIUM_REQUIRED_MESSAGE =
  "Full Access is required to see emails and contact details. Upgrade to unlock them.";

/**
 * Blocks premium-only endpoints.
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

export const getBilling: RequestHandler = async (req, res, next) => {
  try {
    res.json(await getBillingSummary(req.session.userId!));
  } catch (error) {
    next(error);
  }
};

export const createCheckout: RequestHandler = async (req, res, next) => {
  try {
    const result = await createRazorpayOrder(req.session.userId!);
    res.json(result);
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : "Could not start checkout."
    });
  }
};

export const confirmBillingCheckout: RequestHandler = async (req, res, next) => {
  try {
    const input = z
      .object({ paymentId: z.string().trim().min(1), orderId: z.string().trim().min(1), signature: z.string().trim().min(1) })
      .safeParse(req.body ?? {});
    if (!input.success) {
      res.status(400).json({ error: "Payment details are required." });
      return;
    }
    res.json(await confirmRazorpayPayment(input.data.paymentId, input.data.orderId, input.data.signature));
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : "Could not confirm payment."
    });
  }
};

export const cancelBilling: RequestHandler = async (req, res, next) => {
  try {
    res.json(await cancelSubscription(req.session.userId!));
  } catch (error) {
    next(error);
  }
};
