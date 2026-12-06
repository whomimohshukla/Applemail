import { Router } from "express";
import { requireAuth } from "../middleware/require-auth.js";
import {
  enrichSingleContact,
  enrichCompanyContactsBatch,
  getCompanyContactsList,
  searchUserContacts,
  getApiCredits,
  addApiKey,
  getContact,
} from "../controllers/contacts.controller.js";

export const contactsRouter = Router();

// All contact routes require authentication
contactsRouter.use(requireAuth);

// Contact enrichment
contactsRouter.post("/enrich", enrichSingleContact);
contactsRouter.post("/enrich-company", enrichCompanyContactsBatch);

// Contact management
contactsRouter.get("/search", searchUserContacts);
contactsRouter.get("/company/:companyLeadId", getCompanyContactsList);
contactsRouter.get("/:contactId", getContact);

// API credits management
contactsRouter.get("/credits/balance", getApiCredits);
contactsRouter.post("/credits/add-key", addApiKey);
