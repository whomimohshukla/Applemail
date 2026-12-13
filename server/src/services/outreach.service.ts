import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import {
  extractContactFromText,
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
import { renderPlainTextEmail, resumeSignatureLinks } from "./email-template.service.js";
import { scheduleFollowUpOnce } from "./followup.service.js";
import { hasPremiumAccess } from "./subscription.service.js";

const discoveredPeopleSchema = z.object({
  people: z.array(z.object({
    fullName: z.string().trim().min(2).max(120),
    position: z.string().trim().max(160).default(""),
    // The employer exactly as the evidence states it. Required for the
    // strict same-name-company disambiguation filter below.
    company: z.string().trim().max(120).default(""),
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
  company?: string;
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
    const host = new URL(website).hostname.replace(/^www\./, "");
    // A LinkedIn/company-directory URL is not the company's own domain.
    if (DIRECTORY_HOSTS.has(registrableDomain(host) ?? "")) return null;
    return host;
  } catch {
    return null;
  }
}

const DIRECTORY_HOSTS = new Set([
  "linkedin.com", "crunchbase.com", "wellfound.com", "facebook.com", "instagram.com",
  "x.com", "twitter.com", "glassdoor.com", "indeed.com", "zoominfo.com", "rocketreach.co", "theorg.com"
]);

const COMPANY_LEGAL_SUFFIXES = new Set([
  "ltd", "limited", "inc", "llc", "corp", "corporation", "gmbh", "pty", "bv", "nv",
  "sa", "sas", "srl", "oy", "ab", "plc", "llp", "lp", "co", "company"
]);

function normalizeCompanyTokens(name: string): string[] {
  const tokens = name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .filter((token) => token !== "the");
  while (tokens.length > 1 && COMPANY_LEGAL_SUFFIXES.has(tokens[tokens.length - 1]!)) {
    tokens.pop();
  }
  return tokens;
}

function registrableDomain(hostOrUrl: string | null | undefined): string | null {
  if (!hostOrUrl?.trim()) return null;
  try {
    const url = /^https?:\/\//i.test(hostOrUrl) ? new URL(hostOrUrl) : new URL(`https://${hostOrUrl}`);
    const host = url.hostname.replace(/^www\./, "").replace(/\.$/, "").toLowerCase();
    const parts = host.split(".").filter(Boolean);
    if (parts.length === 0) return null;
    if (parts.length < 2) return host;
    const secondLevelGeneric = ["co", "com", "org", "net", "ac", "gov", "edu"];
    if (parts.length >= 3 && secondLevelGeneric.includes(parts[parts.length - 2]!) && parts[parts.length - 1]!.length === 2) {
      return parts.slice(-3).join(".");
    }
    return parts.slice(-2).join(".");
  } catch {
    return null;
  }
}

/** true = same company, false = a different company, null = candidate gave no company signal. */
function companyNameMatch(targetName: string, candidateName: string | null | undefined): boolean | null {
  if (!candidateName?.trim()) return null;
  const target = normalizeCompanyTokens(targetName);
  const candidate = normalizeCompanyTokens(candidateName);
  if (target.length === 0 || candidate.length === 0) return false;
  const tJoined = target.join(" ");
  const cJoined = candidate.join(" ");
  if (tJoined === cJoined) return true;
  // Containment counts only for close multi-token variants (e.g.
  // "Luxury Presence" vs "Luxury Presence Group"). A single-token name
  // contained in a longer different name ("Taurgo" vs "Taurgo Media") is
  // a different company unless the domain matches (checked by caller).
  const minTokens = Math.min(target.length, candidate.length);
  if (
    tJoined.length >= 4 && cJoined.length >= 4 &&
    (tJoined.includes(cJoined) || cJoined.includes(tJoined)) &&
    minTokens >= 2
  ) {
    return true;
  }
  const targetSet = new Set(target);
  const candidateSet = new Set(candidate);
  const intersection = [...candidateSet].filter((token) => targetSet.has(token)).length;
  const union = new Set([...target, ...candidate]).size;
  return union > 0 && intersection / union >= 0.6;
}

/**
 * Strict entity check: does this candidate belong to THIS company (the
 * lead), not a different company that happens to share its name? Accepts
 * on a matching registrable domain or a matching normalized company
 * name; rejects when the candidate names a different company.
 */
export function personBelongsToCompany(
  target: { name: string; website: string | null },
  candidate: { companyName?: string | null; companyDomainOrUrl?: string | null; evidenceUrl?: string | null }
): boolean {
  const targetDomain = registrableDomain(target.website);
  const candidateDomain = registrableDomain(candidate.companyDomainOrUrl ?? candidate.evidenceUrl);
  const targetIsDirectory = targetDomain ? DIRECTORY_HOSTS.has(targetDomain) : false;
  const candidateIsDirectory = candidateDomain ? DIRECTORY_HOSTS.has(candidateDomain) : false;
  if (!targetIsDirectory && !candidateIsDirectory && targetDomain && candidateDomain && targetDomain === candidateDomain) return true;
  const nameMatch = companyNameMatch(target.name, candidate.companyName);
  if (nameMatch !== null) return nameMatch;
  return false;
}

/**
 * For ContactOut results: a result with no company signal at all is
 * trusted only when the lookup was anchored to the person's own LinkedIn
 * URL (identity already established from target-company evidence).
 */
export function contactOutResultBelongsToCompany(
  target: { name: string; website: string | null },
  candidate: { companyName?: string | null; companyDomainOrUrl?: string | null },
  anchoredByLinkedinUrl: boolean
): boolean {
  const hasCompanySignal = Boolean(candidate.companyName?.trim() || candidate.companyDomainOrUrl?.trim());
  if (!hasCompanySignal) return anchoredByLinkedinUrl;
  return personBelongsToCompany(target, candidate);
}

function samePersonName(a: string, b: string): boolean {
  const normalize = (value: string) =>
    value.toLowerCase().replace(/[^a-z\s-]/g, " ").split(/\s+/).filter(Boolean).filter((t) => t.length > 1 || t === "");
  const ta = normalize(a);
  const tb = normalize(b);
  if (ta.length === 0 || tb.length === 0) return true;
  const lastA = ta[ta.length - 1];
  const lastB = tb[tb.length - 1];
  if (lastA !== lastB) return false;
  const firstA = ta[0];
  const firstB = tb[0];
  return firstA === firstB || firstA?.[0] === firstB?.[0];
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
  const domain = companyDomain(input.website);
  const queries = [
    // Domain-anchored queries first: evidence from THIS company's own
    // website cannot be a same-name different company.
    ...(domain ? [`site:${domain} team leadership founder`, `"${input.companyName}" ${domain} team`] : []),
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
    "STRICT COMPANY IDENTITY (critical): Many different companies share the same or similar names (different domains, countries, or industries — for example several unrelated companies can all be called by the same brand name). The target company is defined by its name AND its website domain AND its industry/location context below. Include a person ONLY if the evidence clearly shows they work at THIS company: the evidence is on the company's own domain, or it names this company (matching domain/industry/location) as their employer. If the evidence could belong to a different company with a similar name, or the employer is ambiguous, EXCLUDE the person — a missing person is better than a wrong-company person.",
    "For every person, set `company` to their employer exactly as the evidence states it (or leave empty only when the evidence is on the target company's own domain).",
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
    // Strict entity filter: the person's employer (or the evidence
    // domain) must match THIS company — same-name different companies
    // are dropped even if the model returned them.
    if (!personBelongsToCompany(
      { name: input.companyName, website: input.website },
      { companyName: person.company, evidenceUrl: verifiedEvidence.url }
    )) {
      continue;
    }
    const linkedinUrl = linkedinProfileUrl(person.linkedinUrl);
    const key = `${person.fullName.toLowerCase()}|${linkedinUrl ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({
      fullName: person.fullName.trim(),
      position: (person.position ?? "").trim(),
      company: (person.company ?? "").trim(),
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

    // Strict entity verification of the ContactOut result: a namesake at
    // a different company (same person name, different employer) must
    // never contribute its email/phone/position to this company.
    if (result) {
      const candidateCompany = result.details?.company?.name ?? result.company;
      const candidateDomain = result.details?.company?.domain ?? result.details?.company?.url ?? null;
      const belongs = contactOutResultBelongsToCompany(
        { name: input.companyName, website: input.website },
        { companyName: candidateCompany, companyDomainOrUrl: candidateDomain },
        Boolean(person.linkedinUrl)
      );
      const nameMatchesPerson = !result.fullName || samePersonName(result.fullName, person.fullName);
      if (!belongs || !nameMatchesPerson) {
        warnings.push("A matched profile belonged to a different company, so its email was not saved here.");
        result = null;
      }
    }

    let resultEmail = result?.email ?? null;
    let discardedEmail: string | null = null;
    // Never move/copy an email that belongs to a contact at ANOTHER
    // company of this user — that was the cross-company contamination.
    if (resultEmail) {
      const emailOwner = await prisma.contact.findFirst({
        where: { userId: input.userId, email: resultEmail, companyLeadId: { not: input.leadId } },
        select: { id: true }
      });
      if (emailOwner) {
        discardedEmail = resultEmail;
        resultEmail = null;
        warnings.push("That email already belongs to a contact at another company, so it was not copied here.");
      }
    }
    if (resultEmail) emailsFound += 1;

    const fullName = result?.fullName || person.fullName;
    const { firstName, lastName } = splitName(fullName);
    // Existing-contact matching is scoped to THIS company lead only.
    let existing = await prisma.contact.findFirst({
      where: {
        userId: input.userId,
        companyLeadId: input.leadId,
        OR: [
          ...(person.linkedinUrl ? [{ linkedinUrl: person.linkedinUrl }] : []),
          ...(result?.linkedinUrl && result.linkedinUrl !== person.linkedinUrl ? [{ linkedinUrl: result.linkedinUrl }] : []),
          ...(resultEmail ? [{ email: resultEmail }] : []),
          { fullName }
        ]
      }
    });

    const email = resultEmail ?? existing?.email ?? null;
    const foundEmails = result
      ? [...new Set([
          result.email,
          ...(result.details?.workEmails ?? []),
          ...(result.details?.personalEmails ?? []),
          ...(result.details?.emails ?? [])
        ].filter((value): value is string => Boolean(value) && value !== discardedEmail))]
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

  // Strict entity verification: the matched profile must belong to THIS
  // company, not a same-name different company or a namesake person.
  const candidateCompany = result.details?.company?.name ?? result.company;
  const candidateDomain = result.details?.company?.domain ?? result.details?.company?.url ?? null;
  const belongsToThisCompany = contactOutResultBelongsToCompany(
    { name: contact.companyLead.name, website: contact.companyLead.website },
    { companyName: candidateCompany, companyDomainOrUrl: candidateDomain },
    Boolean(contact.linkedinUrl)
  );
  const nameMatchesContact = !result.fullName || samePersonName(result.fullName, contact.fullName);
  if (!belongsToThisCompany || !nameMatchesContact) {
    throw new Error(
      `We found a profile but it appears to belong to a different company${candidateCompany ? ` (“${candidateCompany}”)` : ""}, so we didn't save that email. Check that the LinkedIn URL is this person's profile at ${contact.companyLead.name}, search manually on ContactOut/Apollo, or paste the correct email below.`
    );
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

  // When a user pastes a list, the first address is the one they expect to
  // send to. An explicit choice always wins; otherwise prefer the new list.
  const primary = (input.primary ?? incoming[0] ?? contact.email ?? merged[0]!).toLowerCase();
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

/**
 * Save a phone number the user found manually (e.g. via the ContactOut /
 * Apollo web search fallback) onto the contact, mirroring saveContactEmail.
 */
export async function saveContactPhone(input: {
  userId: string;
  leadId: string;
  contactId: string;
  phone: string;
}) {
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId },
    select: { id: true }
  });
  if (!contact) throw new Error("Contact not found for this company.");

  const phone = input.phone.trim();
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15 || !/^\+?[0-9\s().-]+$/.test(phone)) {
    throw new Error("Enter a valid phone number, including the country code if you have it.");
  }

  return prisma.contact.update({
    where: { id: contact.id },
    data: { phoneNumber: phone }
  });
}

const emptyLinks: ResumeLinks = { portfolio: "", github: "", linkedin: "", website: "" };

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
  // Deterministic extraction (visible URLs, markdown links, and the
  // contact block appended at upload time) fills anything the stored
  // profile is missing — manually edited profile values always win.
  const extracted = extractContactFromText(rawText);
  for (const key of Object.keys(links) as Array<keyof ResumeLinks>) {
    links[key] = normalizeLink(links[key]) || extracted.links[key];
  }
  return links;
}

export type ResumeContactDetails = {
  email: string;
  phone: string;
  currentRole: string;
  links: ResumeLinks;
};

/**
 * The candidate's full signature contact block, resolved deterministically:
 * stored profile fields first (the candidate can edit them), then values
 * extracted from the resume text itself (header email/phone, links).
 */
export function extractResumeContact(profile: ResumeProfile, chunks: unknown): ResumeContactDetails {
  const rawText = [
    ...(Array.isArray(chunks) ? chunks.filter((chunk): chunk is string => typeof chunk === "string") : []),
    profile.summary,
    ...profile.achievements,
    ...profile.projects
  ].join("\n");
  const extracted = extractContactFromText(rawText);
  return {
    email: profile.email?.trim() || extracted.email,
    phone: profile.phone?.trim() || extracted.phone,
    currentRole: profile.currentRole?.trim() || extracted.currentRole || profile.roles?.[0] || profile.headline || "",
    links: extractResumeLinks(profile, chunks)
  };
}

function firstNameOf(fullName: string) {
  return splitName(fullName).firstName || fullName;
}

function countWords(value: string) {
  return value.trim() ? value.trim().split(/\s+/).length : 0;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type EmployerCity = { city: string; country: string | null };

/**
 * Cities that describe an EMPLOYER's location in the resume, e.g.
 * "Taurgo Limited Remote – Cardiff, UK". The candidate works remotely for
 * that employer — the city is never where the candidate lives. Resume
 * profile extraction often copies such a city into profile.location,
 * which then leaks into emails as "based in Cardiff". These helpers let
 * prompts state the rule explicitly and scrub any slip deterministically.
 */
export function employerLocationCities(resumeExcerpt: string, profileLocation?: string | null): EmployerCity[] {
  const found: EmployerCity[] = [];
  const seen = new Set<string>();
  const push = (cityRaw: string, countryRaw?: string) => {
    const city = cityRaw.trim();
    const country = countryRaw?.trim() || null;
    const key = city.toLowerCase();
    if (!city || seen.has(key)) return;
    seen.add(key);
    found.push({ city, country });
  };
  for (const match of resumeExcerpt.matchAll(/Remote\s*[–—-]\s*([A-Z][A-Za-z ]*?),\s*([A-Z][A-Za-z ]*)/g)) {
    push(match[1]!, match[2]!);
  }
  for (const match of resumeExcerpt.matchAll(/Remote\s*[–—-]\s*([A-Z][A-Za-z ]*)/g)) {
    push(match[1]!);
  }
  if (found.length === 0 && profileLocation && /remote/i.test(resumeExcerpt)) {
    push(profileLocation.split(",")[0]!);
  }
  return found;
}

export function fixCandidateEmployerCity(text: string, cities: EmployerCity[]): string {
  let out = text;
  for (const { city, country } of cities) {
    const c = escapeRegExp(city);
    const countryBased = country ? `${country}-based` : "remote";
    out = out
      // "I'm based in Cardiff (and work remotely)" -> "I work remotely"
      .replace(new RegExp(`\\bI(?:'m| am)(?:\\s+currently)?\\s+(?:based|living|located|residing)\\s+in\\s+${c}(?:\\s*,?\\s*(?:and|while|but)\\s+(?:I\\s+)?work\\w*\\s+remotely)?`, "gi"), "I work remotely")
      // "remote talent/engineer from Cardiff" -> "remote talent/engineer"
      .replace(new RegExp(`\\b(remote\\s+(?:talent|engineer|engineers|collaboration|developer|developers))\\s+from\\s+${c}\\b`, "gi"), "$1")
      // "...contribute remotely from Cardiff" -> "...contribute remotely"
      .replace(new RegExp(`\\bremotely\\s+from\\s+${c}\\b`, "gi"), "remotely")
      // "a PropTech startup in Cardiff" (the employer) -> drop the city
      .replace(new RegExp(`\\b(startup|company|employer|organisation|organization)\\s+(?:based\\s+)?in\\s+${c}\\b`, "gi"), "$1")
      // "Cardiff-based startup" -> "UK-based startup"
      .replace(new RegExp(`\\b${c}-based\\b`, "gi"), countryBased)
      // fragment "..., based in Cardiff and working remotely" -> "..., working remotely"
      .replace(new RegExp(`\\b(?:based|living|located|residing)\\s+in\\s+${c}(?=\\s+(?:and|while|but)\\b)`, "gi"), "working remotely")
      // last resort for remaining candidate-location claims
      .replace(new RegExp(`\\b(?:based|living|located|residing)\\s+in\\s+${c}\\b`, "gi"), "working remotely");
  }
  return out;
}

/**
 * Deterministic link-line guarantee for email bodies: removes empty
 * `Portfolio:`-style label lines and duplicate link lines, rewrites a
 * label line whose URL went missing, and inserts any expected link that
 * is absent entirely (just before the sign-off closing). Models must
 * never be trusted alone with URLs.
 */
function ensureLinkLines(body: string, links: Array<{ label: string; url: string }>): string {
  const seenUrls = new Set<string>();
  const lines = body.split("\n").filter((line) => {
    if (/^\s*(portfolio|github|linkedin|website|blog|twitter|x)\s*:\s*$/i.test(line)) return false;
    const labeled = /^\s*(portfolio|github|linkedin|website|blog|twitter|x)\s*:\s*(https?:\/\/\S+)/i.exec(line);
    if (labeled) {
      if (seenUrls.has(labeled[2])) return false;
      seenUrls.add(labeled[2]);
    }
    return true;
  });
  let text = lines.join("\n");
  const missing: string[] = [];
  for (const link of links) {
    if (text.includes(link.url)) continue;
    const labelPattern = new RegExp(`^\\s*${escapeRegExp(link.label)}\\s*:.*$`, "mi");
    if (labelPattern.test(text)) {
      text = text.replace(labelPattern, `${link.label}: ${link.url}`);
    } else {
      missing.push(`${link.label}: ${link.url}`);
    }
  }
  if (missing.length > 0) {
    const arr = text.split("\n");
    const closingIndex = arr.findIndex((line) =>
      /^\s*(best regards|kind regards|warm regards|regards|sincerely|best|cheers)\s*[,!]?\s*$/i.test(line.trim())
    );
    arr.splice(closingIndex >= 0 ? closingIndex : arr.length, 0, ...missing);
    text = arr.join("\n");
  }
  return text;
}

const CONTACT_LINE_PATTERN = /^\s*(email|phone|github|linkedin|portfolio|website)\s*:/i;
// Matches a closing phrase whether it stands alone ("Best regards,") or is
// glued to the name/role on the same line ("Best regards, Mimoh Shukla
// Founding Full Stack Engineer") — the inline form used to survive the
// rebuild and duplicate the sign-off.
const SIGNATURE_CLOSING_PATTERN = /^\s*((?:best|kind|warm)\s+regards|regards|sincerely|cheers)\b\s*[,!]?\s*(.*)$/i;

function signatureContactLines(contact: {
  email: string;
  phone: string;
  links: Array<{ label: string; url: string }>;
}): string[] {
  const lines: string[] = [];
  if (contact.email) lines.push(`Email: ${contact.email}`);
  if (contact.phone) lines.push(`Phone: ${contact.phone}`);
  for (const link of contact.links) lines.push(`${link.label}: ${link.url}`);
  return lines;
}

/**
 * Rebuilds the sign-off block deterministically:
 *   Best regards,
 *   <Full name>
 *   <Current role>
 *   Email: …
 *   Phone: …
 *   GitHub: … / LinkedIn: … / Portfolio: …
 * Any contact/link lines elsewhere in the body are removed first so each
 * value appears exactly once, in the signature — nowhere else.
 */
function normalizeSignatureBlock(
  body: string,
  name: string,
  currentRole: string,
  contact: { email: string; phone: string; links: Array<{ label: string; url: string }> }
): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let closingIndex = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (SIGNATURE_CLOSING_PATTERN.test((lines[i] ?? "").trim())) { closingIndex = i; break; }
  }
  const contactLines = signatureContactLines(contact);
  if (closingIndex === -1) {
    const content = lines.filter((line) => !CONTACT_LINE_PATTERN.test(line.trim())).join("\n").trim();
    const sig = ["Best regards,", name, currentRole, ...contactLines].filter(Boolean);
    return content ? `${content}\n\n${sig.join("\n")}` : sig.join("\n");
  }
  const content = lines.slice(0, closingIndex).filter((line) => !CONTACT_LINE_PATTERN.test(line.trim())).join("\n").trimEnd();
  // Preserve any non-contact extra lines from the old signature (after name/role).
  const oldSig = lines.slice(closingIndex + 1).map((l) => l.trim()).filter(Boolean);
  const extras: string[] = [];
  let seenName = false;
  let seenRole = false;
  for (const line of oldSig) {
    if (CONTACT_LINE_PATTERN.test(line)) continue;
    if (!seenName) { seenName = true; continue; }
    if (!seenRole) { seenRole = true; continue; }
    extras.push(line);
  }
  const sig = [normalizedClosingLine(lines[closingIndex]!.trim()), name, currentRole, ...contactLines, ...extras].filter(Boolean);
  return content ? `${content}\n\n${sig.join("\n")}` : sig.join("\n");
}

/** "Best regards, Mimoh Shukla" → "Best regards," (name/role are rebuilt). */
function normalizedClosingLine(line: string) {
  const match = SIGNATURE_CLOSING_PATTERN.exec(line);
  if (!match) return "Best regards,";
  const phrase = match[1]!.replace(/\s+/g, " ").toLowerCase().replace(/^./, (character) => character.toUpperCase());
  return `${phrase},`;
}

/**
 * Polish safety net: if polishing dropped the original Email/Phone
 * signature lines, restore them (in place, after name/role) from the
 * original body. Link lines are handled by ensureLinkLines separately.
 */
function restoreMissingSignatureLines(body: string, originalBody: string): string {
  const wanted = new Map<string, string>();
  for (const raw of originalBody.split("\n")) {
    const line = raw.trim();
    const match = /^(email|phone)\s*:\s*(.+)$/i.exec(line);
    if (match && !wanted.has(match[1]!.toLowerCase())) {
      const label = match[1]!.toLowerCase() === "email" ? "Email" : "Phone";
      wanted.set(match[1]!.toLowerCase(), `${label}: ${match[2]!.trim()}`);
    }
  }
  if (wanted.size === 0) return body;
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let closingIndex = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (SIGNATURE_CLOSING_PATTERN.test((lines[i] ?? "").trim())) { closingIndex = i; break; }
  }
  if (closingIndex === -1) return body;
  const segmentLabels = new Set<string>();
  for (const line of lines.slice(closingIndex + 1)) {
    const m = CONTACT_LINE_PATTERN.exec(line.trim());
    if (m) segmentLabels.add(m[1]!.toLowerCase());
  }
  const missing = ["email", "phone"].filter((label) => wanted.has(label) && !segmentLabels.has(label)).map((label) => wanted.get(label)!);
  if (missing.length === 0) return body;
  let insertAt = closingIndex + 1;
  let nonBlankSeen = 0;
  while (insertAt < lines.length) {
    if ((lines[insertAt] ?? "").trim() === "") { insertAt += 1; continue; }
    if (CONTACT_LINE_PATTERN.test((lines[insertAt] ?? "").trim())) break;
    nonBlankSeen += 1;
    insertAt += 1;
    if (nonBlankSeen >= 2) break;
  }
  lines.splice(insertAt, 0, ...missing);
  return lines.join("\n");
}

const linkLabelCanonical: Record<string, string> = {
  portfolio: "Portfolio",
  github: "GitHub",
  linkedin: "LinkedIn",
  website: "Website",
  blog: "Blog",
  twitter: "Twitter",
  x: "X",
};

function linksFromBody(body: string): Array<{ label: string; url: string }> {
  const out: Array<{ label: string; url: string }> = [];
  for (const line of body.split("\n")) {
    const match = /^\s*(portfolio|github|linkedin|website|blog|twitter|x)\s*:\s*(https?:\/\/\S+)/i.exec(line.trim());
    if (!match) continue;
    const label = linkLabelCanonical[match[1]!.toLowerCase()] ?? match[1]!;
    if (!out.some((link) => link.url === match[2])) out.push({ label, url: match[2]! });
  }
  return out;
}

/**
 * Guarantees the resume sentence (and, for fresh drafts, the thanks line)
 * that the format requires, without ever inventing one in polish mode:
 * draft mode inserts the standard sentence when absent; polish mode only
 * restores the exact attached-resume sentence from the user's original
 * when polishing dropped it.
 */
function ensureResumeAndThanks(
  body: string,
  options: { firstName: string; mode: "draft" | "polish"; originalBody?: string }
): string {
  const hasAttached = /attach/i.test(body);
  const hasThanks = /thanks for your time/i.test(body);
  if (hasAttached && (options.mode === "polish" || hasThanks)) return body;

  let attachedSentence: string | null = null;
  if (!hasAttached) {
    if (options.mode === "draft") {
      attachedSentence = "I've attached my resume for context.";
    } else if (options.originalBody) {
      const sourceLine = options.originalBody
        .split("\n")
        .map((line) => line.trim())
        .find((line) => /attach/i.test(line) && /resume|cv/i.test(line));
      attachedSentence = sourceLine ?? null;
    }
  }
  const thanksSentence = !hasThanks
    ? options.mode === "draft"
      ? `Thanks for your time, ${options.firstName}.`
      : options.originalBody
        ? (options.originalBody
            .split("\n")
            .map((line) => line.trim())
            .find((line) => /thanks for your time/i.test(line)) ?? null)
        : null
    : null;
  if (!attachedSentence && !thanksSentence) return body;

  const arr = body.split("\n");
  const closingIndex = arr.findIndex((line) =>
    /^\s*(best regards|kind regards|warm regards|regards|sincerely|best|cheers)\s*[,!]?\s*$/i.test(line.trim())
  );
  const insertAt = closingIndex >= 0 ? closingIndex : arr.length;
  const insert: string[] = [];
  if (attachedSentence) insert.push(attachedSentence);
  if (thanksSentence) {
    if (insert.length > 0) insert.push("");
    insert.push(thanksSentence);
  }
  insert.push("");
  if (insertAt > 0 && arr[insertAt - 1]!.trim() !== "") insert.unshift("");
  arr.splice(insertAt, 0, ...insert);
  return arr.join("\n");
}

function employerCityRule(cities: EmployerCity[]): string {
  if (cities.length === 0) return "";
  const names = cities.map(({ city, country }) => (country ? `${city}, ${country}` : city)).join("; ");
  return `LOCATION RULE (critical): The candidate works REMOTELY. ${names} is the EMPLOYER's location from the resume (e.g. "Remote – ${names}"), NOT where the candidate lives. Never write that the candidate is based in, lives in, located in, or from any of those cities, and never copy profile.location as the candidate's home if it names one of them. If location must be mentioned, write only that the candidate works remotely (the employer may be described as UK-based etc. where supported).`;
}

/**
 * Subject rules: the subject must sell fit with THIS company, in this
 * company's own industry vocabulary — never the candidate's current
 * industry or a generic title line.
 */
const SUBJECT_RULES = [
  "SUBJECT (critical): under 9 words, written for THIS company and this person — never a generic title line.",
  "Build it from the TARGET company's world: its industry/product/domain vocabulary (from the evidence — e.g. clinical or patient workflows for a healthcare company, payments/onboarding for a fintech, learning for an edtech) combined with the role the candidate is pursuing (from their resume headline/intent, or the exact open-role title when the evidence names one) and, where natural, the person's name or team.",
  "NEVER lead with the candidate's current industry: do not write 'PropTech…' (or any current-employer industry) unless the target company is itself in that industry. The candidate's past domain is credibility in the BODY, not the subject.",
  "Good patterns: '{Role} for {Company}'s {specific challenge}', 'Your {product/team} work — {candidate angle}', 'For {FirstName}: {company-specific hook}', '{Company}'s {domain} challenge, from a {role}'.",
  "Bad patterns (reject and rewrite): '{Candidate Title} interested in {Company}', '{Candidate Title} connecting with {Company}', any subject that is only the candidate's title/stack ('Full Stack Engineer (React/Node)'), clickbait, or over 9 words.",
].join(" ");

function subjectNeedsRewrite(
  subject: string,
  target: { name: string; industry: string | null; description: string | null }
): boolean {
  const s = subject.trim();
  if (!s) return true;
  if (countWords(s) > 11) return true;
  if (/\b(interested in|connecting with|reaching out about|application for)\b/i.test(s)) return true;
  if (/\btypescript\b|\breact\b|node\.js|next\.js/i.test(s)) return true;
  const targetText = `${target.name} ${target.industry ?? ""} ${target.description ?? ""}`.toLowerCase();
  // Candidate's CURRENT industry (PropTech/property) in the subject while
  // the target company is not in property at all = wrong-industry subject.
  if (/\bproptech\b|\bproperty\b/i.test(s) && !/proptech|property|real estate|housing|estate agent|conveyancing/i.test(targetText)) {
    return true;
  }
  return false;
}

/**
 * Extra targeted pass used only when the deterministic subject check
 * fails: rewrites ONLY the subject (body kept verbatim) using the target
 * company's industry/product vocabulary and the candidate's role.
 */
async function ensureSubjectQuality(
  model: StructuredDraftModel,
  draft: EmailDraftLike,
  context: { target: { name: string; industry: string | null; description: string | null }; personLine: string; candidateLine: string }
): Promise<EmailDraftLike> {
  if (!subjectNeedsRewrite(draft.subject, context.target)) return draft;
  try {
    const revised = await model.invoke([
      "You rewrite ONLY the email subject. Keep the body, cover letter and follow-up byte-for-byte identical; return them unchanged and return one improved subject.",
      SUBJECT_RULES,
      `Target company: ${context.target.name} (industry: ${context.target.industry ?? "unknown"}). Company context: ${(context.target.description ?? "").slice(0, 600)}`,
      context.personLine,
      context.candidateLine,
      `Current (weak) subject: ${draft.subject}`,
      `Email body (for context — reproduce unchanged):\n${draft.body.slice(0, 2500)}`,
      "Return JSON with subject, body, coverLetter, followUpSubject and followUpBody. Only `subject` may change.",
    ].join("\n\n"));
    const better = revised?.subject?.trim();
    if (better && !subjectNeedsRewrite(better, context.target)) {
      return { ...draft, subject: better };
    }
    if (better && countWords(better) <= 11) {
      return { ...draft, subject: better };
    }
  } catch {
    // Keep the reviewed draft's subject rather than failing the request.
  }
  return draft;
}

type EmailDraftLike = {
  subject: string;
  body: string;
  coverLetter: string;
  followUpSubject: string;
  followUpBody: string;
};

type StructuredDraftModel = {
  invoke: (input: string) => Promise<Partial<EmailDraftLike>>;
};

/**
 * Two mandatory senior-editor review passes over a generated/polished
 * draft before it is shown. Each pass re-checks facts against the source
 * of truth, the remote-work location rule, link integrity, sign-off,
 * company-specificity and (when set) the hard word-count ceiling. Extra
 * passes run only while the body is still over the ceiling.
 */
async function runReviewPasses(
  model: StructuredDraftModel,
  options: {
    sourceOfTruth: string;
    current: EmailDraftLike;
    maxBodyWords?: number | null;
    mode: "draft" | "polish";
    employerCities: EmployerCity[];
  }
): Promise<EmailDraftLike> {
  let current = options.current;
  let pass = 0;
  while (pass < 2 || (options.maxBodyWords && countWords(current.body) > options.maxBodyWords && pass < 6)) {
    pass += 1;
    const reviewed = await model.invoke([
      `You are a senior editor doing review pass ${pass} on a cold outreach email to a named person at a named company. Check the draft against every rule below, FIX all violations, and return the corrected final JSON. Do not explain; output only the corrected fields.`,
      [
        "REVIEW CHECKLIST — fix every violation:",
        "- FACTS: every claim must be supported by the SOURCE OF TRUTH below. No invented employers, titles, dates, metrics, technologies, mutual connections, funding, headcount, customers or news. If a metric is not in the source, delete it.",
        `- LOCATION: ${employerCityRule(options.employerCities) || "The candidate works remotely; never invent a home city."}`,
        "- VOICE: first person, natural, no hype, no empty flattery, no repetition, and never repeat the candidate's job title twice in one sentence.",
        "- STRUCTURE (draft mode): greeting uses the recipient's first name; researched company opening; current role/company paragraph; `My experience includes:` bullets with concrete resume-backed capabilities; one ownership paragraph; one company-specific engineering-challenge paragraph; one low-pressure ask; then the sign-off block (see LINKS). (polish mode): preserve the original greeting, facts, company hook, ask and sign-off — including its Email/Phone/link lines — exactly in substance; improve only wording/flow.",
        "- LINKS: the signature block (and nowhere else in the body) must contain `Best regards,` alone on its line, then the full name, the current role, then, in this order, `Email: …` and `Phone: …` lines (only when supplied) and one `Label: URL` line per supplied link (GitHub, LinkedIn, Portfolio, Website) — each exactly once, on its own line, URLs character-for-character, none invented. (polish mode: every contact/link line in the original must survive character-for-character in the signature.)",
        "- FOLLOW-UP: 2-3 sentences only, completely different wording from the main email (never copy its sentences or bullets), references the earlier note, at most one brief company/person-specific detail, ends with the single low-pressure ask. No resume/CV/attachment mention, no links, no sign-off block.",
        `- SUBJECT: ${SUBJECT_RULES} Reject and rewrite any subject that is generic, title-only, or themed around the candidate's current industry instead of this company's industry.`,
        options.maxBodyWords
          ? `- LENGTH (hard limit): body must be at most ${options.maxBodyWords} words. Currently ${countWords(current.body)} words. Cut filler, merge overlapping bullets and shorten sentences until within the limit — without dropping facts, links or the sign-off.`
          : "- LENGTH: body should be roughly 280-400 words; never exceed 450.",
        options.mode === "draft"
          ? "- COVER LETTER: a complete formal letter (260-380 words) that is NOT a copy of the email body, ending `Sincerely,` + full name + current role + Email/Phone/GitHub/LinkedIn/Portfolio lines (only for supplied values). In the email body, keep the natural sentence noting the resume is attached and the line `Thanks for your time, {first name}.` immediately before the sign-off."
          : "- COVER LETTER: leave empty.",
        "- FORMAT: plain text only, no markdown bold/headings, no emojis, no placeholders like {first name}.",
      ].join("\n"),
      `SOURCE OF TRUTH:\n${options.sourceOfTruth}`,
      `CURRENT DRAFT UNDER REVIEW:\n${JSON.stringify(current)}`,
      "Return JSON with subject, body, coverLetter, followUpSubject and followUpBody.",
    ].join("\n\n"));

    if (!reviewed?.body?.trim()) break;
    current = {
      subject: reviewed.subject?.trim() || current.subject,
      body: reviewed.body.trim(),
      coverLetter: reviewed.coverLetter?.trim() || current.coverLetter,
      followUpSubject: reviewed.followUpSubject?.trim() || current.followUpSubject,
      followUpBody: reviewed.followUpBody?.trim() || current.followUpBody,
    };
  }
  return current;
}

export async function generateOutreachEmail(input: {
  userId: string;
  leadId: string;
  contactId: string;
  modelId: string;
  /** Extra, user-supplied context (e.g. a pasted post) that shapes the email. */
  intent?: string;
  /** Verbatim source the writer may quote facts from (never invent beyond it). */
  sourceNote?: string;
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
  const contactInfo = extractResumeContact(profile, resume.chunks);
  const evidence = Array.isArray(lead.evidence)
    ? (lead.evidence as Array<{ title?: string; content?: string }>).slice(0, 4)
    : [];
  const resumeExcerpt = Array.isArray(resume.chunks) && typeof resume.chunks[0] === "string"
    ? resume.chunks[0].slice(0, 6_000)
    : profile.summary;
  const employerCities = employerLocationCities(resumeExcerpt, profile.location);
  const locationRule = employerCityRule(employerCities);
  const profileLocationForPrompt = employerCities.some(
    (entry) => profile.location?.toLowerCase().includes(entry.city.toLowerCase())
  )
    ? `Works remotely (resume employer location ${employerCities.map((e) => e.country ? `${e.city}, ${e.country}` : e.city).join("; ")} is the employer's location, NOT the candidate's home)`
    : profile.location;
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
  const userIntent = input.intent?.trim() || research.prompt || "Reach out about a relevant role or conversation.";
  const sourceNoteLine = input.sourceNote?.trim()
    ? `Source note supplied by the user (these facts are allowed; nothing beyond them):\n${input.sourceNote.trim()}`
    : "";

  const model = getWritingChatModel(input.modelId).withStructuredOutput(emailDraftSchema);
  const draft = await model.invoke([
    "You are an expert career writer. You write genuinely personal, high-converting cold emails and formal cover letters for one specific candidate.",
    "Write in the candidate's first-person voice. Every response must be unique: derive the hook, the examples, the structure and the wording from this exact company, this exact person, this exact resume and this exact search intent. Never produce generic template copy.",
    "Ground every claim in the supplied resume/profile. Never invent employers, titles, dates, metrics, technologies, mutual connections, or company facts. If a metric is not in the resume, do not add one.",
    "Company facts must come only from the supplied company description, fitReason and evidence excerpts. Do not assert funding, headcount, customers, roadmap or recent news unless the evidence states it.",
    locationRule,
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
    "- Say it once: do not restate interest or the ask in a second sentence (no 'I am very interested…' followed by another 'I would love to…' line). The ask is the single closing statement before the resume note and thanks.",
    "- Location/remote note: the candidate works remotely — NEVER name a home city for the candidate (see the LOCATION RULE above; an employer's city in the resume is not the candidate's home). If a remote note fits because the company is elsewhere, use exactly one short sentence such as: 'I work remotely and would be happy to discuss whether remote collaboration could work.' Omit it otherwise.",
    "- Do NOT put link or contact lines anywhere in the body — they belong only in the sign-off block below.",
    "- One natural sentence saying the resume is attached.",
    "- `Thanks for your time, {first name}.`",
    "- Sign off exactly as separate lines: `Best regards,` then the candidate's full name on its own line, the current role on its own line, then `Email: ...`, `Phone: ...`, `GitHub: ...`, `LinkedIn: ...`, `Portfolio: ...` lines using ONLY the supplied candidate contact values (omit a line only when its value is empty). Never put the name or role on the same line as `Best regards,`.",
    "Aim for 280-400 words in the body. Never exceed 450 words. No emojis, no markdown headings, no bold, no tables.",
    "",
    SUBJECT_RULES,
    "",
    "COVER LETTER — plain text, more formal than the email, 260-380 words:",
    "- Greeting: `Dear {recipient full name},`",
    "- 3-4 paragraphs covering the role/company the candidate is pursuing, a concise professional summary, 2-3 strongest evidence-backed achievements, why this company specifically, and a closing ask that notes the attachments.",
    "- Finish with `Sincerely,` then the candidate's full name, current role, and Email/Phone/GitHub/LinkedIn/Portfolio lines (only for supplied values).",
    "- It must be a complete, ready-to-send attachment, not a copy of the email body.",
    "",
    "FOLLOW-UP — a short plain-text nudge, 2-3 sentences total (roughly 40-70 words), and completely different from the email above: never copy or closely repeat any sentence, bullet or paragraph from the main email, and never restate the experience list. It must only: (1) politely reference the previous note to this person at this company, (2) add at most one brief new detail tied to this company or person, and (3) end with a single low-pressure ask for a brief reply or a few minutes to talk — the same ask as the original email, nothing more. Begin with `Hi {first name},`. Do NOT mention the resume, CV, attachments or cover letter (nothing is attached to a follow-up). Do NOT repeat any links — no Portfolio/GitHub/LinkedIn lines. No bullets and no sign-off block; the system appends the sender's name and headline. No 'just bumping this', no guilt, no pressure.",
    "",
    `Variation id (use it only to vary phrasing; never print it): ${variationSeed}`,
    `Candidate profile: ${JSON.stringify({
      fullName: profile.fullName,
      headline: profile.headline,
      currentRole: contactInfo.currentRole,
      email: contactInfo.email,
      phone: contactInfo.phone,
      summary: profile.summary,
      skills: profile.skills.slice(0, 20),
      roles: profile.roles,
      achievements: profile.achievements,
      projects: profile.projects,
      yearsExperience: profile.yearsExperience,
      location: profileLocationForPrompt
    })}`,
    `Candidate contact details for the sign-off (use exactly these values): ${JSON.stringify({ email: contactInfo.email, phone: contactInfo.phone, currentRole: contactInfo.currentRole, links })}`,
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
    `User's search intent: ${userIntent}`,
    "Return JSON with subject, body, coverLetter, followUpSubject and followUpBody."
  ].join("\n\n"));

  // Two senior-editor review passes before the draft is shown: facts,
  // location (remote, never the employer's city), links exactly once,
  // sign-off, company-specificity, follow-up brevity and word ceiling.
  const reviewed = await runReviewPasses(model as unknown as StructuredDraftModel, {
    mode: "draft",
    employerCities,
    maxBodyWords: 450,
    current: {
      subject: draft.subject ?? "",
      body: draft.body ?? "",
      coverLetter: draft.coverLetter?.trim() || draft.body || "",
      followUpSubject: draft.followUpSubject ?? "",
      followUpBody: draft.followUpBody ?? ""
    },
    sourceOfTruth: [
      `Candidate profile: ${JSON.stringify({
        fullName: profile.fullName,
        headline: profile.headline,
        summary: profile.summary,
        skills: profile.skills.slice(0, 20),
        roles: profile.roles,
        achievements: profile.achievements,
        projects: profile.projects,
        yearsExperience: profile.yearsExperience,
        location: profileLocationForPrompt
      })}`,
      `Candidate contact block for the sign-off (Email/Phone/GitHub/LinkedIn/Portfolio — each exactly once, only in the signature): ${JSON.stringify({ email: contactInfo.email, phone: contactInfo.phone, links })}`,
      `Resume excerpt (source of truth):\n${resumeExcerpt}`,
      `Company: ${JSON.stringify({
        name: lead.name,
        website: lead.website,
        description: lead.description,
        industry: lead.industry,
        location: lead.location,
        remoteFriendly: lead.remoteFriendly,
        fitReason: lead.fitReason,
        evidence
      })}`,
      `Person being emailed: ${JSON.stringify({
        fullName: contact.fullName,
        firstName: firstNameOf(contact.fullName),
        position,
        roleType,
        reason: contactReason
      })}`,
      `User's search intent: ${userIntent}`,
      ...(sourceNoteLine ? [sourceNoteLine] : [])
    ].join("\n\n")
  });

  const subjectFixed = await ensureSubjectQuality(model as unknown as StructuredDraftModel, reviewed, {
    target: { name: lead.name, industry: lead.industry, description: lead.description },
    personLine: `Person being emailed: ${contact.fullName} (${position || "senior team member"}) at ${lead.name}.`,
    candidateLine: `Candidate: ${profile.fullName} — ${profile.headline}; roles: ${(profile.roles ?? []).join(", ")}; search intent: ${research.prompt || "Reach out about a relevant role or conversation."}`
  });

  return {
    subject: subjectFixed.subject,
    body: ensureResumeAndThanks(
      normalizeSignatureBlock(
        ensureLinkLines(fixCandidateEmployerCity(reviewed.body, employerCities), []),
        profile.fullName,
        contactInfo.currentRole,
        { email: contactInfo.email, phone: contactInfo.phone, links: resumeSignatureLinks(contactInfo.links) }
      ),
      { firstName: firstNameOf(contact.fullName), mode: "draft" }
    ),
    coverLetter: ensureLinkLines(fixCandidateEmployerCity(reviewed.coverLetter?.trim() || reviewed.body, employerCities), []),
    followUpSubject: reviewed.followUpSubject,
    followUpBody: fixCandidateEmployerCity(reviewed.followUpBody, employerCities)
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

function polishLengthInstruction(length: PolishLength, originalWords: number, targetWords: number, maxBodyWords: number) {
  if (length === "keep") {
    return `Keep roughly the same length as the original: it is ${originalWords} words — stay between ${Math.round(originalWords * 0.9)} and ${maxBodyWords} words.`;
  }
  if (length === "shorter") {
    return `Shorten by about 25 percent: from ${originalWords} words to about ${targetWords} words, and never exceed ${maxBodyWords} words. Count your words as you write. Cut filler, shorten sentences and merge overlapping bullets — while keeping every concrete fact, every link line and the full sign-off.`;
  }
  return `Shorten by about 40 percent: from ${originalWords} words to about ${targetWords} words, and never exceed ${maxBodyWords} words. Count your words as you write. Keep only the strongest proof points, the company hook, every link line and the ask; merge bullets and cut whole low-value sentences rather than trimming a few words here and there.`;
}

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
  const [lead, contact, resume] = await Promise.all([
    prisma.companyLead.findFirst({ where: { id: input.leadId, userId: input.userId } }),
    prisma.contact.findFirst({ where: { id: input.contactId, userId: input.userId, companyLeadId: input.leadId } }),
    prisma.resume.findUnique({ where: { userId: input.userId } })
  ]);
  if (!lead) throw new Error("Company not found.");
  if (!contact) throw new Error("Contact not found for this company.");

  const resumeProfile = resume?.profile as unknown as ResumeProfile | undefined;
  const contactInfo = resumeProfile ? extractResumeContact(resumeProfile, resume?.chunks) : null;
  const resumeExcerpt = resume && Array.isArray(resume.chunks) && typeof resume.chunks[0] === "string"
    ? resume.chunks[0].slice(0, 6_000)
    : (resumeProfile?.summary ?? "");
  const employerCities = employerLocationCities(resumeExcerpt, resumeProfile?.location);
  const locationRule = employerCityRule(employerCities);

  const originalWords = countWords(input.body);
  const targetWords = input.length === "much-shorter"
    ? Math.max(40, Math.round(originalWords * 0.6))
    : input.length === "shorter"
      ? Math.max(40, Math.round(originalWords * 0.75))
      : originalWords;
  const maxBodyWords = input.length === "keep"
    ? Math.max(40, Math.round(originalWords * 1.1))
    : Math.round(targetWords * 1.15);

  const model = getWritingChatModel(input.modelId).withStructuredOutput(emailDraftSchema);
  const draft = await model.invoke([
    "You are polishing a cold outreach email the candidate has already reviewed and possibly hand-edited. Polish it — do not rewrite it from scratch and do not replace its substance.",
    "",
    "PRESERVE EXACTLY (never drop, move to attachments, or reword into a summary):",
    "- Every fact, employer, title, metric, technology and date in the original.",
    "- Every contact/link line (Email/Phone/GitHub/LinkedIn/Portfolio) in the original sign-off, character-for-character.",
    "- The greeting with the recipient's first name and the full sign-off (name + headline).",
    "- The company-specific hook and the closing ask.",
    "Never invent new employers, metrics, mutual connections or company facts. If the original has no metric, do not add one.",
    locationRule,
    "One mandatory correction (not a fact change): if the current draft says the candidate is based in, lives in, located in or from an employer city listed in the LOCATION RULE, replace that with a simple statement that the candidate works remotely. The candidate works remotely — an employer's city is never the candidate's home.",
    "",
    `TONE: ${polishToneInstructions[input.tone]}`,
    `LENGTH: ${polishLengthInstruction(input.length, originalWords, targetWords, maxBodyWords)}`,
    "Also fix grammar, awkward phrasing, repetition and overly long sentences. Keep plain text only: no markdown bold/headings in the body, bullets stay as `- ` lines. Keep the first-person voice.",
    "Polish the follow-up in the same tone, keeping it a short 2-3 sentence nudge that is completely different from the main email: reference the earlier note, add at most one brief company/person-specific detail, and end with the single low-pressure ask. Remove any mention of the resume/attachments and any repeated Portfolio/GitHub/LinkedIn link lines from the follow-up. Improve the subject if it is vague, generic, or themed around the candidate's current industry instead of this company's industry — rewrite it under 9 words, specific to this company and person, using this company's industry/product vocabulary and the role being pursued.",
    "Return JSON with subject, body, followUpSubject and followUpBody. Leave coverLetter empty.",
    "",
    `Recipient: ${contact.fullName} (${contact.position ?? "senior team member"}) at ${lead.name}.`,
    `Current subject: ${input.subject}`,
    `Current body:\n${input.body}`,
    `Current follow-up subject: ${input.followUpSubject ?? ""}`,
    `Current follow-up body:\n${input.followUpBody ?? ""}`
  ].join("\n\n"));

  // Two senior-editor review passes before the polished version is shown:
  // preservation of every fact/link/sign-off, the remote-work location
  // correction, follow-up brevity, and the hard word-count ceiling for
  // the chosen length (extra passes only while still over the ceiling).
  // The ceiling passed to reviewers reserves room for the resume/thanks
  // lines that are deterministically restored afterwards if dropped.
  const restoredLineWords = (input.body ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => (/attach/i.test(line) && /resume|cv/i.test(line)) || /thanks for your time/i.test(line))
    .reduce((total, line) => total + countWords(line), 0);
  const reviewMaxBodyWords = Math.max(40, Math.round(maxBodyWords * 0.92) - restoredLineWords);
  const reviewed = await runReviewPasses(model as unknown as StructuredDraftModel, {
    mode: "polish",
    employerCities,
    maxBodyWords: reviewMaxBodyWords,
    current: {
      subject: draft.subject?.trim() || input.subject,
      body: draft.body?.trim() || input.body,
      coverLetter: "",
      followUpSubject: draft.followUpSubject?.trim() || (input.followUpSubject ?? ""),
      followUpBody: draft.followUpBody?.trim() || (input.followUpBody ?? "")
    },
    sourceOfTruth: [
      `Recipient: ${contact.fullName} (${contact.position ?? "senior team member"}) at ${lead.name}.`,
      `ORIGINAL subject (preserve in substance): ${input.subject}`,
      `ORIGINAL body (preserve every fact, link line and the sign-off; only wording/flow may change, plus the mandatory remote-work location correction):\n${input.body}`,
      `ORIGINAL follow-up subject: ${input.followUpSubject ?? ""}`,
      `ORIGINAL follow-up body:\n${input.followUpBody ?? ""}`,
      `Candidate resume excerpt (fact backbone — never add facts beyond the original + resume):\n${resumeExcerpt}`
    ].join("\n\n")
  });

  const subjectFixed = await ensureSubjectQuality(model as unknown as StructuredDraftModel, reviewed, {
    target: { name: lead.name, industry: lead.industry, description: lead.description },
    personLine: `Recipient: ${contact.fullName} (${contact.position ?? "senior team member"}) at ${lead.name}.`,
    candidateLine: `Candidate: ${resumeProfile?.fullName ?? ""} — ${resumeProfile?.currentRole || resumeProfile?.headline || ""}; roles: ${(resumeProfile?.roles ?? []).join(", ")}`
  });

  return {
    subject: subjectFixed.subject || input.subject,
    body: ensureResumeAndThanks(
      resumeProfile && contactInfo
        ? normalizeSignatureBlock(
            ensureLinkLines(fixCandidateEmployerCity(reviewed.body || input.body, employerCities), linksFromBody(input.body)),
            resumeProfile.fullName,
            contactInfo.currentRole,
            { email: contactInfo.email, phone: contactInfo.phone, links: resumeSignatureLinks(contactInfo.links) }
          )
        : restoreMissingSignatureLines(
            ensureLinkLines(fixCandidateEmployerCity(reviewed.body || input.body, employerCities), linksFromBody(input.body)),
            input.body
          ),
      { firstName: firstNameOf(contact.fullName), mode: "polish", originalBody: input.body }
    ),
    followUpSubject: reviewed.followUpSubject || (input.followUpSubject ?? ""),
    followUpBody: fixCandidateEmployerCity(reviewed.followUpBody || (input.followUpBody ?? ""), employerCities)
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

  // Guard against a double-click / retry sending the same email twice:
  // the identical subject+body to the same person within 5 minutes is a
  // duplicate, not a new send.
  const recentDuplicate = await prisma.outreachMessage.findFirst({
    where: {
      contactId: contact.id,
      status: "SENT",
      subject: input.subject.trim(),
      body: input.body.trim(),
      sentAt: { gte: new Date(Date.now() - 5 * 60 * 1000) }
    },
    select: { id: true }
  });
  if (recentDuplicate) {
    throw new Error("This exact email was just sent to this person. Please wait a few minutes before sending it again.");
  }

  const resume = contact.user.resume;
  const resumeAttachment = resume ? await readResumeAttachment(resume) : null;
  const profile = resume?.profile as ResumeProfile | undefined;
  const contactInfo = profile ? extractResumeContact(profile, resume?.chunks) : null;

  // Sent to a person, so it must read like a hand-typed email, not a tool
  // send: plain text only (no HTML part, no styled template), no generated
  // cover-letter PDF attachment, and no redundant Reply-To header. The
  // sender's own resume file is the only attachment — exactly what a
  // candidate would attach themselves. What the sender reviewed in the
  // composer is byte-for-byte what the recipient sees.
  const credentials = await getFreshGmailCredentials(account);
  const rendered = renderPlainTextEmail({
    body: input.body,
    signature: {
      name: profile?.fullName || contact.user.name,
      role: contactInfo?.currentRole || profile?.headline || profile?.roles?.[0] || null,
      email: contactInfo?.email || account.email,
      phone: contactInfo?.phone || null,
      links: contactInfo ? resumeSignatureLinks(contactInfo.links) : []
    }
  });
  const result = await sendGmailMessage(credentials, {
    to: contact.email,
    subject: input.subject,
    body: rendered.text,
    attachments: resumeAttachment ? [resumeAttachment] : undefined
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
        plainText: true,
        resumeAttached: Boolean(resumeAttachment),
        resumeFileName: resumeAttachment?.filename ?? null,
        renderedBody: rendered.text
      } as unknown as Prisma.InputJsonValue
    }
  });

  let followUp = null;
  if (input.followUpBody?.trim()) {
    const days = Math.min(30, Math.max(1, input.followUpDays ?? 4));
    const scheduledFor = new Date(sentAt.getTime() + days * 24 * 60 * 60 * 1000);
    // Exactly one sanitized follow-up per message (unique in the DB);
    // returns null if the body is empty after cleaning or identical to
    // the original email.
    followUp = await scheduleFollowUpOnce({
      messageId: message.id,
      scheduledFor,
      subject: input.followUpSubject?.trim() || `Re: ${input.subject}`,
      body: input.followUpBody.trim(),
      originalBody: input.body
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
