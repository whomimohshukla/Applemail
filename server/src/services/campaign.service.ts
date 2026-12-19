import { prisma } from "../config/database.js";
import type { Prisma } from "@prisma/client";
import {
  sendGmailMessage,
  hasRecipientReplied,
  type GmailCredentials,
  type EmailMessage,
  GmailError
} from "./gmail.service.js";
import {
  getFreshGmailCredentials,
  extractResumeContact,
  generateOutreachEmail,
  resolveEmailModelId,
  normalizeFollowUpSubject
} from "./outreach.service.js";
import { renderPlainTextEmail, resumeSignatureLinks } from "./email-template.service.js";
import { scheduleFollowUpOnce, sanitizeFollowUpBody, normalizeForComparison, messageRecipientEmail } from "./followup.service.js";
import type { ResumeProfile } from "./research.schemas.js";
import fs from "fs/promises";

/**
 * Campaign Management Service
 * 
 * Handles email campaign creation, execution, and tracking
 */

/** A user-fixable problem with the campaign setup, safe to show verbatim. */
export class CampaignValidationError extends Error {}

export interface CampaignDraftInput {
  contactId: string;
  subject: string;
  body: string;
  followUpSubject?: string;
  followUpBody?: string;
}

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
  /** Optional per-person emails. When absent, every recipient starts from the template. */
  drafts?: CampaignDraftInput[];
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
    include: { companyLead: true },
  });

  if (contacts.length !== input.contactIds.length) {
    throw new CampaignValidationError("Some contacts not found or don't belong to user");
  }

  // One campaign = one company. This keeps every email genuinely aligned to
  // the same company and makes the recipient list easy to reason about.
  const companyIds = [...new Set(contacts.map((contact) => contact.companyLeadId).filter(Boolean))];
  if (contacts.some((contact) => !contact.companyLeadId)) {
    throw new CampaignValidationError("Every person in a campaign must be linked to a company. Remove contacts without a company.");
  }
  if (companyIds.length !== 1) {
    throw new CampaignValidationError("A campaign can only include people from one company. Remove the contacts from other companies.");
  }

  const resume = input.includeResume ? await prisma.resume.findUnique({ where: { userId: input.userId } }) : null;

  // Materialize every recipient's email up front. That gives the campaign an
  // editable per-person draft (exactly like the direct composer) rather than
  // an opaque template that only resolves at send time.
  const draftByContact = new Map((input.drafts ?? []).map((draft) => [draft.contactId, draft]));
  const followUpTemplate = input.followUpEnabled ? input.followUpTemplate?.trim() ?? "" : "";
  const draftRows: Array<{
    contactId: string;
    subject: string;
    body: string;
    metadata: Prisma.InputJsonValue;
  }> = [];

  for (const contact of contacts) {
    const provided = draftByContact.get(contact.id);
    const subject = provided?.subject?.trim()
      || await personalizeEmail(input.subject, contact, contact.companyLead, resume);
    const body = provided?.body?.trim()
      || await personalizeEmail(input.templateBody, contact, contact.companyLead, resume);
    const followUpBody = provided?.followUpBody?.trim()
      || (followUpTemplate
        ? await personalizeEmail(followUpTemplate, contact, contact.companyLead, resume)
        : "");
    const followUpSubject = provided?.followUpSubject?.trim()
      || (followUpBody ? `Re: ${subject}` : "");

    draftRows.push({
      contactId: contact.id,
      subject,
      body,
      metadata: {
        campaignDraft: true,
        includeResume: input.includeResume,
        resumeFileName: input.includeResume ? resume?.fileName ?? null : null,
        followUp: followUpBody
          ? { subject: followUpSubject, body: followUpBody }
          : null
      } as unknown as Prisma.InputJsonValue
    });
  }

  // Campaign, recipients and their editable emails are created together so a
  // failure can never leave a half-built campaign behind.
  return prisma.$transaction(async (tx) => {
    const campaign = await tx.campaign.create({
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

    await tx.campaignContact.createMany({
      data: contacts.map(contact => ({
        campaignId: campaign.id,
        contactId: contact.id,
        status: "PENDING",
      })),
    });

    await tx.outreachMessage.createMany({
      data: draftRows.map(row => ({
        ...row,
        campaignId: campaign.id,
        status: "DRAFT" as const
      }))
    });

    return campaign;
  });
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
    const profile = (resume.profile ?? {}) as any;
    personalized = personalized.replace(/\{\{myName\}\}/g, profile.fullName || "");
    personalized = personalized.replace(/\{\{myHeadline\}\}/g, profile.headline || "");
    personalized = personalized.replace(/\{\{mySkills\}\}/g, profile.skills?.slice(0, 5).join(", ") || "");
    personalized = personalized.replace(/\{\{myExperience\}\}/g, profile.yearsExperience || "");
  }

  // Never leak a raw {{placeholder}} to a recipient when its value is
  // missing (e.g. no company lead or no resume on file).
  personalized = personalized.replace(
    /\{\{(firstName|lastName|fullName|position|email|companyName|companyWebsite|companyIndustry|companyLocation|companyDescription|myName|myHeadline|mySkills|myExperience)\}\}/g,
    ""
  );

  return personalized;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Turn a genuinely personal draft into a reusable campaign template: the
 * recipient's name becomes a variable, while every company-specific line,
 * proof point and resume-backed detail stays exactly as written.
 */
function templatizeForCampaign(text: string, firstName: string, fullName: string) {
  let out = text;
  const first = firstName.trim();
  const full = fullName.trim();
  if (full) out = out.replace(new RegExp(`\\b${escapeRegExp(full)}\\b`, "g"), "{{fullName}}");
  if (first) {
    out = out
      .replace(new RegExp(`\\bHi ${escapeRegExp(first)}\\b`, "gi"), "Hi {{firstName}}")
      .replace(new RegExp(`\\bHello ${escapeRegExp(first)}\\b`, "gi"), "Hello {{firstName}}")
      .replace(new RegExp(`\\bDear ${escapeRegExp(first)}\\b`, "gi"), "Dear {{firstName}}")
      .replace(new RegExp(`\\bThanks for your time, ${escapeRegExp(first)}\\b`, "g"), "Thanks for your time, {{firstName}}")
      .replace(new RegExp(`\\b${escapeRegExp(first)}\\b`, "g"), "{{firstName}}");
  }
  return out;
}

/**
 * Write one high-quality, company-aligned email using the same senior-editor
 * pipeline as the direct composer, then turn it into a campaign template.
 */
export async function generateCampaignTemplate(input: {
  userId: string;
  leadId: string;
  contactId: string;
  modelId?: string | null;
}) {
  const [lead, contact] = await Promise.all([
    prisma.companyLead.findFirst({
      where: { id: input.leadId, userId: input.userId },
      select: { id: true, name: true }
    }),
    prisma.contact.findFirst({
      where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId },
      select: { id: true, firstName: true, fullName: true }
    })
  ]);
  if (!lead) throw new Error("Company not found.");
  if (!contact) throw new Error("Contact not found for this company.");

  const modelId = await resolveEmailModelId(input.userId, input.leadId, input.modelId);
  const draft = await generateOutreachEmail({
    userId: input.userId,
    leadId: input.leadId,
    contactId: input.contactId,
    modelId
  });

  const firstName = contact.firstName?.trim() || contact.fullName.trim().split(/\s+/)[0] || "";
  return {
    modelId,
    companyName: lead.name,
    draft: {
      subject: templatizeForCampaign(draft.subject, firstName, contact.fullName),
      body: templatizeForCampaign(draft.body, firstName, contact.fullName),
      followUpSubject: templatizeForCampaign(draft.followUpSubject, firstName, contact.fullName),
      followUpBody: templatizeForCampaign(draft.followUpBody, firstName, contact.fullName)
    }
  };
}

