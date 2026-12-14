import type { RequestHandler } from "express";
import { z } from "zod";
import {
  cancelSubscription,
  confirmRazorpayPayment,
  createCheckout,
  getBillingSummary,
  selectFreePlan
} from "../services/subscription.service.js";

const planSchema = z.enum(["FREE", "STARTER", "PRO"]);

export const getBilling: RequestHandler = async (req, res, next) => {
  try {
    res.json(await getBillingSummary(req.session.userId!));
  } catch (error) {
    next(error);
  }
};

export const selectBillingPlan: RequestHandler = async (req, res, next) => {
  try {
    const input = z.object({ plan: planSchema }).safeParse(req.body ?? {});
    if (!input.success) {
      res.status(400).json({ error: "Choose Free, Starter, or Pro." });
      return;
    }
    if (input.data.plan !== "FREE") {
      res.status(400).json({ error: "Use checkout to activate a paid plan." });
      return;
    }
    res.json(await selectFreePlan(req.session.userId!));
  } catch (error) {
    next(error);
  }
};

export const createBillingCheckout: RequestHandler = async (req, res, next) => {
  try {
    const input = z.object({ plan: planSchema }).safeParse(req.body ?? {});
    if (!input.success) {
      res.status(400).json({ error: "Choose Starter or Pro to continue." });
      return;
    }
    res.json(await createCheckout(req.session.userId!, input.data.plan));
  } catch (error) {
    res.status(error instanceof Error && error.message.includes("Starter or Pro") ? 400 : 502).json({
      error: error instanceof Error ? error.message : "Could not start checkout."
    });
  }
};

export const confirmBillingCheckout: RequestHandler = async (req, res, next) => {
  try {
    const input = z
      .object({
        plan: planSchema,
        paymentId: z.string().trim().min(1),
        orderId: z.string().trim().min(1),
        signature: z.string().trim().min(1)
      })
      .safeParse(req.body ?? {});
    if (!input.success) {
      res.status(400).json({ error: "Payment details are required." });
      return;
    }
    res.json(
      await confirmRazorpayPayment(
        req.session.userId!,
        input.data.plan,
        input.data.paymentId,
        input.data.orderId,
        input.data.signature
      )
    );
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
