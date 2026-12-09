import { prisma } from "../config/database.js";
import { 
  sendGmailMessage, 
  hasThreadReplies,
  type GmailCredentials, 
  type EmailMessage,
  GmailError 
} from "./gmail.service.js";
import { getFreshGmailCredentials, extractResumeLinks } from "./outreach.service.js";
import { renderProfessionalEmail, resumeSignatureLinks } from "./email-template.service.js";
import type { ResumeProfile } from "./research.schemas.js";
import fs from "fs/promises";

/**
 * Campaign Management Service
 * 
 * Handles email campaign creation, execution, and tracking
 */

export interface CreateCampaignInput {
  userId: string;
  name: string;
  subject: string;
  templateBody: string;
  includeResume: boolean;
  delayBetweenEmails?: number;
  followUpEnabled?: boolean;
  followUpDays?: number;
  followUpTemplate?: string;
  contactIds: string[];
}

export interface CampaignStats {
  targetCount: number;
  sentCount: number;
  pendingCount: number;
  replyCount: number;
  bounceCount: number;
  openRate: number;
  replyRate: number;
}

/**
 * Create a new email campaign
 */
export async function createCampaign(input: CreateCampaignInput) {
  // Verify contacts belong to user
  const contacts = await prisma.contact.findMany({
    where: {
      id: { in: input.contactIds },
      userId: input.userId,
    },
  });

  if (contacts.length !== input.contactIds.length) {
    throw new Error("Some contacts not found or don't belong to user");
  }

  // Create campaign
  const campaign = await prisma.campaign.create({
    data: {
      userId: input.userId,
      name: input.name,
      subject: input.subject,
      templateBody: input.templateBody,
      includeResume: input.includeResume,
      delayBetweenEmails: input.delayBetweenEmails || 300,
      followUpEnabled: input.followUpEnabled || false,
      followUpDays: input.followUpDays || 7,
      followUpTemplate: input.followUpTemplate,
      targetCount: contacts.length,
      status: "DRAFT",
    },
  });

  // Add contacts to campaign
  await prisma.campaignContact.createMany({
    data: contacts.map(contact => ({
      campaignId: campaign.id,
      contactId: contact.id,
      status: "PENDING",
    })),
  });

  return campaign;
}

/**
 * Personalize email template with contact and company data
 */
export async function personalizeEmail(
  template: string,
  contact: any,
  companyLead: any | null,
  resume: any | null
): Promise<string> {
  let personalized = template;

  // Contact variables
  personalized = personalized.replace(/\{\{firstName\}\}/g, contact.firstName || "");
  personalized = personalized.replace(/\{\{lastName\}\}/g, contact.lastName || "");
  personalized = personalized.replace(/\{\{fullName\}\}/g, contact.fullName || "");
  personalized = personalized.replace(/\{\{position\}\}/g, contact.position || "");
  personalized = personalized.replace(/\{\{email\}\}/g, contact.email || "");

  // Company variables
  if (companyLead) {
    personalized = personalized.replace(/\{\{companyName\}\}/g, companyLead.name || "");
    personalized = personalized.replace(/\{\{companyWebsite\}\}/g, companyLead.website || "");
    personalized = personalized.replace(/\{\{companyIndustry\}\}/g, companyLead.industry || "");
    personalized = personalized.replace(/\{\{companyLocation\}\}/g, companyLead.location || "");
    personalized = personalized.replace(/\{\{companyDescription\}\}/g, companyLead.description || "");
  }

  // Resume variables
  if (resume) {
    const profile = resume.profile as any;
    personalized = personalized.replace(/\{\{myName\}\}/g, profile.fullName || "");
    personalized = personalized.replace(/\{\{myHeadline\}\}/g, profile.headline || "");
    personalized = personalized.replace(/\{\{mySkills\}\}/g, profile.skills?.slice(0, 5).join(", ") || "");
    personalized = personalized.replace(/\{\{myExperience\}\}/g, profile.yearsExperience || "");
  }

  return personalized;
}

/**
 * Start a campaign (schedule all emails)
 */
