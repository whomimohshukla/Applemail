import type { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { processFollowUps } from "./campaign.service.js";
import {
  cleanReplyBody,
  fetchThreadConversation,
  sendGmailMessage,
  type GmailThreadMessage
} from "./gmail.service.js";
import {
  extractResumeContact,
  generateFollowUpDraft,
  generateReplyDraftText,
  getFreshGmailCredentials,
  normalizeFollowUpSubject,
  recipientFirstName
} from "./outreach.service.js";
import type { ResumeProfile } from "./research.schemas.js";
import { renderPlainTextEmail, resumeSignatureLinks } from "./email-template.service.js";
import {
  followUpLengthIssue,
  messageRecipientEmail,
  normalizeForComparison,
  sanitizeFollowUpBody
} from "./followup.service.js";

type ConversationMessage = {
  id: string;
  subject: string;
  body: string;
  status: string;
  sentAt: Date | null;
  createdAt: Date;
  repliedAt: Date | null;
  metadata: Prisma.JsonValue | null;
  threadId: string | null;
  messageId: string | null;
  contact: {
    id: string;
    fullName: string;
    email: string | null;
    emails: string[];
    position: string | null;
    companyLead: {
      id: string;
      name: string;
      website: string | null;
      industry: string | null;
    } | null;
  };
  campaign: { id: string; name: string; status?: string } | null;
  followUps: Array<{
    id: string;
    status: string;
    scheduledFor: Date;
    sentAt: Date | null;
    subject: string | null;
    body: string | null;
    cancelReason: string | null;
    cancelledAt?: Date | null;
  }>;
};

type FollowUpRow = ConversationMessage["followUps"][number];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function replySkip(followUp: FollowUpRow | null): boolean {
  return Boolean(followUp && followUp.status === "SKIPPED" && /\breply\b/i.test(followUp.cancelReason ?? ""));
}

function previewText(body: string, maxLength = 180): string {
  const content = body.split(/\n\s*(?:best|kind|warm)\s+regards\b/i)[0] ?? body;
  const collapsed = content.replace(/\s+/g, " ").trim();
  return collapsed.length > maxLength ? `${collapsed.slice(0, maxLength - 1).trimEnd()}…` : collapsed;
}

function findOriginalGmailMessage(
  messages: GmailThreadMessage[],
  message: { messageId: string | null; subject: string },
  sentAt: Date
) {
  if (message.messageId) {
    const exact = messages.find((item) => item.id === message.messageId);
    if (exact) return exact;
  }
  const normalizedSubject = message.subject.trim().replace(/^re:\s*/i, "").toLowerCase();
  const windowMs = 2 * 60_000;
  return messages.find((item) =>
    item.isFromMe
    && Math.abs(new Date(item.receivedAt).getTime() - sentAt.getTime()) <= windowMs
    && item.subject.trim().replace(/^re:\s*/i, "").toLowerCase() === normalizedSubject
  ) ?? messages.find((item) =>
    item.isFromMe && Math.abs(new Date(item.receivedAt).getTime() - sentAt.getTime()) <= windowMs
  );
}

function replySubjectFor(originalSubject: string) {
  return formatReplySubject("", originalSubject);
}

function formatReplySubject(value: string | null | undefined, fallback: string | null | undefined) {
  const source = (value?.trim() || fallback?.trim() || "").replace(/[\r\n]+/g, " ").trim();
  const base = source.replace(/^(?:(?:re|fwd?):\s*)+/i, "").trim();
  return base ? `Re: ${base}` : "Re: your email";
}

function emailOfHeader(value: string | null | undefined): string | null {
  if (!value) return null;
  const angle = /<([^<>]+)>/.exec(value);
  const email = (angle?.[1] ?? value).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function followUpStateOf(followUp: FollowUpRow | null) {
  if (!followUp) return "none" as const;
  if (followUp.status === "PENDING" || followUp.status === "SCHEDULED") return "scheduled" as const;
  if (followUp.status === "SENT") return "sent" as const;
  if (followUp.status === "CANCELLED") return "cancelled" as const;
  return "skipped" as const;
}

function conversationFromMessage(message: ConversationMessage, accountActive: boolean) {
  const meta = asRecord(message.metadata);
  const followUpRow = message.followUps[0] ?? null;
  const replied = message.status === "REPLIED" || Boolean(message.repliedAt) || replySkip(followUpRow);
  const displayBody = typeof meta.renderedBody === "string" && meta.renderedBody.trim()
    ? meta.renderedBody
    : message.body;
  const sentAt = message.sentAt ?? message.createdAt;
  const recipientEmail = messageRecipientEmail(message.metadata, message.contact.email);
  const followUpEditable = Boolean(
    followUpRow && !replied && ["PENDING", "CANCELLED", "SKIPPED"].includes(followUpRow.status)
  );
  const lastActivityAt = [
    sentAt,
    message.repliedAt,
    followUpRow?.sentAt
  ].filter((value): value is Date => value instanceof Date).reduce(
    (latest, value) => (value.getTime() > latest.getTime() ? value : latest),
    sentAt
  );

  return {
    id: message.id,
    subject: message.subject,
    snippet: previewText(displayBody),
    body: displayBody,
    sentAt: sentAt.toISOString(),
    status: replied ? "REPLIED" : message.status,
    recipientEmail,
    gmailThreadId: message.threadId ?? null,
    contact: {
      id: message.contact.id,
      fullName: message.contact.fullName,
      email: message.contact.email,
      emails: message.contact.emails ?? [],
      position: message.contact.position
    },
    company: message.contact.companyLead
      ? {
          id: message.contact.companyLead.id,
          name: message.contact.companyLead.name,
          website: message.contact.companyLead.website,
          industry: message.contact.companyLead.industry
        }
      : null,
    campaign: message.campaign
      ? { id: message.campaign.id, name: message.campaign.name }
      : null,
    resumeAttached: meta.resumeAttached === true
      || (meta.includeResume === true && typeof meta.resumeFileName === "string"),
    resumeFileName: typeof meta.resumeFileName === "string" ? meta.resumeFileName : null,
    replied,
    repliedAt: (message.repliedAt ?? (replySkip(followUpRow) ? followUpRow?.cancelledAt ?? null : null))?.toISOString() ?? null,
    followUpState: followUpStateOf(followUpRow),
    followUp: followUpRow
      ? {
          id: followUpRow.id,
          status: followUpRow.status,
          scheduledFor: followUpRow.scheduledFor.toISOString(),
          sentAt: iso(followUpRow.sentAt),
          subject: followUpRow.subject,
          body: followUpRow.body,
          cancelReason: followUpRow.cancelReason,
          canCancel: followUpRow.status === "PENDING" || followUpRow.status === "SCHEDULED",
          canEdit: followUpEditable,
          canSendNow: Boolean(followUpEditable)
        }
      : null,
    canSchedule: accountActive && !replied,
    lastActivityAt: lastActivityAt.toISOString()
  };
}

export type FollowUpConversation = ReturnType<typeof conversationFromMessage>;

export async function listFollowUpInbox(userId: string) {
  const [messages, account] = await Promise.all([
    prisma.outreachMessage.findMany({
      where: { contact: { userId }, sentAt: { not: null } },
      orderBy: { sentAt: "desc" },
      take: 250,
      include: {
        contact: {
          select: {
            id: true,
            fullName: true,
            email: true,
            emails: true,
            position: true,
            companyLead: { select: { id: true, name: true, website: true, industry: true } }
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
            cancelReason: true,
            cancelledAt: true
          }
        }
      }
    }),
    prisma.emailAccount.findUnique({
      where: { userId },
      select: { email: true, isActive: true }
    })
  ]);

  const accountActive = Boolean(account?.isActive);
  const conversations = messages
    .map((message) => conversationFromMessage(message, accountActive))
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));

  return {
    conversations,
    totals: {
      all: conversations.length,
      needsFollowUp: conversations.filter(
        (item) => !item.replied && ["none", "cancelled", "skipped"].includes(item.followUpState)
      ).length,
      scheduled: conversations.filter(
        (item) => !item.replied && item.followUpState === "scheduled"
      ).length,
      sent: conversations.filter((item) => item.followUpState === "sent").length,
      replied: conversations.filter((item) => item.replied).length,
      cancelled: conversations.filter((item) => item.followUpState === "cancelled").length
    },
    emailAccount: account
      ? { connected: account.isActive, email: account.email }
      : { connected: false, email: null }
  };
}

