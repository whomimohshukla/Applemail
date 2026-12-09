import { Router } from "express";
import { requireAuth } from "../middleware/require-auth.js";
import {
  getBilling,
  createCheckout,
  confirmBillingCheckout,
  cancelBilling
} from "../controllers/billing.controller.js";

export const billingRouter = Router();

billingRouter.use(requireAuth);

billingRouter.get("/summary", getBilling);
billingRouter.post("/checkout", createCheckout);
billingRouter.post("/confirm", confirmBillingCheckout);
billingRouter.post("/cancel", cancelBilling);