export async function startCampaign(campaignId: string, userId: string) {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, userId },
    include: {
      contacts: {
        where: { status: "PENDING" },
        include: {
          contact: {
            include: {
              companyLead: true,
            },
          },
        },
      },
    },
  });

  if (!campaign) {
    throw new Error("Campaign not found");
  }

  if (campaign.status !== "DRAFT" && campaign.status !== "PAUSED") {
    throw new Error(`Cannot start campaign with status ${campaign.status}`);
  }

  // Check if user has connected email account
  const emailAccount = await prisma.emailAccount.findUnique({
    where: { userId, isActive: true },
  });

  if (!emailAccount) {
    throw new Error("No active email account connected");
  }

  // Get user's resume if campaign includes it
  let resume = null;
  if (campaign.includeResume) {
    resume = await prisma.resume.findUnique({
      where: { userId },
    });
  }

  // Schedule emails with delays
  const now = new Date();
  const delayMs = campaign.delayBetweenEmails * 1000;

  for (let i = 0; i < campaign.contacts.length; i++) {
    const campaignContact = campaign.contacts[i]!;
    const scheduledFor = new Date(now.getTime() + (i * delayMs));

    // Personalize email body
    const personalizedBody = await personalizeEmail(
      campaign.templateBody,
      campaignContact.contact,
      campaignContact.contact.companyLead,
      resume
    );

    // Personalize subject
    const personalizedSubject = await personalizeEmail(
      campaign.subject,
      campaignContact.contact,
      campaignContact.contact.companyLead,
      resume
    );

    // Create outreach message
    await prisma.outreachMessage.create({
      data: {
        campaignId: campaign.id,
        contactId: campaignContact.contact.id,
        subject: personalizedSubject,
        body: personalizedBody,
        status: "SCHEDULED",
        metadata: {
          includeResume: campaign.includeResume,
          resumeFileName: resume?.fileName,
        },
      },
    });

    // Update campaign contact
    await prisma.campaignContact.update({
      where: { id: campaignContact.id },
      data: {
        status: "SCHEDULED",
        scheduledFor,
      },
    });
  }

  // Update campaign status
  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      status: "RUNNING",
      startedAt: now,
    },
  });

  return campaign;
}

/**
 * Process scheduled emails (call this from a background job)
 */
export async function processScheduledEmails() {
  const now = new Date();

  // Get all scheduled messages that are due
  const dueMessages = await prisma.outreachMessage.findMany({
    where: {
      status: "SCHEDULED",
      campaign: {
        status: "RUNNING",
      },
    },
    include: {
      contact: {
        include: {
          user: {
            include: {
              emailAccount: true,
              resume: true,
            },
          },
        },
      },
      campaign: true,
    },
    take: 10, // Process in batches
  });

  for (const message of dueMessages) {
    try {
      await sendOutreachMessage(message.id);
    } catch (error) {
      console.error(`Failed to send message ${message.id}:`, error);
      
      // Mark as failed
      await prisma.outreachMessage.update({
        where: { id: message.id },
        data: {
          status: "FAILED",
          error: error instanceof Error ? error.message : "Unknown error",
        },
      });

      // Update campaign contact
      const campaignContact = await prisma.campaignContact.findFirst({
        where: {
          campaignId: message.campaignId!,
          contactId: message.contactId,
        },
      });

      if (campaignContact) {
        await prisma.campaignContact.update({
          where: { id: campaignContact.id },
          data: { status: "FAILED", error: error instanceof Error ? error.message : "Unknown error" },
        });
      }
    }
  }
}

/**
 * Send a single outreach message
 */