/** Save a user-edited per-recipient campaign email. */
export async function saveRecipientDraft(input: {
  userId: string;
  campaignId: string;
  contactId: string;
  subject: string;
  body: string;
  followUpSubject?: string;
  followUpBody?: string;
}) {
  const campaign = await prisma.campaign.findFirst({
    where: { id: input.campaignId, userId: input.userId },
    include: {
      contacts: {
        where: { contactId: input.contactId },
        select: { id: true }
      }
    }
  });
  if (!campaign) throw new Error("Campaign not found.");
  if (campaign.contacts.length === 0) throw new Error("This person is not part of the campaign.");
  if (campaign.status !== "DRAFT") {
    throw new Error("This campaign has already started. Emails can only be edited while it is a draft.");
  }

  const followUpBody = input.followUpBody?.trim() ?? "";
  const followUpSubject = input.followUpSubject?.trim() || (followUpBody ? `Re: ${input.subject.trim()}` : "");
  const resume = campaign.includeResume
    ? await prisma.resume.findUnique({ where: { userId: input.userId }, select: { fileName: true } })
    : null;
  const metadata = {
    campaignDraft: true,
    includeResume: campaign.includeResume,
    resumeFileName: resume?.fileName ?? null,
    followUp: followUpBody ? { subject: followUpSubject, body: followUpBody } : null
  } as unknown as Prisma.InputJsonValue;

  const existing = await prisma.outreachMessage.findFirst({
    where: {
      campaignId: campaign.id,
      contactId: input.contactId,
      status: { in: ["DRAFT", "APPROVED", "PENDING_APPROVAL"] }
    },
    orderBy: { createdAt: "desc" }
  });

  if (existing) {
    return prisma.outreachMessage.update({
      where: { id: existing.id },
      data: {
        subject: input.subject.trim(),
        body: input.body.trim(),
        status: "DRAFT",
        metadata
      }
    });
  }

  return prisma.outreachMessage.create({
    data: {
      campaignId: campaign.id,
      contactId: input.contactId,
      subject: input.subject.trim(),
      body: input.body.trim(),
      status: "DRAFT",
      metadata
    }
  });
}

