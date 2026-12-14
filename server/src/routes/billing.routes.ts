import { Router } from "express";
import { requireAuth } from "../middleware/require-auth.js";
import {
  getBilling,
  selectBillingPlan,
  createBillingCheckout,
  confirmBillingCheckout,
  cancelBilling
} from "../controllers/billing.controller.js";

export const billingRouter = Router();

billingRouter.use(requireAuth);

billingRouter.get("/summary", getBilling);
billingRouter.post("/select-plan", selectBillingPlan);
billingRouter.post("/checkout", createBillingCheckout);
billingRouter.post("/confirm", confirmBillingCheckout);
billingRouter.post("/cancel", cancelBilling);
