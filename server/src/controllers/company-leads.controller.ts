import type { RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "../config/database.js";
import { companyLeadStatusSchema } from "../services/research.schemas.js";

const leadIdSchema = z.string().trim().min(1).max(64);

export const getCompanyLeads: RequestHandler = async (req, res, next) => {
  try {
    const leads = await prisma.companyLead.findMany({
      where: { userId: req.session.userId! },
      orderBy: [{ updatedAt: "desc" }, { name: "asc" }],
      take: 500
    });
    res.json({ leads });
  } catch (error) {
    next(error);
  }
};

export const updateCompanyLeadStatus: RequestHandler = async (req, res, next) => {
  try {
    const leadId = leadIdSchema.safeParse(req.params.leadId);
    const input = companyLeadStatusSchema.safeParse(req.body?.status);
    if (!leadId.success || !input.success) {
      res.status(400).json({ error: "Choose a valid company and status." });
      return;
    }

    const updated = await prisma.companyLead.updateMany({
      where: { id: leadId.data, userId: req.session.userId! },
      data: { status: input.data }
    });
    if (updated.count === 0) {
      res.status(404).json({ error: "Company was not found in your company list." });
      return;
    }

    const lead = await prisma.companyLead.findFirst({
      where: { id: leadId.data, userId: req.session.userId! }
    });
    if (!lead) {
      res.status(404).json({ error: "Company was not found in your company list." });
      return;
    }
    res.json({ lead });
  } catch (error) {
    next(error);
  }
};