/** Write a fresh, person-specific AI email for one campaign recipient. */
export async function generateRecipientDraft(input: {
  userId: string;
  campaignId: string;
  contactId: string;
  modelId?: string | null;
}) {
  const campaignContact = await prisma.campaignContact.findFirst({
    where: {
      campaignId: input.campaignId,
      contactId: input.contactId,
      campaign: { userId: input.userId }
    },
    include: {
      campaign: { select: { id: true, status: true, includeResume: true } },
      contact: { select: { id: true, companyLeadId: true } }
    }
  });
  if (!campaignContact) throw new Error("This person is not part of the campaign.");
  if (campaignContact.campaign.status !== "DRAFT") {
    throw new Error("This campaign has already started. Emails can only be edited while it is a draft.");
  }
  const leadId = campaignContact.contact.companyLeadId;
  if (!leadId) throw new Error("This person is not linked to a company.");

  const modelId = await resolveEmailModelId(input.userId, leadId, input.modelId);
  const draft = await generateOutreachEmail({
    userId: input.userId,
    leadId,
    contactId: input.contactId,
    modelId
  });

  const followUpBody = draft.followUpBody?.trim() ?? "";
  const followUpSubject = draft.followUpSubject?.trim() || `Re: ${draft.subject}`;
  const resume = campaignContact.campaign.includeResume
    ? await prisma.resume.findUnique({ where: { userId: input.userId }, select: { fileName: true } })
    : null;
  const metadata = {
    campaignDraft: true,
    modernized: true,
    includeResume: campaignContact.campaign.includeResume,
    resumeFileName: resume?.fileName ?? null,
    followUp: followUpBody ? { subject: followUpSubject, body: followUpBody } : null
  } as unknown as Prisma.InputJsonValue;

  const existing = await prisma.outreachMessage.findFirst({
    where: {
      campaignId: campaignContact.campaign.id,
      contactId: input.contactId,
      status: { in: ["DRAFT", "APPROVED", "PENDING_APPROVAL"] }
    },
    orderBy: { createdAt: "desc" }
  });

  if (existing) {
    await prisma.outreachMessage.update({
      where: { id: existing.id },
      data: { subject: draft.subject, body: draft.body, status: "DRAFT", metadata }
    });
  } else {
    await prisma.outreachMessage.create({
      data: {
        campaignId: campaignContact.campaign.id,
        contactId: input.contactId,
        subject: draft.subject,
        body: draft.body,
        status: "DRAFT",
        metadata
      }
    });
  }

  return { modelId, draft };
}

