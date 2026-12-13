import { Router } from "express";
import { requireAuth } from "../middleware/require-auth.js";
import { requirePremium } from "../middleware/require-premium.js";
import {
  enrichSingleContact,
  enrichCompanyContactsBatch,
  getCompanyContactsList,
  searchUserContacts,
  getContact,
  setPrimaryContactEmail,
} from "../controllers/contacts.controller.js";

export const contactsRouter = Router();

// All contact routes require authentication
contactsRouter.use(requireAuth);

// Contact enrichment uses the platform email provider and is part of Full Access
contactsRouter.post("/enrich", requirePremium, enrichSingleContact);
contactsRouter.post("/enrich-company", requirePremium, enrichCompanyContactsBatch);

// Contact management (email fields are locked for free users server-side)
contactsRouter.get("/search", searchUserContacts);
contactsRouter.get("/company/:companyLeadId", getCompanyContactsList);
contactsRouter.patch("/:contactId/primary-email", requirePremium, setPrimaryContactEmail);
contactsRouter.get("/:contactId", getContact);