export async function sendOutreachMessage(messageId: string) {
  const message = await prisma.outreachMessage.findUnique({
    where: { id: messageId },
    include: {
      contact: {
        include: {
          user: {
            include: {
              emailAccount: true,
              resume: true,
            },
          },
        },
      },
      campaign: true,
    },
  });

  if (!message) {
    throw new Error("Message not found");
  }

  if (message.status !== "SCHEDULED" && message.status !== "APPROVED" && message.status !== "PENDING_APPROVAL") {
    throw new Error(`Cannot send message with status ${message.status}`);
  }

  if (!message.contact.email) {
    throw new Error("Contact has no email address");
  }

  const emailAccount = message.contact.user.emailAccount;
  if (!emailAccount || !emailAccount.isActive) {
    throw new Error("No active email account");
  }

  // Prepare Gmail credentials, refreshing the access token when needed
  const credentials: GmailCredentials = await getFreshGmailCredentials(emailAccount);

  const profile = message.contact.user.resume?.profile as ResumeProfile | null | undefined;
  const rendered = renderProfessionalEmail({
    body: message.body,
    signature: {
      name: profile?.fullName ?? message.contact.user.name,
      role: profile?.headline ?? profile?.roles?.[0] ?? null,
      email: emailAccount.email,
      links: profile
        ? resumeSignatureLinks(extractResumeLinks(profile, message.contact.user.resume?.chunks))
        : []
    }
  });

  // Prepare email message
  const emailMessage: EmailMessage = {
    to: message.contact.email,
    subject: message.subject,
    body: rendered.text,
    html: rendered.html,
    replyTo: emailAccount.email,
  };

  // Add resume attachment if requested
  if (message.metadata && (message.metadata as any).includeResume && message.contact.user.resume?.filePath) {
    try {
      const resumeContent = await fs.readFile(message.contact.user.resume.filePath);
      emailMessage.attachments = [{
        filename: message.contact.user.resume.fileName,
        content: resumeContent,
        mimeType: "application/pdf",
      }];
    } catch (error) {
      console.error("Failed to attach resume:", error);
    }
  }

  // Update status to sending
  await prisma.outreachMessage.update({
    where: { id: messageId },
    data: { status: "SENDING" },
  });

  try {
    // Send via Gmail
    const result = await sendGmailMessage(credentials, emailMessage);

    // Update message with sent status
    await prisma.outreachMessage.update({
      where: { id: messageId },
      data: {
        status: "SENT",
        messageId: result.messageId,
        threadId: result.threadId,
        sentAt: new Date(),
      },
    });

    // Update campaign contact
    const campaignContact = message.campaignId ? await prisma.campaignContact.findFirst({
      where: {
        campaignId: message.campaignId,
        contactId: message.contactId,
      },
    }) : null;

    if (campaignContact) {
      await prisma.campaignContact.update({
        where: { id: campaignContact.id },
        data: {
          status: "SENT",
          sentAt: new Date(),
        },
      });
    }

    // Update campaign stats
    if (message.campaignId) {
      await prisma.campaign.update({
        where: { id: message.campaignId },
        data: {
          sentCount: { increment: 1 },
        },
      });
    }

    // Schedule follow-up if enabled
    if (message.campaign?.followUpEnabled && message.campaign.followUpTemplate) {
      const followUpDate = new Date();
      followUpDate.setDate(followUpDate.getDate() + (message.campaign.followUpDays || 7));

      await prisma.followUp.create({
        data: {
          messageId: message.id,
          scheduledFor: followUpDate,
          status: "PENDING",
          subject: `Re: ${message.subject}`,
          body: message.campaign.followUpTemplate,
        },
      });
    }

    return result;
  } catch (error) {
    // Update message with error
    await prisma.outreachMessage.update({
      where: { id: messageId },
      data: {
        status: "FAILED",
        error: error instanceof Error ? error.message : "Unknown error",
      },
    });

    throw error;
  }
}

/**
 * Get campaign statistics
 */
export async function getCampaignStats(campaignId: string): Promise<CampaignStats> {
  const stats = await prisma.campaignContact.groupBy({
    by: ["status"],
    where: { campaignId },
    _count: true,
  });

  const targetCount = stats.reduce((sum, s) => sum + s._count, 0);
  const sentCount = stats.find(s => s.status === "SENT")?._count || 0;
  const pendingCount = stats.find(s => s.status === "PENDING" || s.status === "SCHEDULED")?._count || 0;
  const replyCount = stats.find(s => s.status === "REPLIED")?._count || 0;
  const bounceCount = stats.find(s => s.status === "BOUNCED")?._count || 0;

  return {
    targetCount,
    sentCount,
    pendingCount,
    replyCount,
    bounceCount,
    openRate: sentCount > 0 ? 0 : 0, // Need email tracking for this
    replyRate: sentCount > 0 ? (replyCount / sentCount) * 100 : 0,
  };
}

