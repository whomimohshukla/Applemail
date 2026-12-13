import { prisma } from "../config/database.js";

/**
 * Follow-up scheduling rules shared by direct outreach and campaigns.
 *
 * A follow-up is a short nudge about the original ask — nothing else:
 * - never the resume/CV (no mention of attachments), and no attachment is
 *   ever sent with it;
 * - no repeated link lines (Portfolio/GitHub/LinkedIn stay in the first
 *   email only);
 * - never identical to the original email body;
 * - at most ONE follow-up per original message, ever (enforced by the
 *   unique constraint on FollowUp.messageId and re-checked here so a
 *   racing second schedule attempt returns the existing row instead of
 *   creating a duplicate or throwing).
 */

const LINK_LINE = /^(portfolio|github|linkedin|website|blog|twitter|x)\s*:\s*\S+/i;
const BARE_URL_LINE = /^https?:\/\/\S+$/i;

export function sanitizeFollowUpBody(body: string): string {
  return body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      if (LINK_LINE.test(trimmed) || BARE_URL_LINE.test(trimmed)) return false;
      // A line/sentence about attaching the resume has no place in a
      // follow-up — the resume went with the first email only.
      if (/\battach(ed|ment|ments)?\b/i.test(trimmed) && /\b(resume|cv)\b/i.test(trimmed)) return false;
      if (/^(my\s+)?(resume|cv)\b.*\b(attached|enclosed|included)\b/i.test(trimmed)) return false;
      return true;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeForComparison(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export async function scheduleFollowUpOnce(input: {
  messageId: string;
  scheduledFor: Date;
  subject?: string | null;
  body: string;
  originalBody?: string | null;
}) {
  const body = sanitizeFollowUpBody(input.body);
  if (!body) return null;
  if (input.originalBody && normalizeForComparison(body) === normalizeForComparison(input.originalBody)) {
    return null;
  }

  const existing = await prisma.followUp.findUnique({ where: { messageId: input.messageId } });
  if (existing) return existing;

  try {
    return await prisma.followUp.create({
      data: {
        messageId: input.messageId,
        scheduledFor: input.scheduledFor,
        status: "PENDING",
        ...(input.subject?.trim() ? { subject: input.subject.trim() } : {}),
        body
      }
    });
  } catch (error) {
    // Lost a race with another scheduler — the existing row is the one
    // and only follow-up for this message.
    if ((error as { code?: string })?.code === "P2002") {
      return prisma.followUp.findUnique({ where: { messageId: input.messageId } });
    }
    throw error;
  }
}
