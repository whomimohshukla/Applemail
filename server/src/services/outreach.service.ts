import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import {
  getConfiguredModels,
  getResearchChatModel,
  isModelConfigured
} from "./resume.service.js";
import {
  searchTavily,
  TavilySearchError,
  type SearchEvidence
} from "./company-research.agent.js";
import type { ResumeProfile } from "./research.schemas.js";
import { findContact, ContactOutError } from "./contactout.service.js";
import { selectBestApiKey } from "./contact-management.service.js";
import {
  refreshGmailToken,
  sendGmailMessage,
  type GmailCredentials
} from "./gmail.service.js";

const discoveredPeopleSchema = z.object({
  people: z.array(z.object({
    fullName: z.string().trim().min(2).max(120),
    position: z.string().trim().max(160).default(""),
    linkedinUrl: z.string().url().nullable().default(null),
    evidenceUrl: z.string().url(),
    reason: z.string().trim().max(500).default("")
  })).max(12)
});

const emailDraftSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(4000),
  followUpSubject: z.string().trim().max(160).default(""),
  followUpBody: z.string().trim().max(2000).default("")
});

export type DiscoveredPerson = {
  fullName: string;
  position: string;
  linkedinUrl: string | null;
  evidenceUrl: string;
  reason: string;
};

export type EmailDraft = z.infer<typeof emailDraftSchema>;

function evidenceKey(value: string) {
  try {
    const url = new URL(value);
    url.hash = "";
    if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
    return url.href;
  } catch {
    return value;
  }
}

function linkedinProfileUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;
    if (!/^\/in\//i.test(url.pathname)) return null;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function companyDomain(website: string | null) {
  if (!website) return null;
  try {
    return new URL(website).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function splitName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}

export async function getContactOutKey(userId: string) {
  const stored = await selectBestApiKey(userId, "contactout");
  return stored ?? env.CONTACTOUT_API_KEY ?? null;
}

export async function resolveOutreachModelId(
  userId: string,
  leadId: string,
  requestedModelId?: string | null
) {
  if (requestedModelId && isModelConfigured(requestedModelId)) {
    return requestedModelId;
  }

  const latest = await prisma.researchCompany.findFirst({
    where: { leadId, run: { userId } },
    orderBy: { run: { createdAt: "desc" } },
    select: { run: { select: { modelId: true } } }
  });
  if (latest?.run.modelId && isModelConfigured(latest.run.modelId)) {
    return latest.run.modelId;
  }

  const configured = getConfiguredModels();
  if (configured.length === 0) {
    throw new Error("No AI model is configured. Add OPENAI_API_KEY or GEMINI_API_KEY to server/.env.");
  }
  return configured[0]!.id;
}

async function getResearchContext(userId: string, leadId: string) {
  const researchCompany = await prisma.researchCompany.findFirst({
    where: { leadId, run: { userId } },
    orderBy: { run: { createdAt: "desc" } },
    include: { run: { select: { prompt: true, modelId: true } } }
  });
  return {
    prompt: researchCompany?.run.prompt ?? "",
    modelId: researchCompany?.run.modelId ?? null
  };
}

/**
 * Find senior people at a company from public sources, then use ContactOut
 * (when configured) to resolve work emails.
 */
export async function discoverCompanyPeople(input: {
  companyName: string;
  website: string | null;
  industry: string | null;
  location: string | null;
  prompt: string;
  profile: ResumeProfile;
  modelId: string;
}) {
  if (!env.TAVILY_API_KEY) {
    throw new Error("People search is not configured. Add TAVILY_API_KEY to server/.env.");
  }

  const locationFocus = input.location ? ` ${input.location}` : "";
  const roleFocus = "founder co-founder CEO CTO COO VP head of product head of engineering head of people HR human resources talent recruiter hiring manager";
  const queries = [
    `"${input.companyName}" founder CEO LinkedIn`,
    `"${input.companyName}" leadership team${locationFocus}`,
    `site:linkedin.com/in "${input.companyName}" (${roleFocus})`,
    `"${input.companyName}" ${input.industry ?? ""} people team about`.trim()
  ].map((query) => query.slice(0, 300));

  const searchSets = await Promise.allSettled(queries.map((query) => searchTavily(query)));
  const evidenceByUrl = new Map<string, SearchEvidence>();
  let failures = 0;
  for (const set of searchSets) {
    if (set.status === "rejected") {
      failures += 1;
      continue;
    }
    for (const result of set.value) {
      evidenceByUrl.set(evidenceKey(result.url), result);
    }
  }
  if (evidenceByUrl.size === 0) {
    if (failures === searchSets.length) {
      const reason = searchSets.find((set) => set.status === "rejected");
      if (reason?.status === "rejected" && reason.reason instanceof TavilySearchError) {
        throw reason.reason;
      }
      throw new Error("People search could not reach a public web source. Try again.");
    }
    throw new Error("No public people or team pages were found for this company.");
  }

  const evidence = [...evidenceByUrl.values()].map(({ title, url, content }) => ({
    title: title.slice(0, 300),
    url,
    content: content.slice(0, 2_000)
  }));

  const model = getResearchChatModel(input.modelId).withStructuredOutput(discoveredPeopleSchema);
  const response = await model.invoke([
    "You identify real senior people at a specific company using only the supplied public web search results.",
    "Prefer founders, CEOs, CTOs, VPs, heads of engineering/product, HR/people leads, hiring managers, and talent/recruiting leads.",
    "Do not invent names, roles, or LinkedIn URLs. Only return a person when the supplied evidence names them and connects them to the company.",
    "Return the exact evidence URL copied from the supplied results for every person.",
    "LinkedIn URLs must be real linkedin.com/in profile URLs from the supplied evidence; otherwise use null.",
    "Do not include personal contact information such as email addresses or phone numbers.",
    `Company: ${input.companyName}`,
    `Company website: ${input.website ?? "unknown"}`,
    `Industry: ${input.industry ?? "unknown"}`,
    `Location: ${input.location ?? "unknown"}`,
    `User's outreach intent: ${input.prompt || "Find the best senior people to contact for a thoughtful cold email."}`,
    `User's background: ${JSON.stringify({
      headline: input.profile.headline,
      roles: input.profile.roles,
      skills: input.profile.skills.slice(0, 8)
    })}`,
    `Search results: ${JSON.stringify(evidence)}`,
    "Return up to 8 people, strongest outreach targets first."
  ].join("\n\n"));

  const seen = new Set<string>();
  const people: DiscoveredPerson[] = [];
  for (const person of response.people) {
    const verifiedEvidence = evidenceByUrl.get(evidenceKey(person.evidenceUrl));
    if (!verifiedEvidence) continue;
    const linkedinUrl = linkedinProfileUrl(person.linkedinUrl);
    const key = `${person.fullName.toLowerCase()}|${linkedinUrl ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({
      fullName: person.fullName.trim(),
      position: (person.position ?? "").trim(),
      linkedinUrl,
      evidenceUrl: verifiedEvidence.url,
      reason: (person.reason ?? "").trim()
    });
  }
  return people.slice(0, 8);
}

export async function saveDiscoveredContacts(input: {
  userId: string;
  leadId: string;
  companyName: string;
  website: string | null;
  people: DiscoveredPerson[];
  apiKey: string | null;
}) {
  const warnings: string[] = [];
  const domain = companyDomain(input.website);
  let emailsFound = 0;

  for (const person of input.people) {
    let result: Awaited<ReturnType<typeof findContact>> | null = null;
    if (input.apiKey) {
      try {
        const { firstName, lastName } = splitName(person.fullName);
        result = await findContact(input.apiKey, person.linkedinUrl
          ? { linkedinUrl: person.linkedinUrl }
          : {
              firstName,
              lastName,
              companyName: input.companyName,
              ...(domain ? { companyDomain: domain } : {})
            });
      } catch (error) {
        if (error instanceof ContactOutError) {
          if (error.code === "INVALID_API_KEY") {
            warnings.push("ContactOut rejected the saved API key. Update it in Settings to find emails.");
          } else if (error.code === "SANDBOX_KEY") {
            warnings.push("ContactOut is using a sandbox/demo key that only returns sample data. Request full API access at contactout.com/meeting.");
          } else if (error.code === "INSUFFICIENT_CREDITS") {
            warnings.push("ContactOut has no credits left. People were saved without emails.");
          } else if (error.code === "RATE_LIMITED") {
            warnings.push("ContactOut rate-limited the lookup. Use “Find email” on each person to retry.");
          } else if (error.code === "NETWORK_ERROR") {
            warnings.push("Could not reach ContactOut. People were saved without emails.");
          }
        }
      }
    }

    const resultEmail = result?.email ?? null;
    if (resultEmail) emailsFound += 1;

    const fullName = result?.fullName || person.fullName;
    const { firstName, lastName } = splitName(fullName);
    let existing = resultEmail
      ? await prisma.contact.findFirst({ where: { userId: input.userId, email: resultEmail } })
      : null;
    if (!existing) {
      existing = await prisma.contact.findFirst({
        where: {
          userId: input.userId,
          companyLeadId: input.leadId,
          OR: [
            ...(person.linkedinUrl ? [{ linkedinUrl: person.linkedinUrl }] : []),
            { fullName }
          ]
        }
      });
    }

    const email = resultEmail ?? existing?.email ?? null;
    const data = {
      companyLeadId: input.leadId,
      firstName: result?.firstName || firstName,
      lastName: result?.lastName || lastName,
      fullName,
      email,
      emailVerified: result?.verified ?? existing?.emailVerified ?? false,
      emailSource: result ? "contactout" : existing?.emailSource ?? "public-profile",
      position: result?.position || person.position || existing?.position || null,
      linkedinUrl: result?.linkedinUrl || person.linkedinUrl || existing?.linkedinUrl,
      phoneNumber: result?.phoneNumber ?? existing?.phoneNumber ?? null,
      confidence: result?.confidence ?? existing?.confidence ?? null,
      sourceProvider: result ? "contactout" : existing?.sourceProvider ?? "web-search",
      sourceData: {
        evidenceUrl: person.evidenceUrl,
        reason: person.reason,
        contactOut: result
      } as unknown as Prisma.InputJsonValue,
      apiCreditsUsed: result?.creditsUsed ?? 0
    };

    if (existing) {
      await prisma.contact.update({ where: { id: existing.id }, data });
    } else {
      await prisma.contact.create({ data: { userId: input.userId, ...data } });
    }
  }

  return { emailsFound, warnings: [...new Set(warnings)] };
}

export async function findEmailForContact(userId: string, contactId: string) {
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, userId },
    include: { companyLead: true }
  });
  if (!contact) throw new Error("Contact not found.");
  if (!contact.companyLead) throw new Error("This contact is not linked to a company.");

  const apiKey = await getContactOutKey(userId);
  if (!apiKey) {
    throw new Error("Add your ContactOut API key in Settings to look up emails.");
  }

  const { firstName, lastName } = splitName(contact.fullName);
  const domain = companyDomain(contact.companyLead.website);
  let result: Awaited<ReturnType<typeof findContact>>;
  try {
    result = await findContact(apiKey, contact.linkedinUrl
      ? { linkedinUrl: contact.linkedinUrl }
      : {
          firstName,
          lastName,
          companyName: contact.companyLead.name,
          ...(domain ? { companyDomain: domain } : {})
        });
  } catch (error) {
    if (error instanceof ContactOutError) {
      switch (error.code) {
        case "INVALID_API_KEY":
          throw new Error("ContactOut rejected the saved API key. Re-save it in Settings and try again.");
        case "SANDBOX_KEY":
          throw new Error("Your ContactOut key is a sandbox/demo key, so it only returns sample data. Request full API access at contactout.com/meeting.");
        case "INSUFFICIENT_CREDITS":
          throw new Error("ContactOut has no credits left. Top up your ContactOut account and try again.");
        case "RATE_LIMITED":
          throw new Error("ContactOut is rate limiting lookups. Wait a minute and try again.");
        case "NETWORK_ERROR":
          throw new Error("Could not reach ContactOut. Check your connection and try again.");
        case "NOT_FOUND":
          throw new Error("ContactOut could not match this person. Paste the email manually or check their LinkedIn URL.");
        default:
          throw new Error(error.message);
      }
    }
    throw error;
  }

  if (!result.email) {
    throw new Error("ContactOut matched this person but returned no email. Try the manual entry below.");
  }

  const duplicate = await prisma.contact.findFirst({
    where: { userId, email: result.email, id: { not: contact.id } }
  });
  if (duplicate) {
    throw new Error("That email is already saved on another contact.");
  }

  const existingSourceData =
    typeof contact.sourceData === "object" && contact.sourceData !== null && !Array.isArray(contact.sourceData)
      ? (contact.sourceData as Record<string, unknown>)
      : {};

  return prisma.contact.update({
    where: { id: contact.id },
    data: {
      email: result.email,
      emailVerified: result.verified,
      emailSource: "contactout",
      position: result.position || contact.position,
      linkedinUrl: result.linkedinUrl || contact.linkedinUrl,
      phoneNumber: result.phoneNumber || contact.phoneNumber,
      confidence: Math.max(result.confidence, contact.confidence ?? 0),
      sourceProvider: "contactout",
      sourceData: { ...existingSourceData, contactOut: result } as unknown as Prisma.InputJsonValue,
      apiCreditsUsed: { increment: result.creditsUsed }
    }
  });
}

/**
 * Save an email the user found manually (e.g. on Apollo or the company site).
 */
export async function saveContactEmail(input: {
  userId: string;
  leadId: string;
  contactId: string;
  email: string;
}) {
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId },
    select: { id: true }
  });
  if (!contact) throw new Error("Contact not found for this company.");

  const email = input.email.trim().toLowerCase();
  const duplicate = await prisma.contact.findFirst({
    where: { userId: input.userId, email, id: { not: contact.id } },
    select: { id: true }
  });
  if (duplicate) {
    throw new Error("That email is already saved on another contact.");
  }

  return prisma.contact.update({
    where: { id: contact.id },
    data: {
      email,
      emailVerified: false,
      emailSource: "manual"
    }
  });
}

export async function generateOutreachEmail(input: {
  userId: string;
  leadId: string;
  contactId: string;
  modelId: string;
}): Promise<EmailDraft> {
  const [resume, lead, contact, research] = await Promise.all([
    prisma.resume.findUnique({ where: { userId: input.userId } }),
    prisma.companyLead.findFirst({ where: { id: input.leadId, userId: input.userId } }),
    prisma.contact.findFirst({ where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId } }),
    getResearchContext(input.userId, input.leadId)
  ]);
  if (!resume) throw new Error("Upload a resume before writing an outreach email.");
  if (!lead) throw new Error("Company not found.");
  if (!contact) throw new Error("Contact not found for this company.");

  const profile = resume.profile as unknown as ResumeProfile;
  const evidence = Array.isArray(lead.evidence)
    ? (lead.evidence as Array<{ title?: string; content?: string }>).slice(0, 3)
    : [];

  const model = getResearchChatModel(input.modelId).withStructuredOutput(emailDraftSchema);
  const draft = await model.invoke([
    "You write short, specific cold emails for a job seeker who wants a conversation, not a generic job application.",
    "Write in the user's voice, in plain text, with no markdown and no placeholders.",
    "The email must connect one or two concrete things from the resume to what this company builds or the person's role.",
    "Never invent experience, metrics, mutual connections, or company facts. Use only the supplied information.",
    "Keep the email between 80 and 140 words. Subject must be under 10 words and specific to the company or person.",
    "Include one clear, low-pressure ask: a short conversation or the right person to speak with.",
    "The follow-up should be 2-3 sentences, polite, add one small new detail or restate the fit, and not guilt the reader.",
    "Sign off with the user's full name.",
    `User's research intent: ${research.prompt || "Reach out about a relevant role or conversation."}`,
    `Resume profile: ${JSON.stringify({
      fullName: profile.fullName,
      headline: profile.headline,
      summary: profile.summary,
      skills: profile.skills.slice(0, 12),
      roles: profile.roles,
      achievements: profile.achievements.slice(0, 5),
      projects: profile.projects.slice(0, 5),
      yearsExperience: profile.yearsExperience,
      location: profile.location
    })}`,
    `Company: ${JSON.stringify({
      name: lead.name,
      website: lead.website,
      description: lead.description,
      industry: lead.industry,
      location: lead.location,
      fitReason: lead.fitReason,
      evidence
    })}`,
    `Person to email: ${JSON.stringify({
      name: contact.fullName,
      position: contact.position
    })}`,
    "Return JSON with subject, body, followUpSubject, followUpBody."
  ].join("\n\n"));

  return {
    subject: draft.subject,
    body: draft.body,
    followUpSubject: draft.followUpSubject ?? "",
    followUpBody: draft.followUpBody ?? ""
  };
}

