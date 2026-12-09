import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import {
  getConfiguredModels,
  getResearchChatModel,
  getWritingChatModel,
  isModelConfigured
} from "./resume.service.js";
import {
  searchTavily,
  TavilySearchError,
  type SearchEvidence
} from "./company-research.agent.js";
import type { ResumeLinks, ResumeProfile } from "./research.schemas.js";
import { findContact, ContactOutError } from "./contactout.service.js";
import { selectBestApiKey } from "./contact-management.service.js";
import {
  refreshGmailToken,
  sendGmailMessage,
  type GmailCredentials
} from "./gmail.service.js";
import { readResumeAttachment } from "./resume-storage.service.js";
import { buildCoverLetterPdf } from "./cover-letter.service.js";
import { renderProfessionalEmail, resumeSignatureLinks } from "./email-template.service.js";
import { hasPremiumAccess } from "./subscription.service.js";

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
  body: z.string().trim().min(1).max(8000),
  coverLetter: z.string().trim().max(12_000).default(""),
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

function strValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

type ContactSocialsSource = {
  websiteUrl?: string | null;
  githubUrl?: string | null;
  linkedinUrl?: string | null;
  twitterUrl?: string | null;
  facebookUrl?: string | null;
  location?: string | null;
  photoUrl?: string | null;
  company?: string | null;
};

function contactSocialsSourceOf(contact: { sourceData?: unknown }): ContactSocialsSource | null {
  if (typeof contact.sourceData !== "object" || contact.sourceData === null || Array.isArray(contact.sourceData)) {
    return null;
  }
  const source = contact.sourceData as Record<string, unknown>;
  const socials = source.contactOut;
  if (typeof socials !== "object" || socials === null) {
    return null;
  }
  const record = socials as Record<string, unknown>;
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = strValue(record[key]);
      if (value) return value;
    }
    return null;
  };
  return {
    websiteUrl: pick("websiteUrl", "website_url", "website", "blog") as string | null,
    githubUrl: pick("githubUrl", "github_url", "github") as string | null,
    linkedinUrl: pick("linkedinUrl", "linkedin_url", "linkedin") as string | null,
    twitterUrl: pick("twitterUrl", "twitter_url", "twitter", "x") as string | null,
    facebookUrl: pick("facebookUrl", "facebook_url", "facebook") as string | null,
    location: pick("location", "locationName", "city") as string | null,
    photoUrl: pick("photoUrl", "photo_url", "photo", "image") as string | null,
    company: pick("company", "companyName") as string | null
  };
}

function splitName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: "" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}

