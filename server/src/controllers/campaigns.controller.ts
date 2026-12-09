import type { RequestHandler } from "express";
import { z } from "zod";
import {
  createCampaign,
  startCampaign,
  pauseCampaign,
  cancelCampaign,
  getCampaignStats,
  sendOutreachMessage,
} from "../services/campaign.service.js";
import { prisma } from "../config/database.js";
import { hasPremiumAccess } from "../services/subscription.service.js";

const createCampaignSchema = z.object({
  name: z.string().min(1).max(100),
  subject: z.string().min(1).max(200),
  templateBody: z.string().min(1),
  includeResume: z.boolean().default(true),
  delayBetweenEmails: z.number().min(60).max(3600).default(300),
  followUpEnabled: z.boolean().default(false),
  followUpDays: z.number().min(1).max(30).default(7),
  followUpTemplate: z.string().optional(),
  contactIds: z.array(z.string()).min(1).max(1000),
});

const updateCampaignSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  subject: z.string().min(1).max(200).optional(),
  templateBody: z.string().min(1).optional(),
  followUpTemplate: z.string().optional(),
});

/**
 * Create a new campaign
 */
export const createNewCampaign: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const body = createCampaignSchema.parse(req.body);

    // Check if user has connected email account
    const emailAccount = await prisma.emailAccount.findUnique({
      where: { userId, isActive: true },
    });

    if (!emailAccount) {
      res.status(400).json({ 
        error: "Connect your Gmail account first to create campaigns" 
      });
      return;
    }

    const campaign = await createCampaign({
      userId,
      ...body,
    });

    res.json({
      success: true,
      campaign,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ 
        error: "Invalid campaign data",
        details: error.issues,
      });
      return;
    }
    next(error);
  }
};

/**
 * Get user's campaigns
 */
export const getUserCampaigns: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const status = req.query.status as string | undefined;

    const where: any = { userId };
    if (status) {
      where.status = status.toUpperCase();
    }

    const campaigns = await prisma.campaign.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: { contacts: true, messages: true },
        },
      },
    });

    res.json({ campaigns });
  } catch (error) {
    next(error);
  }
};

/**
 * Get single campaign with details
 */
export const getCampaign: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const campaignId = String(req.params.campaignId);

    const campaign = await prisma.campaign.findFirst({
      where: {
        id: campaignId,
        userId,
      },
      include: {
        contacts: {
          include: {
            contact: {
              include: {
                companyLead: {
                  select: {
                    id: true,
                    name: true,
                    website: true,
                  },
                },
              },
            },
          },
          orderBy: { createdAt: "desc" },
        },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 100,
        },
      },
    });

    if (!campaign) {
      res.status(404).json({ error: "Campaign not found" });
      return;
    }

    // Get stats
    const stats = await getCampaignStats(campaignId);
    const premium = await hasPremiumAccess(userId);
    const safeCampaign = premium
      ? campaign
      : {
          ...campaign,
          contacts: campaign.contacts.map((item) => ({
            ...item,
            contact: {
              ...item.contact,
              email: null,
              emailVerified: false,
              emailSource: "locked",
              phoneNumber: null,
              confidence: null,
              sourceData: null,
              emailLocked: true
            }
          }))
        };

    res.json({
      campaign: safeCampaign,
      stats,
      premium,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update campaign
 */
export const updateCampaign: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const campaignId = String(req.params.campaignId);
    const body = updateCampaignSchema.parse(req.body);

    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, userId },
    });

    if (!campaign) {
      res.status(404).json({ error: "Campaign not found" });
      return;
    }

    if (campaign.status !== "DRAFT") {
      res.status(400).json({ 
        error: "Can only update draft campaigns" 
      });
      return;
    }

    const updated = await prisma.campaign.update({
      where: { id: campaignId },
      data: body,
    });

    res.json({
      success: true,
      campaign: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Start a campaign
 */
export const startCampaignExecution: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const campaignId = String(req.params.campaignId);

    await startCampaign(campaignId, userId);

    res.json({
      success: true,
      message: "Campaign started successfully",
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
};

/**
 * Pause a campaign
 */
export const pauseCampaignExecution: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const campaignId = String(req.params.campaignId);

    await pauseCampaign(campaignId, userId);

    res.json({
      success: true,
      message: "Campaign paused successfully",
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
};

/**
 * Cancel a campaign
 */
export const cancelCampaignExecution: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const campaignId = String(req.params.campaignId);

    await cancelCampaign(campaignId, userId);

    res.json({
      success: true,
      message: "Campaign cancelled successfully",
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
};

/**
 * Get campaign statistics
 */
export const getCampaignStatistics: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const campaignId = String(req.params.campaignId);

    // Verify ownership
    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, userId },
    });

    if (!campaign) {
      res.status(404).json({ error: "Campaign not found" });
      return;
    }

    const stats = await getCampaignStats(campaignId);

    res.json(stats);
  } catch (error) {
    next(error);
  }
};

/**
 * Send a test email
 */
export const sendTestEmail: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const messageId = String(req.params.messageId);

    // Verify ownership
    const message = await prisma.outreachMessage.findFirst({
      where: {
        id: messageId,
        contact: { userId },
      },
    });

    if (!message) {
      res.status(404).json({ error: "Message not found" });
      return;
    }

    const result = await sendOutreachMessage(messageId);

    res.json({
      success: true,
      messageId: result.messageId,
      threadId: result.threadId,
    });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
};

/**
 * Delete a campaign
 */
export const deleteCampaign: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const campaignId = String(req.params.campaignId);

    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, userId },
    });

    if (!campaign) {
      res.status(404).json({ error: "Campaign not found" });
      return;
    }

    if (campaign.status === "RUNNING") {
      res.status(400).json({ 
        error: "Cannot delete a running campaign. Pause or cancel it first." 
      });
      return;
    }

    await prisma.campaign.delete({
      where: { id: campaignId },
    });

    res.json({
      success: true,
      message: "Campaign deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};