/**
 * Sent-email history grouped by company, then by person. Each row carries the
 * exact email body, the resume that went with it, and the follow-up state.
 */
export async function getSentOutreach(userId: string) {
  const messages = await prisma.outreachMessage.findMany({
    where: {
      contact: { userId },
      sentAt: { not: null }
    },
    orderBy: { sentAt: "desc" },
    include: {
      contact: {
        select: {
          id: true,
          fullName: true,
          email: true,
          emails: true,
          position: true,
          companyLead: {
            select: { id: true, name: true, website: true, industry: true }
          }
        }
      },
      campaign: { select: { id: true, name: true, status: true } },
      followUps: {
        orderBy: { scheduledFor: "asc" },
        select: {
          id: true,
          status: true,
          scheduledFor: true,
          sentAt: true,
          subject: true,
          body: true,
          cancelReason: true
        }
      }
    }
  });

  type SentMessage = {
    id: string;
    subject: string;
    body: string;
    status: string;
    sentAt: string;
    bodyIncludesSignature: boolean;
    recipientEmail: string | null;
    campaign: { id: string; name: string; status: string } | null;
    resumeAttached: boolean;
    resumeFileName: string | null;
    coverLetterAttached: boolean;
    followUp: {
      id: string;
      status: string;
      scheduledFor: string;
      sentAt: string | null;
      subject: string | null;
      body: string | null;
      cancelReason: string | null;
    } | null;
  };

  type SentContact = {
    id: string;
    fullName: string;
    email: string | null;
    emails: string[];
    position: string | null;
    messages: SentMessage[];
    lastSentAt: string;
  };

  type SentCompany = {
    id: string;
    name: string;
    website: string | null;
    industry: string | null;
    contacts: SentContact[];
    messageCount: number;
    lastSentAt: string;
  };

  const companies = new Map<string, SentCompany>();

  for (const message of messages) {
    const meta = message.metadata && typeof message.metadata === "object" && !Array.isArray(message.metadata)
      ? message.metadata as Record<string, unknown>
      : {};
    const company = message.contact.companyLead;
    const companyKey = company?.id ?? "unassigned";
    const sentAt = (message.sentAt ?? message.createdAt).toISOString();
    const followUpRecord = message.followUps[0] ?? null;

    let group = companies.get(companyKey);
    if (!group) {
      group = {
        id: companyKey,
        name: company?.name ?? "No company",
        website: company?.website ?? null,
        industry: company?.industry ?? null,
        contacts: [],
        messageCount: 0,
        lastSentAt: sentAt
      };
      companies.set(companyKey, group);
    }

    let contactGroup = group.contacts.find((entry) => entry.id === message.contact.id);
    if (!contactGroup) {
      contactGroup = {
        id: message.contact.id,
        fullName: message.contact.fullName,
        email: message.contact.email,
        emails: message.contact.emails ?? [],
        position: message.contact.position,
        messages: [],
        lastSentAt: sentAt
      };
      group.contacts.push(contactGroup);
    }

    contactGroup.messages.push({
      id: message.id,
      subject: message.subject,
      body: typeof meta.renderedBody === "string" && meta.renderedBody.trim()
        ? meta.renderedBody
        : message.body,
      status: message.status,
      sentAt,
      bodyIncludesSignature: typeof meta.renderedBody === "string" && Boolean(meta.renderedBody.trim()),
      recipientEmail: messageRecipientEmail(message.metadata, message.contact.email),
      campaign: message.campaign
        ? { id: message.campaign.id, name: message.campaign.name, status: message.campaign.status }
        : null,
      resumeAttached: meta.resumeAttached === true
        || (meta.includeResume === true && typeof meta.resumeFileName === "string"),
      resumeFileName: typeof meta.resumeFileName === "string" ? meta.resumeFileName : null,
      coverLetterAttached: meta.coverLetterAttached === true,
      followUp: followUpRecord
        ? {
            id: followUpRecord.id,
            status: followUpRecord.status,
            scheduledFor: followUpRecord.scheduledFor.toISOString(),
            sentAt: followUpRecord.sentAt?.toISOString() ?? null,
            subject: followUpRecord.subject,
            body: followUpRecord.body,
            cancelReason: followUpRecord.cancelReason
          }
        : null
    });

    group.messageCount += 1;
    if (sentAt > group.lastSentAt) group.lastSentAt = sentAt;
    if (sentAt > contactGroup.lastSentAt) contactGroup.lastSentAt = sentAt;
  }

  const grouped = [...companies.values()].map((company) => ({
    ...company,
    contacts: company.contacts.sort((a, b) => b.lastSentAt.localeCompare(a.lastSentAt))
  }));
  grouped.sort((a, b) => b.lastSentAt.localeCompare(a.lastSentAt));

  return {
    companies: grouped,
    totals: {
      messages: messages.length,
      companies: grouped.length,
      people: grouped.reduce((sum, company) => sum + company.contacts.length, 0),
      resumes: messages.filter((message) => {
        const meta = message.metadata && typeof message.metadata === "object" && !Array.isArray(message.metadata)
          ? message.metadata as Record<string, unknown>
          : null;
        return Boolean(meta && (
          meta.resumeAttached === true ||
          (meta.includeResume === true && typeof meta.resumeFileName === "string")
        ));
      }).length,
      replies: messages.filter((message) => message.status === "REPLIED" || message.repliedAt).length
    }
  };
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
      messages: {
        where: { status: { in: ["DRAFT", "APPROVED", "PENDING_APPROVAL"] } },
        orderBy: { createdAt: "desc" }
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

  // Recipient emails are created up front so they can be reviewed/edited per
  // person. Reuse those drafts; fall back to the template for older campaigns.
  const draftByContact = new Map<string, typeof campaign.messages[number]>();
  for (const message of campaign.messages) {
    if (!draftByContact.has(message.contactId)) draftByContact.set(message.contactId, message);
  }

  // Schedule emails with delays
  const now = new Date();
  const delayMs = campaign.delayBetweenEmails * 1000;

  for (let i = 0; i < campaign.contacts.length; i++) {
    const campaignContact = campaign.contacts[i]!;
    const scheduledFor = new Date(now.getTime() + (i * delayMs));
    const draft = draftByContact.get(campaignContact.contact.id);

    if (draft) {
      const existingMeta = draft.metadata && typeof draft.metadata === "object" && !Array.isArray(draft.metadata)
        ? draft.metadata as Record<string, unknown>
        : {};
      await prisma.outreachMessage.update({
        where: { id: draft.id },
        data: {
          status: "SCHEDULED",
          metadata: {
            ...existingMeta,
            includeResume: campaign.includeResume,
            resumeFileName: campaign.includeResume ? resume?.fileName ?? null : null
          } as unknown as Prisma.InputJsonValue
        }
      });
    } else {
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
    }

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

      // Only mark FAILED if the row is still SCHEDULED. If a concurrent
      // run claimed it (SENDING) or already sent it, never overwrite that
      // state from this stale snapshot.
      const failed = await prisma.outreachMessage.updateMany({
        where: { id: message.id, status: "SCHEDULED" },
        data: {
          status: "FAILED",
          error: error instanceof Error ? error.message : "Unknown error",
        },
      });

      if (failed.count === 1) {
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
          companyLead: true,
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

  // Atomically claim the message before doing any sending work, so two
  // concurrent runs (scheduler overlap or a BullMQ retry) can never send
  // the same email — and therefore never schedule two follow-ups — twice.
  const claimed = await prisma.outreachMessage.updateMany({
    where: {
      id: messageId,
      status: { in: ["SCHEDULED", "APPROVED", "PENDING_APPROVAL"] },
    },
    data: { status: "SENDING" },
  });
  if (claimed.count === 0) {
    throw new Error("This message is already being sent or has already been sent.");
  }

  // Prepare Gmail credentials, refreshing the access token when needed
  const credentials: GmailCredentials = await getFreshGmailCredentials(emailAccount);

  const profile = message.contact.user.resume?.profile as ResumeProfile | null | undefined;
  const contactInfo = profile ? extractResumeContact(profile, message.contact.user.resume?.chunks) : null;
  // Plain text only, like a hand-typed email — no HTML part, no styling.
  const rendered = renderPlainTextEmail({
    body: message.body,
    signature: {
      name: profile?.fullName ?? message.contact.user.name,
      role: contactInfo?.currentRole || profile?.headline || profile?.roles?.[0] || null,
      email: contactInfo?.email || emailAccount.email,
      phone: contactInfo?.phone || null,
      links: contactInfo
        ? resumeSignatureLinks(contactInfo.links)
        : []
    }
  });

  // Prepare email message
  const emailMessage: EmailMessage = {
    to: message.contact.email,
    subject: message.subject,
    body: rendered.text,
  };

  // Add resume attachment if requested
  let resumeAttached = false;
  if (message.metadata && (message.metadata as any).includeResume && message.contact.user.resume?.filePath) {
    try {
      const resumeContent = await fs.readFile(message.contact.user.resume.filePath);
      emailMessage.attachments = [{
        filename: message.contact.user.resume.fileName,
        content: resumeContent,
        mimeType: "application/pdf",
      }];
      resumeAttached = true;
    } catch (error) {
      console.error("Failed to attach resume:", error);
    }
  }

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
        metadata: {
          ...(message.metadata && typeof message.metadata === "object" && !Array.isArray(message.metadata)
            ? message.metadata as Record<string, unknown>
            : {}),
          renderedBody: rendered.text,
          resumeAttached,
          resumeFileName: resumeAttached ? message.contact.user.resume?.fileName ?? null : null
        } as unknown as Prisma.InputJsonValue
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

    // Schedule the single follow-up if enabled. A per-recipient follow-up
    // (written with their email) wins; otherwise the campaign template is
    // filled per person/company exactly like the first email.
    const messageMeta = message.metadata && typeof message.metadata === "object" && !Array.isArray(message.metadata)
      ? message.metadata as Record<string, unknown>
      : {};
    const perPersonFollowUp = messageMeta.followUp && typeof messageMeta.followUp === "object"
      ? messageMeta.followUp as { subject?: unknown; body?: unknown }
      : null;
    const perPersonBody = typeof perPersonFollowUp?.body === "string" ? perPersonFollowUp.body.trim() : "";
    if (message.campaign?.followUpEnabled && (perPersonBody || message.campaign.followUpTemplate)) {
      const followUpDate = new Date();
      followUpDate.setDate(followUpDate.getDate() + (message.campaign.followUpDays || 7));

      const personalizedFollowUp = await personalizeEmail(
        perPersonBody || message.campaign.followUpTemplate || "",
        message.contact,
        message.contact.companyLead,
        message.contact.user.resume
      );

      const perPersonSubject = typeof perPersonFollowUp?.subject === "string" ? perPersonFollowUp.subject.trim() : "";

      await scheduleFollowUpOnce({
        messageId: message.id,
        scheduledFor: followUpDate,
        subject: normalizeFollowUpSubject(perPersonSubject, message.subject),
        body: personalizedFollowUp,
        originalBody: message.body,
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

  // Cancel all pending follow-ups (PENDING, plus SCHEDULED rows a worker
  // may have just claimed but not sent yet)
  await prisma.followUp.updateMany({
    where: {
      message: {
        campaignId,
      },
      status: { in: ["PENDING", "SCHEDULED"] },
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
 * Early reply sweep: a follow-up that isn't due yet is cancelled as soon
 * as the recipient replies — not only when its due time arrives — so its
 * status in Sent/activity is truthful and it can never fire afterwards.
 * Bounded to the 10 soonest-due pending rows per run (the worker ticks
 * every 10 minutes); atomic status flips avoid racing the due processor
 * or a manual cancel.
 */
async function cancelRepliedPendingFollowUps(now: Date) {
  const pending = await prisma.followUp.findMany({
    where: { status: "PENDING", scheduledFor: { gt: now } },
    include: {
      message: {
        include: {
          contact: {
            include: {
              user: { include: { emailAccount: true } }
            }
          }
        }
      }
    },
    orderBy: { scheduledFor: "asc" },
    take: 10
  });

  const credentialsByAccount = new Map<string, Promise<GmailCredentials>>();
  for (const followUp of pending) {
    try {
      const account = followUp.message.contact.user.emailAccount;
      if (!account?.isActive) continue;
      const recipientEmail = messageRecipientEmail(followUp.message.metadata, followUp.message.contact.email);
      if (!recipientEmail) continue;

      const cacheKey = account.email;
      let credentialsPromise = credentialsByAccount.get(cacheKey);
      if (!credentialsPromise) {
        credentialsPromise = getFreshGmailCredentials(account);
        credentialsByAccount.set(cacheKey, credentialsPromise);
      }
      const credentials = await credentialsPromise;

      const replied = await hasRecipientReplied(credentials, {
        threadId: followUp.message.threadId,
        originalMessageId: followUp.message.messageId,
        recipientEmail,
        since: followUp.message.sentAt ?? followUp.message.createdAt
      });
      if (!replied) continue;

      const cancelled = await prisma.followUp.updateMany({
        where: { id: followUp.id, status: "PENDING" },
        data: { status: "SKIPPED", cancelReason: "Reply detected — follow-up cancelled before it was due", cancelledAt: now }
      });
      if (cancelled.count > 0) {
        await prisma.outreachMessage.updateMany({
          where: { id: followUp.messageId, status: { not: "REPLIED" } },
          data: { status: "REPLIED", repliedAt: now }
        });
      }
    } catch (error) {
      console.error(`Early reply sweep failed for follow-up ${followUp.id}:`, error);
    }
  }
}

/**
 * Process due follow-ups
 */
export async function processFollowUps(options?: { onlyFollowUpId?: string }) {
  const now = new Date();
  // The worker's periodic sweep checks pending rows for replies early.
  // A manual "send now" targets one row and does the reply check during
  // its own send path below, so it skips the broad sweep.
  if (!options?.onlyFollowUpId) {
    await cancelRepliedPendingFollowUps(now);
  }
  // A row stuck in SCHEDULED (claimed) for over 15 minutes means the
  // claiming run died mid-send; it may be claimed again. Fresh claims
  // are never touched, so a live sender is never duplicated.
  const staleClaimBefore = new Date(now.getTime() - 15 * 60 * 1000);

  const dueFollowUps = await prisma.followUp.findMany({
    where: options?.onlyFollowUpId
      ? {
          id: options.onlyFollowUpId,
          scheduledFor: { lte: now },
          OR: [
            { status: "PENDING" },
            { status: "SCHEDULED", updatedAt: { lt: staleClaimBefore } },
          ],
        }
      : {
          scheduledFor: { lte: now },
          OR: [
            { status: "PENDING" },
            { status: "SCHEDULED", updatedAt: { lt: staleClaimBefore } },
          ],
        },
    include: {
      message: {
        include: {
          contact: {
            include: {
              companyLead: true,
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
    orderBy: { scheduledFor: "asc" },
    take: 10,
  });

  for (const followUp of dueFollowUps) {
    try {
      // Atomically claim this follow-up before any other work. Two
      // overlapping runs (scheduler tick + retry/manual trigger) fetch
      // the same PENDING rows, but only the run that flips the status
      // proceeds — the other sees count 0 and skips. This is what makes
      // the automatic send happen exactly once.
      // Include scheduledFor so a follow-up rescheduled to the future
      // while this run was preparing to claim it is never sent early.
      const claimed = await prisma.followUp.updateMany({
        where: { id: followUp.id, status: followUp.status, scheduledFor: { lte: now } },
        data: { status: "SCHEDULED", updatedAt: new Date() },
      });
      if (claimed.count === 0) {
        continue;
      }

      const skip = (cancelReason: string) =>
        prisma.followUp.update({
          where: { id: followUp.id },
          data: { status: "SKIPPED", cancelReason },
        });

      const emailAccount = followUp.message.contact.user.emailAccount;
      if (!emailAccount || !emailAccount.isActive) {
        await skip("No active email account");
        continue;
      }

      // Multi-address sends pin their exact recipient on the message; the
      // follow-up must go to that same address, not whichever address is
      // primary by the time it fires.
      const recipientEmail = messageRecipientEmail(followUp.message.metadata, followUp.message.contact.email);
      if (!recipientEmail) {
        await skip("Contact has no email address");
        continue;
      }

      const credentials = await getFreshGmailCredentials(emailAccount);

      // Never follow up if the person already replied — in this thread or
      // in a brand-new one (vacation/automated mail doesn't count).
      const replied = await hasRecipientReplied(credentials, {
        threadId: followUp.message.threadId,
        originalMessageId: followUp.message.messageId,
        recipientEmail,
        since: followUp.message.sentAt ?? followUp.message.createdAt
      });
      if (replied) {
        await prisma.$transaction([
          prisma.followUp.update({
            where: { id: followUp.id },
            data: { status: "SKIPPED", cancelReason: "Reply detected — follow-up cancelled" }
          }),
          prisma.outreachMessage.update({
            where: { id: followUp.messageId },
            data: { status: "REPLIED", repliedAt: new Date() }
          })
        ]);
        continue;
      }

      const profile = followUp.message.contact.user.resume?.profile as ResumeProfile | null | undefined;

      // Fill any remaining {{placeholders}} for this exact person/company
      // at send time as well (covers rows scheduled before per-person
      // filling existed), then strip resume/link lines so the follow-up
      // is only the short nudge about the original ask.
      const personalizedBody = sanitizeFollowUpBody(
        await personalizeEmail(
          followUp.body || "",
          followUp.message.contact,
          followUp.message.contact.companyLead,
          followUp.message.contact.user.resume
        )
      );
      if (!personalizedBody) {
        await skip("Follow-up is empty after removing resume/link lines");
        continue;
      }
      if (normalizeForComparison(personalizedBody) === normalizeForComparison(followUp.message.body || "")) {
        await skip("Follow-up body is identical to the original email");
        continue;
      }

      const personalizedSubject = (
        await personalizeEmail(
          followUp.subject || `Re: ${followUp.message.subject}`,
          followUp.message.contact,
          followUp.message.contact.companyLead,
          followUp.message.contact.user.resume
        )
      ).replace(/\s+/g, " ").trim();

      // No links or contact lines in a follow-up signature: it is just the
      // short nudge plus the sender's name/current role, exactly as typed.
      const rendered = renderPlainTextEmail({
        body: personalizedBody,
        signature: {
          name: profile?.fullName ?? followUp.message.contact.user.name,
          role: profile?.currentRole || profile?.headline || profile?.roles?.[0] || null,
          email: null,
          phone: null,
          links: []
        }
      });

      // No attachments and no HTML — a follow-up never carries the resume.
      const emailMessage: EmailMessage = {
        to: recipientEmail,
        subject: personalizedSubject || `Re: ${followUp.message.subject}`,
        body: rendered.text,
        threadId: followUp.message.threadId || undefined,
      };

      // Last-second re-check: a manual cancel (or the early reply sweep)
      // may have landed while this run was preparing the message. Never
      // send over a cancelled follow-up.
      const currentStatus = await prisma.followUp.findUnique({
        where: { id: followUp.id },
        select: { status: true }
      });
      if (!currentStatus || currentStatus.status === "CANCELLED" || currentStatus.status === "SKIPPED") {
        continue;
      }

      await sendGmailMessage(credentials, emailMessage);

      await prisma.followUp.updateMany({
        where: { id: followUp.id, status: "SCHEDULED" },
        data: {
          status: "SENT",
          sentAt: new Date(),
        },
      });
    } catch (error) {
      console.error(`Failed to send follow-up ${followUp.id}:`, error);

      // Mark SKIPPED rather than leaving the row claimable: if Gmail
      // accepted the message before the error surfaced, retrying could
      // deliver a duplicate. Exactly-once takes priority over retrying
      // a follow-up.
      await prisma.followUp.updateMany({
        where: { id: followUp.id, status: "SCHEDULED" },
        data: {
          status: "SKIPPED",
          cancelReason: error instanceof Error ? error.message : "Unknown error",
        },
      }).catch((updateError) => {
        console.error(`Failed to mark follow-up ${followUp.id} as skipped:`, updateError);
      });
    }
  }
}