export async function getFreshGmailCredentials(account: {
  id: string;
  accessToken: string;
  refreshToken: string | null;
  tokenExpiry: Date | null;
}): Promise<GmailCredentials> {
  if (account.tokenExpiry && account.tokenExpiry.getTime() < Date.now() + 60_000) {
    if (!account.refreshToken) {
      throw new Error("Gmail access expired. Reconnect Gmail in Settings.");
    }
    const tokens = await refreshGmailToken(account.refreshToken);
    await prisma.emailAccount.update({
      where: { id: account.id },
      data: {
        accessToken: tokens.accessToken,
        tokenExpiry: new Date(tokens.expiryDate)
      }
    });
    return {
      accessToken: tokens.accessToken,
      refreshToken: account.refreshToken,
      expiryDate: tokens.expiryDate
    };
  }

  return {
    accessToken: account.accessToken,
    refreshToken: account.refreshToken ?? "",
    expiryDate: account.tokenExpiry?.getTime()
  };
}

export async function sendOutreachEmail(input: {
  userId: string;
  leadId: string;
  contactId: string;
  subject: string;
  body: string;
  followUpSubject?: string;
  followUpBody?: string;
  followUpDays?: number;
}) {
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId },
    include: {
      user: { include: { emailAccount: true } }
    }
  });
  if (!contact) throw new Error("Contact not found for this company.");
  if (!contact.email) {
    throw new Error("This contact has no email yet. Find or add an email before sending.");
  }

  const account = contact.user.emailAccount;
  if (!account || !account.isActive) {
    throw new Error("Connect Gmail in Settings before sending outreach.");
  }

  const credentials = await getFreshGmailCredentials(account);
  const result = await sendGmailMessage(credentials, {
    to: contact.email,
    subject: input.subject,
    body: input.body,
    replyTo: account.email
  });

  const sentAt = new Date();
  const message = await prisma.outreachMessage.create({
    data: {
      contactId: contact.id,
      subject: input.subject,
      body: input.body,
      status: "SENT",
      messageId: result.messageId,
      threadId: result.threadId,
      sentAt,
      metadata: { direct: true } as unknown as Prisma.InputJsonValue
    }
  });

  let followUp = null;
  if (input.followUpBody?.trim()) {
    const days = Math.min(30, Math.max(1, input.followUpDays ?? 4));
    const scheduledFor = new Date(sentAt.getTime() + days * 24 * 60 * 60 * 1000);
    followUp = await prisma.followUp.create({
      data: {
        messageId: message.id,
        scheduledFor,
        status: "PENDING",
        subject: input.followUpSubject?.trim() || `Re: ${input.subject}`,
        body: input.followUpBody.trim()
      }
    });
  }

  await prisma.companyLead.updateMany({
    where: { id: input.leadId, userId: input.userId },
    data: { status: "CONTACTED" }
  });

  return { message, followUp };
}