export async function getContactOutKey(userId: string) {
  // The platform owns the email provider key. A stored key is used only as a
  // local fallback so existing workspaces keep working during setup.
  if (env.CONTACTOUT_API_KEY) return env.CONTACTOUT_API_KEY;
  const stored = await selectBestApiKey(userId, "contactout");
  return stored ?? null;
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
            warnings.push("Email lookup is temporarily unavailable. People were saved without emails.");
          } else if (error.code === "SANDBOX_KEY") {
            warnings.push("Email lookup is not enabled on this instance yet. People were saved without emails.");
          } else if (error.code === "INSUFFICIENT_CREDITS") {
            warnings.push("Email lookup is temporarily unavailable. People were saved without emails.");
          } else if (error.code === "RATE_LIMITED") {
            warnings.push("Email lookup is busy. Use “Find email” on each person to retry.");
          } else if (error.code === "NETWORK_ERROR") {
            warnings.push("Could not reach the email lookup service. People were saved without emails.");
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
    const foundEmails = result
      ? [...new Set([
          result.email,
          ...(result.details?.workEmails ?? []),
          ...(result.details?.personalEmails ?? []),
          ...(result.details?.emails ?? [])
        ].filter((value): value is string => Boolean(value)))]
      : [];
    const existingSourceData =
      existing?.sourceData && typeof existing.sourceData === "object" && !Array.isArray(existing.sourceData)
        ? existing.sourceData as Record<string, unknown>
        : {};
    const data = {
      companyLeadId: input.leadId,
      firstName: result?.firstName || firstName,
      lastName: result?.lastName || lastName,
      fullName,
      email,
      emails: [...new Set([...(existing?.emails ?? []), ...(email ? [email] : []), ...foundEmails])],
      emailVerified: result?.verified ?? existing?.emailVerified ?? false,
      emailSource: result ? "contactout" : existing?.emailSource ?? "public-profile",
      position: result?.position || person.position || existing?.position || null,
      linkedinUrl: result?.linkedinUrl || person.linkedinUrl || existing?.linkedinUrl,
      phoneNumber: result?.phoneNumber ?? existing?.phoneNumber ?? null,
      confidence: result?.confidence ?? existing?.confidence ?? null,
      sourceProvider: result ? "contactout" : existing?.sourceProvider ?? "web-search",
      sourceData: {
        ...existingSourceData,
        evidenceUrl: person.evidenceUrl ?? existingSourceData.evidenceUrl ?? null,
        reason: person.reason || existingSourceData.reason || null,
        // Never replace a previously enriched profile with null.
        ...(result ? { contactOut: result } : {})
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
    throw new Error("Email lookup is temporarily unavailable. Full Access members can retry in a moment.");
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
          throw new Error("Email lookup is temporarily unavailable. Please try again later.");
        case "SANDBOX_KEY":
          throw new Error("Email lookup is not enabled on this instance yet. You can still add the email manually.");
        case "INSUFFICIENT_CREDITS":
          throw new Error("Email lookup is temporarily unavailable. Please try again later.");
        case "RATE_LIMITED":
          throw new Error("Email lookup is busy right now. Wait a minute and try again.");
        case "NETWORK_ERROR":
          throw new Error("Could not reach the email lookup service. Check your connection and try again.");
        case "NOT_FOUND":
          throw new Error("We could not match this person. Paste the email manually or check their LinkedIn URL.");
        default:
          throw new Error(error.message);
      }
    }
    throw error;
  }

  if (!result.email) {
    throw new Error("We matched this person but returned no email. Try the manual entry below.");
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

  const foundEmails = [...new Set([
    result.email,
    ...(result.details?.workEmails ?? []),
    ...(result.details?.personalEmails ?? []),
    ...(result.details?.emails ?? [])
  ].filter((value): value is string => Boolean(value)))];

  return prisma.contact.update({
    where: { id: contact.id },
    data: {
      email: result.email,
      emails: [...new Set([...(contact.emails ?? []), ...foundEmails])],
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
  emails: string[];
  primary?: string;
}) {
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId },
    select: { id: true, email: true, emails: true }
  });
  if (!contact) throw new Error("Contact not found for this company.");

  const incoming = [...new Set(input.emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  const merged = [...new Set([
    ...(contact.emails ?? []),
    ...(contact.email ? [contact.email] : []),
    ...incoming
  ])];
  if (merged.length === 0) throw new Error("Enter at least one email address.");

  const primary = (input.primary ?? contact.email ?? incoming[0] ?? merged[0]!).toLowerCase();
  if (!merged.includes(primary)) throw new Error("That email is not saved on this contact yet.");

  const duplicate = await prisma.contact.findFirst({
    where: {
      userId: input.userId,
      email: { in: [...new Set([...incoming, primary])] },
      id: { not: contact.id }
    },
    select: { email: true }
  });
  if (duplicate) {
    throw new Error(`That email is already saved on another contact${duplicate.email ? ` (${duplicate.email})` : ""}.`);
  }

  const primaryChanged = primary !== contact.email;
  return prisma.contact.update({
    where: { id: contact.id },
    data: {
      email: primary,
      emails: merged,
      ...(primaryChanged ? { emailVerified: false, emailSource: "manual" } : {})
    }
  });
}

const emptyLinks: ResumeLinks = { portfolio: "", github: "", linkedin: "", website: "" };
const ignoredLinkHosts = /(?:^|\.)(?:gmail|outlook|hotmail|yahoo|icloud|protonmail|example)\.com$/i;

function normalizeLink(value: string | null | undefined) {
  if (!value) return "";
  let trimmed = value.trim().replace(/[),.;]+$/, "");
  if (!trimmed) return "";
  if (/^mailto:/i.test(trimmed)) return "";
  if (!/^https?:\/\//i.test(trimmed)) trimmed = `https://${trimmed.replace(/^\/+/, "")}`;
  try {
    const url = new URL(trimmed);
    if (!/^https?:$/.test(url.protocol)) return "";
    return url.href.replace(/\/$/, "");
  } catch {
    return "";
  }
}

export function extractResumeLinks(profile: ResumeProfile, chunks: unknown): ResumeLinks {
  const links: ResumeLinks = { ...emptyLinks, ...(profile.links ?? {}) };
  const rawText = [
    ...(Array.isArray(chunks) ? chunks.filter((chunk): chunk is string => typeof chunk === "string") : []),
    profile.summary,
    ...profile.achievements,
    ...profile.projects
  ].join("\n");
  // Only trust explicit URLs. This avoids treating stack names such as
  // "node.js" or "next.js" in resume text as portfolio domains.
  const explicitUrlPattern = /(?:https?:\/\/|www\.)[a-z0-9][a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>()"']*)?/gi;
  const profileUrlPattern = /\b(?:www\.)?(?:linkedin\.com\/in\/[A-Za-z0-9_%.-]+|github\.com\/[A-Za-z0-9_.-]+)/gi;
  // Portfolio hosts are commonly written without a protocol in resumes.
  const portfolioHostPattern = /\b[a-z0-9][a-z0-9.-]*\.(?:vercel\.app|netlify\.app|github\.io|web\.app|pages\.dev|portfolio|design)\b(?:\/[^\s<>()"']*)?/gi;
  const matches = [
    ...(rawText.match(explicitUrlPattern) ?? []),
    ...(rawText.match(profileUrlPattern) ?? []),
    ...(rawText.match(portfolioHostPattern) ?? [])
  ];

  for (const match of matches) {
    const url = normalizeLink(match);
    if (!url) continue;
    let hostname = "";
    try {
      hostname = new URL(url).hostname;
    } catch {
      continue;
    }
    if (ignoredLinkHosts.test(hostname)) continue;
    if (/\.(?:js|mjs|cjs|ts|tsx|jsx|css|scss|html?|py|rb|go|rs|java|php|json|ya?ml|md|sh|txt)$/i.test(hostname)) continue;
    if (/linkedin\.com$/i.test(hostname)) {
      if (/\/in\//i.test(url) && !links.linkedin) links.linkedin = url;
      continue;
    }
    if (/github\.com$/i.test(hostname)) {
      if (!links.github) links.github = url;
      continue;
    }
    if (/(?:twitter|x|facebook|instagram|youtube|tiktok)\.com$/i.test(hostname)) continue;
    if (/\.(?:pdf|docx?|png|jpe?g)$/i.test(url)) continue;
    if (!links.portfolio) links.portfolio = url;
    else if (!links.website && links.portfolio !== url) links.website = url;
  }

  for (const key of Object.keys(links) as Array<keyof ResumeLinks>) {
    links[key] = normalizeLink(links[key]);
  }
  return links;
}

function firstNameOf(fullName: string) {
  return splitName(fullName).firstName || fullName;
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
  const links = extractResumeLinks(profile, resume.chunks);
  const evidence = Array.isArray(lead.evidence)
    ? (lead.evidence as Array<{ title?: string; content?: string }>).slice(0, 4)
    : [];
  const resumeExcerpt = Array.isArray(resume.chunks) && typeof resume.chunks[0] === "string"
    ? resume.chunks[0].slice(0, 6_000)
    : profile.summary;
  const sourceData = typeof contact.sourceData === "object" && contact.sourceData !== null && !Array.isArray(contact.sourceData)
    ? contact.sourceData as Record<string, unknown>
    : {};
  const contactReason = typeof sourceData.reason === "string" ? sourceData.reason : "";
  const contactSocialsSource = contactSocialsSourceOf(contact);
  const contactSocials = {
    websiteUrl: contactSocialsSource?.websiteUrl ?? null,
    githubUrl: contactSocialsSource?.githubUrl ?? null,
    linkedinUrl: contactSocialsSource?.linkedinUrl ?? null,
    twitterUrl: contactSocialsSource?.twitterUrl ?? null,
    facebookUrl: contactSocialsSource?.facebookUrl ?? null
  };
  const position = contact.position ?? "";
  const roleType = /recruit|talent|people|hr/i.test(position)
    ? "recruiter or people/talent lead"
    : /founder|ceo|cto|coo|owner|partner/i.test(position)
      ? "founder or senior executive"
      : /product/i.test(position)
        ? "product leader"
        : /engineer|developer|technical|architect/i.test(position)
          ? "engineering leader"
          : "senior decision-maker";
  const variationSeed = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  const model = getWritingChatModel(input.modelId).withStructuredOutput(emailDraftSchema);
  const draft = await model.invoke([
    "You are an expert career writer. You write genuinely personal, high-converting cold emails and formal cover letters for one specific candidate.",
    "Write in the candidate's first-person voice. Every response must be unique: derive the hook, the examples, the structure and the wording from this exact company, this exact person, this exact resume and this exact search intent. Never produce generic template copy.",
    "Ground every claim in the supplied resume/profile. Never invent employers, titles, dates, metrics, technologies, mutual connections, or company facts. If a metric is not in the resume, do not add one.",
    "Company facts must come only from the supplied company description, fitReason and evidence excerpts. Do not assert funding, headcount, customers, roadmap or recent news unless the evidence states it.",
    "Adapt to the recipient's role: recruiters care about role fit and availability; founders/CTOs care about what the candidate can build; product leaders care about product and user impact; engineering leaders care about systems and delivery.",
    "",
    "EMAIL BODY — plain text, no markdown formatting, no placeholders:",
    "- Begin with `Hi {first name},` using the recipient's first name.",
    "- Opening (2-3 sentences): name the company, show you understood what they build, and name one specific thing about their approach that genuinely caught your attention. Use the evidence, never empty flattery.",
    "- Second paragraph (2-3 sentences): who the candidate is now, current/most recent role and company, what that company does, and the breadth of their work (frontend, backend, databases, production).",
    "- Then the line `My experience includes:` followed by 5-6 bullet points starting with `- `. Each bullet is one concrete capability backed by the resume: full-stack apps, APIs and databases, AI integrations, automation/reporting, auth/caching/performance, cloud/deployment. Quantify only when the resume quantifies.",
    "- One short paragraph on what ownership at the current company taught the candidate across the product lifecycle.",
    "- One company-specific paragraph: the engineering challenge that is interesting there (APIs, structured data, validation, security, developer tooling, AI reliability). Assert only what the evidence supports.",
    "- If the company evidence names a specific open role, reference that exact role naturally; otherwise keep it generic.",
    "- One low-pressure ask: explore contributing as an early-stage full-stack/backend engineer, or a short conversation.",
    "- If the profile location is known and differs from the company location, add one sentence asking whether they would consider remote talent from that location. Omit when unknown or the same.",
    "- Then the candidate's links, one per line: `Portfolio: ...`, `GitHub: ...`, `LinkedIn: ...`. Omit missing links.",
    "- One natural sentence saying the resume and cover letter are attached.",
    "- `Thanks for your time, {first name}.`",
    "- Sign off with `Best regards,` then the candidate's full name and headline on separate lines.",
    "Aim for 280-400 words in the body. Never exceed 450 words. No emojis, no markdown headings, no bold, no tables.",
    "",
    "SUBJECT: under 9 words, specific to the company or person, no clickbait.",
    "",
    "COVER LETTER — plain text, more formal than the email, 260-380 words:",
    "- Greeting: `Dear {recipient full name},`",
    "- 3-4 paragraphs covering the role/company the candidate is pursuing, a concise professional summary, 2-3 strongest evidence-backed achievements, why this company specifically, and a closing ask that notes the attachments.",
    "- Finish with `Sincerely,` then the candidate's full name, headline, and links.",
    "- It must be a complete, ready-to-send attachment, not a copy of the email body.",
    "",
    "FOLLOW-UP — 2-4 sentences: polite, references the earlier note, adds one new concrete detail or restates fit, and asks only for a brief reply. No guilt and no 'just bumping this'.",
    "",
    `Variation id (use it only to vary phrasing; never print it): ${variationSeed}`,
    `Candidate profile: ${JSON.stringify({
      fullName: profile.fullName,
      headline: profile.headline,
      summary: profile.summary,
      skills: profile.skills.slice(0, 20),
      roles: profile.roles,
      achievements: profile.achievements,
      projects: profile.projects,
      yearsExperience: profile.yearsExperience,
      location: profile.location
    })}`,
    `Candidate links: ${JSON.stringify(links)}`,
    `Resume excerpt (source of truth for achievements and wording): ${resumeExcerpt}`,
    `Company: ${JSON.stringify({
      name: lead.name,
      website: lead.website,
      description: lead.description,
      industry: lead.industry,
      location: lead.location,
      teamSize: lead.teamSize,
      remoteFriendly: lead.remoteFriendly,
      fitReason: lead.fitReason,
      evidence
    })}`,
    `Person being emailed: ${JSON.stringify({
      fullName: contact.fullName,
      firstName: firstNameOf(contact.fullName),
      position,
      roleType,
      reason: contactReason,
      socials: {
        portfolio: contactSocials.websiteUrl ?? null,
        github: contactSocials.githubUrl ?? null,
        linkedin: contactSocials.linkedinUrl ?? null,
        twitter: contactSocials.twitterUrl ?? null,
        facebook: contactSocials.facebookUrl ?? null
      }
    })}`,
    `User's search intent: ${research.prompt || "Reach out about a relevant role or conversation."}`,
    "Return JSON with subject, body, coverLetter, followUpSubject and followUpBody."
  ].join("\n\n"));

  return {
    subject: draft.subject,
    body: draft.body,
    coverLetter: draft.coverLetter?.trim() || draft.body,
    followUpSubject: draft.followUpSubject ?? "",
    followUpBody: draft.followUpBody ?? ""
  };
}

export type PolishTone = "warm" | "professional" | "concise" | "direct";
export type PolishLength = "keep" | "shorter" | "much-shorter";

const polishToneInstructions: Record<PolishTone, string> = {
  warm: "Warm and friendly: human, appreciative, lightly conversational. Keep it professional, never chummy or overly familiar.",
  professional: "Professional and polished: measured, credible, formal enough for a first email to a senior leader. No slang, no hype.",
  concise: "Concise and direct: short sentences, no filler, every line earns its place. Respectful but efficient with the reader's time.",
  direct: "Founder-direct: plainspoken and confident, leads with relevance and a clear ask. Still polite — no pressure tactics."
};

const polishLengthInstructions: Record<PolishLength, string> = {
  keep: "Keep roughly the same length as the original (within about 10%).",
  shorter: "Make it noticeably shorter — about 25% fewer words — by cutting filler while keeping every concrete fact and link.",
  "much-shorter": "Make it much shorter — about 40% fewer words, ideally under 180 words — keeping only the strongest proof points, the company hook, the links and the ask."
};

/**
 * Polish (not regenerate) an existing draft the user may have hand-edited.
 * Preservation is the point: facts, links, sign-off and personalisation from
 * the supplied copy are kept verbatim in substance; only wording, flow and
 * the requested tone/length change. The client keeps a snapshot so the user
 * can undo if they prefer their own version.
 */
export async function polishOutreachEmail(input: {
  userId: string;
  leadId: string;
  contactId: string;
  modelId: string;
  subject: string;
  body: string;
  followUpSubject?: string;
  followUpBody?: string;
  tone: PolishTone;
  length: PolishLength;
}): Promise<{ subject: string; body: string; followUpSubject: string; followUpBody: string }> {
  const [lead, contact] = await Promise.all([
    prisma.companyLead.findFirst({ where: { id: input.leadId, userId: input.userId } }),
    prisma.contact.findFirst({ where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId } })
  ]);
  if (!lead) throw new Error("Company not found.");
  if (!contact) throw new Error("Contact not found for this company.");

  const model = getWritingChatModel(input.modelId).withStructuredOutput(emailDraftSchema);
  const draft = await model.invoke([
    "You are polishing a cold outreach email the candidate has already reviewed and possibly hand-edited. Polish it — do not rewrite it from scratch and do not replace its substance.",
    "",
    "PRESERVE EXACTLY (never drop, move to attachments, or reword into a summary):",
    "- Every fact, employer, title, metric, technology and date in the original.",
    "- Every link line (Portfolio/GitHub/LinkedIn URLs) character-for-character.",
    "- The greeting with the recipient's first name and the full sign-off (name + headline).",
    "- The company-specific hook and the closing ask.",
    "Never invent new employers, metrics, mutual connections or company facts. If the original has no metric, do not add one.",
    "",
    `TONE: ${polishToneInstructions[input.tone]}`,
    `LENGTH: ${polishLengthInstructions[input.length].replace("%", " percent")}`,
    "Also fix grammar, awkward phrasing, repetition and overly long sentences. Keep plain text only: no markdown bold/headings in the body, bullets stay as `- ` lines. Keep the first-person voice.",
    "Polish the follow-up in the same tone (keep it 2-4 sentences, polite, no guilt-trip phrasing). Improve the subject only if it is vague — keep it under 9 words and specific.",
    "Return JSON with subject, body, followUpSubject and followUpBody. Leave coverLetter empty.",
    "",
    `Recipient: ${contact.fullName} (${contact.position ?? "senior team member"}) at ${lead.name}.`,
    `Current subject: ${input.subject}`,
    `Current body:\n${input.body}`,
    `Current follow-up subject: ${input.followUpSubject ?? ""}`,
    `Current follow-up body:\n${input.followUpBody ?? ""}`
  ].join("\n\n"));

  return {
    subject: draft.subject.trim() || input.subject,
    body: draft.body.trim() || input.body,
    followUpSubject: draft.followUpSubject?.trim() || (input.followUpSubject ?? ""),
    followUpBody: draft.followUpBody?.trim() || (input.followUpBody ?? "")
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
  coverLetter?: string;
  followUpSubject?: string;
  followUpBody?: string;
  followUpDays?: number;
}) {
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId },
    include: {
      companyLead: { select: { name: true } },
      user: { include: { emailAccount: true, resume: true } }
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

  const resume = contact.user.resume;
  const resumeAttachment = resume ? await readResumeAttachment(resume) : null;
  const profile = resume?.profile as ResumeProfile | undefined;
  const coverLetterBody = (input.coverLetter?.trim() || input.body).trim();
  const coverLetterAttachment = coverLetterBody
    ? await buildCoverLetterPdf({
        body: coverLetterBody,
        fullName: profile?.fullName || contact.user.name,
        headline: profile?.headline ?? "",
        location: profile?.location ?? "",
        links: profile
          ? extractResumeLinks(profile, resume?.chunks)
          : emptyLinks,
        companyName: contact.companyLead?.name ?? "Company",
        resumeFileName: resumeAttachment?.filename ?? resume?.fileName ?? null
      })
    : null;
  const attachments = [resumeAttachment, coverLetterAttachment].filter(
    (attachment): attachment is NonNullable<typeof attachment> => attachment !== null
  );

  const credentials = await getFreshGmailCredentials(account);
  const rendered = renderProfessionalEmail({
    body: input.body,
    signature: {
      name: profile?.fullName || contact.user.name,
      role: profile?.headline || profile?.roles?.[0] || null,
      email: account.email,
      links: profile ? resumeSignatureLinks(extractResumeLinks(profile, resume?.chunks)) : []
    }
  });
  const result = await sendGmailMessage(credentials, {
    to: contact.email,
    subject: input.subject,
    body: rendered.text,
    html: rendered.html,
    replyTo: account.email,
    attachments: attachments.length > 0 ? attachments : undefined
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
      metadata: {
        direct: true,
        resumeAttached: Boolean(resumeAttachment),
        resumeFileName: resumeAttachment?.filename ?? null,
        coverLetterAttached: Boolean(coverLetterAttachment),
        coverLetterFileName: coverLetterAttachment?.filename ?? null
      } as unknown as Prisma.InputJsonValue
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

  const [research, messages, emailAccount, apiKey, contactOutCredit, resume, premium] = await Promise.all([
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
    getContactOutKey(userId),
    prisma.apiCredit.findFirst({
      where: { userId, provider: "contactout", isActive: true },
      orderBy: { createdAt: "desc" },
      select: { metadata: true }
    }),
    prisma.resume.findUnique({
      where: { userId },
      select: { fileName: true, filePath: true }
    }),
    hasPremiumAccess(userId)
  ]);

  const contactOutMetadata =
    contactOutCredit?.metadata &&
    typeof contactOutCredit.metadata === "object" &&
    !Array.isArray(contactOutCredit.metadata)
      ? (contactOutCredit.metadata as Record<string, unknown>)
      : null;

  // Never send real email or phone data to a free account. The client hides
  // these fields anyway, but this is the server-side guarantee.
  const contacts = premium
    ? lead.contacts
    : lead.contacts.map((contact) => ({
        ...contact,
        email: null,
        emailVerified: false,
        emailSource: "locked",
        phoneNumber: null,
        confidence: null,
        sourceData: null,
        emailLocked: true
      }));

  const safeMessages = premium
    ? messages
    : messages.map((message) => ({
        ...message,
        contact: { ...message.contact, email: null }
      }));

  return {
    lead,
    prompt: research.prompt,
    modelId: research.modelId,
    contacts,
    messages: safeMessages,
    emailAccount: emailAccount?.isActive ? { email: emailAccount.email, needsRefresh: Boolean(emailAccount.tokenExpiry && emailAccount.tokenExpiry.getTime() < Date.now()) } : null,
    premium,
    emailLocked: !premium,
    contactOutConfigured: Boolean(apiKey),
    contactOutSandbox: contactOutMetadata?.sandbox === true,
    resumeFileName: resume?.fileName ?? null,
    resumeHasOriginalFile: Boolean(resume?.filePath)
  };
}