export async function getFollowUpThread(userId: string, messageId: string) {
  const message = await prisma.outreachMessage.findFirst({
    where: { id: messageId, contact: { userId }, sentAt: { not: null } },
    include: {
      contact: {
        select: {
          id: true,
          fullName: true,
          email: true,
          emails: true,
          position: true,
          companyLead: { select: { id: true, name: true, website: true, industry: true } },
          user: {
            select: {
              emailAccount: {
                select: {
                  id: true,
                  email: true,
                  isActive: true,
                  accessToken: true,
                  refreshToken: true,
                  tokenExpiry: true
                }
              }
            }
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
          cancelReason: true,
          cancelledAt: true
        }
      }
    }
  });
  if (!message) throw new Error("Sent email not found.");

  const meta = asRecord(message.metadata);
  const account = message.contact.user.emailAccount;
  const accountActive = Boolean(account?.isActive);
  const recipientEmail = messageRecipientEmail(message.metadata, message.contact.email);
  const sentAt = message.sentAt ?? message.createdAt;
  const sinceMs = sentAt.getTime();

  let gmailMessages: GmailThreadMessage[] = [];
  let gmailError: string | null = null;

  if (account?.isActive && recipientEmail) {
    try {
      const credentials = await getFreshGmailCredentials(account);
      gmailMessages = await fetchThreadConversation(credentials, {
        accountEmail: account.email,
        threadId: message.threadId,
        originalMessageId: message.messageId,
        recipientEmail,
        since: sentAt
      });
    } catch (error) {
      gmailError = error instanceof Error ? error.message : "Could not load replies from Gmail.";
    }
  } else if (!account?.isActive) {
    gmailError = "Connect Gmail in Settings to sync replies from your inbox.";
  }

  const originalMessage = findOriginalGmailMessage(gmailMessages, message, sentAt);
  const originalGmailId = originalMessage?.id;
  const inbound = gmailMessages
    .filter((item) =>
      !item.isFromMe
      && !item.isAutomated
      && new Date(item.receivedAt).getTime() >= sinceMs - 60_000
    )
    .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
  const outgoingInThread = gmailMessages.filter((item) =>
    item.isFromMe
    && item.id !== message.messageId
    && item.id !== originalGmailId
    && new Date(item.receivedAt).getTime() >= sinceMs - 60_000
  );

  let effectiveStatus = message.status;
  let effectiveRepliedAt = message.repliedAt;
  let effectiveFollowUp: FollowUpRow | null = message.followUps[0] ? { ...message.followUps[0]! } : null;

  if (inbound.length > 0) {
    const earliestReplyAt = new Date(inbound[0]!.receivedAt);
    const nextRepliedAt = !effectiveRepliedAt || earliestReplyAt.getTime() < effectiveRepliedAt.getTime()
      ? earliestReplyAt
      : effectiveRepliedAt;
    const repliedAtChanged = !effectiveRepliedAt
      || nextRepliedAt.getTime() !== effectiveRepliedAt.getTime();
    if (effectiveStatus !== "REPLIED" || repliedAtChanged) {
      effectiveStatus = "REPLIED";
      effectiveRepliedAt = nextRepliedAt;
      await prisma.outreachMessage.updateMany({
        where: {
          id: message.id,
          OR: [{ status: { not: "REPLIED" } }, { repliedAt: null }, { repliedAt: { gt: effectiveRepliedAt } }]
        },
        data: { status: "REPLIED", repliedAt: effectiveRepliedAt }
      }).catch(() => undefined);
    }
    if (effectiveFollowUp?.status === "PENDING") {
      effectiveFollowUp = {
        ...effectiveFollowUp,
        status: "SKIPPED",
        cancelReason: "Reply detected — follow-up cancelled before it was due",
        cancelledAt: effectiveRepliedAt
      };
      await prisma.followUp.updateMany({
        where: { id: effectiveFollowUp.id, status: "PENDING" },
        data: {
          status: "SKIPPED",
          cancelReason: "Reply detected — follow-up cancelled before it was due",
          cancelledAt: new Date()
        }
      }).catch(() => undefined);
    }
  }

  const effectiveMessage: ConversationMessage = {
    ...message,
    status: effectiveStatus,
    repliedAt: effectiveRepliedAt,
    followUps: effectiveFollowUp ? [effectiveFollowUp] : []
  };
  const conversation = conversationFromMessage(effectiveMessage, accountActive);

  type TimelineItem = {
    id: string;
    type: "original" | "followup" | "reply";
    direction: "out" | "in";
    subject: string;
    body: string;
    from: string | null;
    fromName?: string;
    to: string | null;
    at: string;
    resumeAttached?: boolean;
    resumeFileName?: string | null;
    snippet?: string;
  };

  const timeline: TimelineItem[] = [];
  timeline.push({
    id: message.id,
    type: "original",
    direction: "out",
    subject: message.subject,
    body: originalMessage?.body || conversation.body,
    from: account?.email ?? null,
    to: recipientEmail,
    at: sentAt.toISOString(),
    resumeAttached: conversation.resumeAttached,
    resumeFileName: conversation.resumeFileName
  });

  const sentFollowUpAt = effectiveFollowUp?.status === "SENT"
    ? new Date(effectiveFollowUp.sentAt ?? effectiveFollowUp.scheduledFor).getTime()
    : null;
  const followUpBodyNorm = normalizeForComparison(cleanReplyBody(effectiveFollowUp?.body ?? ""));
  let followUpShown = false;
  for (const outgoing of outgoingInThread) {
    const outgoingAt = new Date(outgoing.receivedAt).getTime();
    // Match the one outgoing message close to the recorded follow-up send
    // time AND containing its check-in text. That one is the follow-up; any
    // other outgoing message is a manual reply continuing the conversation.
    const isFollowUpSend = Boolean(
      sentFollowUpAt !== null
      && !followUpShown
      && Math.abs(outgoingAt - sentFollowUpAt) <= 15 * 60_000
      && (!followUpBodyNorm
        || normalizeForComparison(cleanReplyBody(outgoing.body)).includes(followUpBodyNorm))
    );
    if (isFollowUpSend) followUpShown = true;
    timeline.push({
      id: outgoing.id,
      type: isFollowUpSend ? "followup" : "reply",
      direction: "out",
      subject: outgoing.subject
        || (isFollowUpSend ? effectiveFollowUp?.subject : null)
        || replySubjectFor(message.subject),
      body: outgoing.body || (isFollowUpSend ? effectiveFollowUp?.body : "") || "",
      from: outgoing.from || account?.email || null,
      fromName: outgoing.fromName || undefined,
      to: outgoing.to || recipientEmail,
      at: outgoing.receivedAt
    });
  }
  if (!followUpShown && effectiveFollowUp?.status === "SENT") {
    timeline.push({
      id: effectiveFollowUp.id,
      type: "followup",
      direction: "out",
      subject: effectiveFollowUp.subject || replySubjectFor(message.subject),
      body: effectiveFollowUp.body || "",
      from: account?.email ?? null,
      to: recipientEmail,
      at: (effectiveFollowUp.sentAt ?? effectiveFollowUp.scheduledFor).toISOString()
    });
  }

  const replies = inbound.map((incoming) => {
    const body = cleanReplyBody(incoming.body || incoming.snippet || "");
    return {
      id: incoming.id,
      from: incoming.from,
      fromName: incoming.fromName,
      to: incoming.to,
      subject: incoming.subject,
      receivedAt: incoming.receivedAt,
      body,
      snippet: incoming.snippet || previewText(body)
    };
  });

  for (const reply of replies) {
    timeline.push({
      id: reply.id,
      type: "reply",
      direction: "in",
      subject: reply.subject,
      body: reply.body,
      from: reply.from,
      fromName: reply.fromName || undefined,
      to: reply.to,
      at: reply.receivedAt,
      snippet: reply.snippet
    });
  }

  timeline.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  return {
    conversation,
    timeline,
    replies,
    gmailError
  };
}

const replySendLocks = new Set<string>();

async function loadReplyContext(userId: string, messageId: string) {
  const message = await prisma.outreachMessage.findFirst({
    where: { id: messageId, contact: { userId }, sentAt: { not: null } },
    include: {
      contact: {
        include: {
          companyLead: { select: { id: true, name: true, website: true, industry: true } },
          user: {
            select: {
              id: true,
              name: true,
              emailAccount: {
                select: {
                  id: true,
                  email: true,
                  isActive: true,
                  accessToken: true,
                  refreshToken: true,
                  tokenExpiry: true
                }
              },
              resume: { select: { profile: true, chunks: true } }
            }
          }
        }
      },
      followUps: {
        orderBy: { scheduledFor: "asc" },
        take: 1,
        select: { id: true, status: true }
      }
    }
  });
  if (!message) throw new Error("Sent email not found.");
  const account = message.contact.user.emailAccount;
  if (!account?.isActive) {
    throw new Error("Connect Gmail in Settings before replying.");
  }
  const recipientEmail = messageRecipientEmail(message.metadata, message.contact.email);
  if (!recipientEmail) throw new Error("This contact has no email address.");
  const sentAt = message.sentAt ?? message.createdAt;
  const credentials = await getFreshGmailCredentials(account);
  const gmailMessages = await fetchThreadConversation(credentials, {
    accountEmail: account.email,
    threadId: message.threadId,
    originalMessageId: message.messageId,
    recipientEmail,
    since: sentAt
  });
  const originalMessage = findOriginalGmailMessage(gmailMessages, message, sentAt);
  const inbound = gmailMessages
    .filter((item) =>
      !item.isFromMe
      && !item.isAutomated
      && new Date(item.receivedAt).getTime() >= sentAt.getTime() - 60_000
    )
    .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
  return {
    message,
    account,
    recipientEmail,
    sentAt,
    credentials,
    gmailMessages,
    originalMessage,
    inbound,
    reply: inbound[inbound.length - 1] ?? null
  };
}

function replyDraftContext(context: Awaited<ReturnType<typeof loadReplyContext>>) {
  const meta = asRecord(context.message.metadata);
  const originalBody = typeof meta.renderedBody === "string" && meta.renderedBody.trim()
    ? meta.renderedBody
    : context.message.body;
  const resume = context.message.contact.user.resume;
  const profile = resume?.profile as ResumeProfile | undefined;
  const contactInfo = profile ? extractResumeContact(profile, resume?.chunks) : null;
  return {
    originalBody,
    contactInfo,
    candidateName: profile?.fullName || context.message.contact.user.name,
    candidateRole: contactInfo?.currentRole || profile?.headline || profile?.roles?.[0] || null,
    candidateSummary: profile ? [profile.headline, profile.summary].filter(Boolean).join(" — ") : null
  };
}

/** Draft a reply to the latest inbound reply in this thread (never sends). */
export async function generateReplyDraftForMessage(userId: string, messageId: string) {
  const context = await loadReplyContext(userId, messageId);
  const reply = context.reply;
  if (!reply) throw new Error("No reply found on this email yet.");
  const draftCtx = replyDraftContext(context);
  const body = await generateReplyDraftText({
    userId,
    leadId: context.message.contact.companyLeadId,
    recipientName: context.message.contact.fullName,
    recipientFirstName: recipientFirstName(context.message.contact.fullName),
    recipientRole: context.message.contact.position,
    companyName: context.message.contact.companyLead?.name ?? null,
    subject: context.message.subject,
    originalBody: draftCtx.originalBody,
    replyBody: cleanReplyBody(reply.body || reply.snippet || ""),
    candidateName: draftCtx.candidateName,
    candidateRole: draftCtx.candidateRole,
    candidateSummary: draftCtx.candidateSummary
  });
  return {
    subject: formatReplySubject(reply.subject, context.message.subject),
    body
  };
}

/**
 * Explicitly send the user's reply to the latest inbound reply, in the same
 * Gmail thread. Appends the candidate's real plain-text signature, sets
 * In-Reply-To/References headers, requires an actual reply to respond to,
 * blocks accidental duplicate sends, and cancels any pending follow-up.
 */
export async function sendReplyToConversation(input: {
  userId: string;
  messageId: string;
  subject?: string;
  body: string;
}) {
  const rawBody = input.body.replace(/\r\n/g, "\n").trim();
  if (!rawBody) throw new Error("Write a reply message first.");
  if (rawBody.length > 8000) throw new Error("Keep the reply under 8,000 characters.");
  if (replySendLocks.has(input.messageId)) {
    throw new Error("This reply is sending right now. Give it a moment.");
  }
  replySendLocks.add(input.messageId);
  try {
    const context = await loadReplyContext(input.userId, input.messageId);
    const latestReply = context.reply;
    if (!latestReply) throw new Error("No reply found on this email yet.");
    const latestReplyAt = new Date(latestReply.receivedAt).getTime();
    const normalizedBody = normalizeForComparison(rawBody);
    const alreadySent = context.gmailMessages.some((item) => {
      if (!item.isFromMe) return false;
      if (new Date(item.receivedAt).getTime() < latestReplyAt) return false;
      const outgoing = normalizeForComparison(cleanReplyBody(item.body || ""));
      return Boolean(outgoing) && (
        outgoing === normalizedBody
        || (normalizedBody.length >= 12 && outgoing.includes(normalizedBody))
      );
    });
    if (alreadySent) {
      throw new Error("This reply was already sent after their message. Refresh the thread to see it.");
    }

    const draftCtx = replyDraftContext(context);
    const rendered = renderPlainTextEmail({
      body: rawBody,
      signature: {
        name: draftCtx.candidateName,
        role: draftCtx.candidateRole,
        email: draftCtx.contactInfo?.email || context.account.email,
        phone: draftCtx.contactInfo?.phone || null,
        links: draftCtx.contactInfo ? resumeSignatureLinks(draftCtx.contactInfo.links) : []
      }
    });
    const replyToEmail = emailOfHeader(latestReply.from) ?? context.recipientEmail;
    if (!replyToEmail) throw new Error("Could not find the address to reply to.");
    const subject = formatReplySubject(input.subject, latestReply.subject || context.message.subject);
    const threadId = latestReply.threadId
      || context.originalMessage?.threadId
      || context.message.threadId
      || undefined;
    const inReplyTo = latestReply.rfcMessageId || undefined;
    const references = [...new Set([
      ...(latestReply.references ?? []),
      ...(latestReply.rfcMessageId ? [latestReply.rfcMessageId] : [])
    ])];

    const result = await sendGmailMessage(context.credentials, {
      to: replyToEmail,
      subject,
      body: rendered.text,
      threadId,
      inReplyTo,
      references
    });
    const sentAt = new Date();
    const earliestReplyAt = new Date(context.inbound[0]!.receivedAt);
    await prisma.outreachMessage.updateMany({
      where: {
        id: context.message.id,
        OR: [
          { status: { not: "REPLIED" } },
          { repliedAt: null },
          { repliedAt: { gt: earliestReplyAt } }
        ]
      },
      data: { status: "REPLIED", repliedAt: earliestReplyAt }
    }).catch(() => undefined);
    const pending = context.message.followUps.find((item) => item.status === "PENDING");
    if (pending) {
      await prisma.followUp.updateMany({
        where: { id: pending.id, status: "PENDING" },
        data: {
          status: "SKIPPED",
          cancelReason: "Reply detected — follow-up cancelled before it was due",
          cancelledAt: sentAt
        }
      }).catch(() => undefined);
    }
    return {
      reply: {
        id: result.messageId,
        threadId: result.threadId,
        to: replyToEmail,
        subject,
        body: rendered.text,
        sentAt: sentAt.toISOString()
      }
    };
  } finally {
    replySendLocks.delete(input.messageId);
  }
}

export async function generateFollowUpDraftForMessage(userId: string, messageId: string) {
  const message = await prisma.outreachMessage.findFirst({
    where: { id: messageId, contact: { userId }, sentAt: { not: null } },
    select: { id: true }
  });
  if (!message) throw new Error("Sent email not found.");
  const draft = await generateFollowUpDraft({ userId, messageId });
  return { ...draft, days: 4 };
}

export async function scheduleOrSendFollowUp(input: {
  userId: string;
  messageId: string;
  action: "schedule" | "send_now";
  days?: number;
  subject?: string;
  body?: string;
}) {
  const message = await prisma.outreachMessage.findFirst({
    where: { id: input.messageId, contact: { userId: input.userId }, sentAt: { not: null } },
    include: {
      contact: {
        include: {
          user: {
            include: {
              emailAccount: {
                select: {
                  id: true,
                  email: true,
                  isActive: true,
                  accessToken: true,
                  refreshToken: true,
                  tokenExpiry: true
                }
              }
            }
          }
        }
      },
      followUps: { orderBy: { scheduledFor: "asc" } }
    }
  });
  if (!message) throw new Error("Sent email not found.");

  const account = message.contact.user.emailAccount;
  if (!account?.isActive) {
    throw new Error("Connect Gmail in Settings before scheduling a follow-up.");
  }
  const existing = message.followUps[0] ?? null;
  if (existing?.status === "SENT") {
    throw new Error("This follow-up has already been sent.");
  }
  if (existing?.status === "SCHEDULED") {
    throw new Error("This follow-up is being sent right now. Refresh in a moment.");
  }
  if (message.status === "REPLIED" || message.repliedAt || replySkip(existing)) {
    throw new Error("They already replied to this email — no follow-up is needed.");
  }

  const recipientEmail = messageRecipientEmail(message.metadata, message.contact.email);
  if (!recipientEmail) throw new Error("This contact has no email address.");
  const sentAt = message.sentAt ?? message.createdAt;

  // Live reply check before scheduling/sending. If Gmail itself is briefly
  // unreachable, the worker's send-time reply check still guards delivery.
  try {
    const credentials = await getFreshGmailCredentials(account);
    const messages = await fetchThreadConversation(credentials, {
      accountEmail: account.email,
      threadId: message.threadId,
      originalMessageId: message.messageId,
      recipientEmail,
      since: sentAt
    });
    const reply = messages.find((item) =>
      !item.isFromMe
      && !item.isAutomated
      && new Date(item.receivedAt).getTime() >= sentAt.getTime() - 60_000
    );
    if (reply) {
      const repliedAt = new Date(reply.receivedAt);
      await prisma.outreachMessage.updateMany({
        where: {
          id: message.id,
          OR: [{ status: { not: "REPLIED" } }, { repliedAt: null }]
        },
        data: { status: "REPLIED", repliedAt }
      });
      if (existing && existing.status === "PENDING") {
        await prisma.followUp.updateMany({
          where: { id: existing.id, status: "PENDING" },
          data: {
            status: "SKIPPED",
            cancelReason: "Reply detected — follow-up cancelled before it was due",
            cancelledAt: new Date()
          }
        });
      }
      throw new Error("They already replied to this email — no follow-up is needed.");
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("They already replied")) throw error;
    console.warn("[follow-up] reply check before schedule failed:", error instanceof Error ? error.message : error);
  }

  const meta = asRecord(message.metadata);
  const originalBody = typeof meta.renderedBody === "string" && meta.renderedBody.trim()
    ? meta.renderedBody
    : message.body;

  let subjectInput = input.subject?.trim() ?? "";
  let bodyInput = input.body?.trim() ?? "";
  if (!bodyInput) {
    const draft = await generateFollowUpDraft({ userId: input.userId, messageId: message.id });
    if (!subjectInput) subjectInput = draft.subject;
    bodyInput = draft.body;
  }

  const sanitizedBody = sanitizeFollowUpBody(bodyInput);
  if (!sanitizedBody) throw new Error("Write a short follow-up message first.");
  if (normalizeForComparison(sanitizedBody) === normalizeForComparison(originalBody)) {
    throw new Error("Your follow-up repeats the original email word-for-word. Add a short check-in instead.");
  }
  const lengthIssue = followUpLengthIssue(sanitizedBody);
  if (lengthIssue) throw new Error(lengthIssue);

  const subject = normalizeFollowUpSubject(subjectInput || existing?.subject || "", message.subject);
  const days = Math.min(30, Math.max(1, Math.round(input.days ?? 4)));
  const scheduledFor = input.action === "send_now"
    ? new Date()
    : new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  let followUp;
  if (existing) {
    // Only rewrite rows that are still editable. If the worker claimed this
    // row in the meantime (SCHEDULED) or sent it (SENT), do not overwrite
    // it and risk a duplicate send.
    const updated = await prisma.followUp.updateMany({
      where: { id: existing.id, status: { in: ["PENDING", "CANCELLED", "SKIPPED"] } },
      data: {
        scheduledFor,
        subject,
        body: sanitizedBody,
        status: "PENDING",
        cancelReason: null,
        cancelledAt: null,
        sentAt: null
      }
    });
    if (updated.count === 0) {
      const current = await prisma.followUp.findUnique({
        where: { id: existing.id },
        select: { status: true }
      });
      if (current?.status === "SENT") {
        throw new Error("This follow-up has already been sent.");
      }
      throw new Error("This follow-up is being sent right now. Refresh in a moment.");
    }
    followUp = await prisma.followUp.findUniqueOrThrow({ where: { id: existing.id } });
  } else {
    try {
      followUp = await prisma.followUp.create({
        data: {
          messageId: message.id,
          scheduledFor,
          subject,
          body: sanitizedBody,
          status: "PENDING"
        }
      });
    } catch (error) {
      if ((error as { code?: string })?.code === "P2002") {
        throw new Error("A follow-up is already scheduled for this email. Refresh to see it.");
      }
      throw error;
    }
  }

  if (input.action === "send_now") {
    // Reuse the exact same claim/reply-check/send pipeline as the worker;
    // only this follow-up is selected so other due rows are untouched.
    await processFollowUps({ onlyFollowUpId: followUp.id });
    const result = await prisma.followUp.findUnique({ where: { id: followUp.id } });
    if (!result || result.status !== "SENT") {
      throw new Error(result?.cancelReason || "Could not send the follow-up. Check your Gmail connection and try again.");
    }
    followUp = result;
  }

  return {
    followUp: {
      id: followUp.id,
      status: followUp.status,
      scheduledFor: followUp.scheduledFor.toISOString(),
      sentAt: iso(followUp.sentAt),
      subject: followUp.subject,
      body: followUp.body,
      cancelReason: followUp.cancelReason
    }
  };
}