/**
 * Pause a running campaign
 */
export async function pauseCampaign(campaignId: string, userId: string) {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, userId },
  });

  if (!campaign) {
    throw new Error("Campaign not found");
  }

  if (campaign.status !== "RUNNING") {
    throw new Error("Campaign is not running");
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { status: "PAUSED" },
  });
}

/**
 * Cancel a campaign
 */
export async function cancelCampaign(campaignId: string, userId: string) {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, userId },
  });

  if (!campaign) {
    throw new Error("Campaign not found");
  }

  // Cancel all pending follow-ups
  await prisma.followUp.updateMany({
    where: {
      message: {
        campaignId,
      },
      status: "PENDING",
    },
    data: {
      status: "CANCELLED",
      cancelReason: "Campaign cancelled",
      cancelledAt: new Date(),
    },
  });

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      status: "CANCELLED",
      completedAt: new Date(),
    },
  });
}

/**
 * Process due follow-ups
 */
export async function processFollowUps() {
  const now = new Date();

  const dueFollowUps = await prisma.followUp.findMany({
    where: {
      scheduledFor: { lte: now },
      status: "PENDING",
    },
    include: {
      message: {
        include: {
          contact: {
            include: {
              user: {
                include: {
                  emailAccount: true,
                  resume: true,
                },
              },
            },
          },
        },
      },
    },
    take: 10,
  });

  for (const followUp of dueFollowUps) {
    try {
      const emailAccount = followUp.message.contact.user.emailAccount;
      if (!emailAccount || !emailAccount.isActive) {
        await prisma.followUp.update({
          where: { id: followUp.id },
          data: {
            status: "SKIPPED",
            cancelReason: "No active email account",
          },
        });
        continue;
      }

      const credentials = await getFreshGmailCredentials(emailAccount);

      // Never follow up on a thread the person already replied to.
      if (followUp.message.threadId && followUp.message.messageId) {
        const replied = await hasThreadReplies(
          credentials,
          followUp.message.threadId,
          followUp.message.messageId
        );
        if (replied) {
          await prisma.$transaction([
            prisma.followUp.update({
              where: { id: followUp.id },
              data: { status: "SKIPPED", cancelReason: "Reply detected in the email thread" }
            }),
            prisma.outreachMessage.update({
              where: { id: followUp.messageId },
              data: { status: "REPLIED", repliedAt: new Date() }
            })
          ]);
          continue;
        }
      }

      if (!followUp.message.contact.email) {
        await prisma.followUp.update({
          where: { id: followUp.id },
          data: { status: "SKIPPED", cancelReason: "Contact has no email address" }
        });
        continue;
      }

      const profile = followUp.message.contact.user.resume?.profile as ResumeProfile | null | undefined;
      const rendered = renderProfessionalEmail({
        body: followUp.body || "",
        signature: {
          name: profile?.fullName ?? followUp.message.contact.user.name,
          role: profile?.headline ?? profile?.roles?.[0] ?? null,
          email: emailAccount.email,
          links: profile
            ? resumeSignatureLinks(extractResumeLinks(profile, followUp.message.contact.user.resume?.chunks))
            : []
        }
      });

      const emailMessage: EmailMessage = {
        to: followUp.message.contact.email,
        subject: followUp.subject || `Re: ${followUp.message.subject}`,
        body: rendered.text,
        html: rendered.html,
        threadId: followUp.message.threadId || undefined,
        replyTo: emailAccount.email,
      };

      await sendGmailMessage(credentials, emailMessage);

      await prisma.followUp.update({
        where: { id: followUp.id },
        data: {
          status: "SENT",
          sentAt: new Date(),
        },
      });
    } catch (error) {
      console.error(`Failed to send follow-up ${followUp.id}:`, error);
      
      await prisma.followUp.update({
        where: { id: followUp.id },
        data: {
          status: "SKIPPED",
          cancelReason: error instanceof Error ? error.message : "Unknown error",
        },
      });
    }
  }
}