export async function getCompanyOutreachDetail(userId: string, leadId: string) {
  const lead = await prisma.companyLead.findFirst({
    where: { id: leadId, userId },
    include: {
      contacts: {
        orderBy: [
          { confidence: { sort: "desc", nulls: "last" } },
          { createdAt: "desc" }
        ]
      }
    }
  });
  if (!lead) return null;

  const [research, messages, emailAccount, apiKey] = await Promise.all([
    getResearchContext(userId, leadId),
    prisma.outreachMessage.findMany({
      where: { contact: { userId, companyLeadId: leadId } },
      orderBy: { createdAt: "desc" },
      include: {
        contact: { select: { id: true, fullName: true, email: true } },
        followUps: { orderBy: { scheduledFor: "asc" } }
      }
    }),
    prisma.emailAccount.findUnique({
      where: { userId },
      select: { email: true, isActive: true, tokenExpiry: true }
    }),
    getContactOutKey(userId)
  ]);

  return {
    lead,
    prompt: research.prompt,
    modelId: research.modelId,
    contacts: lead.contacts,
    messages,
    emailAccount: emailAccount?.isActive ? { email: emailAccount.email, needsRefresh: Boolean(emailAccount.tokenExpiry && emailAccount.tokenExpiry.getTime() < Date.now()) } : null,
    contactOutConfigured: Boolean(apiKey)
  };
}
