import type { CompanyLeadStatus, Prisma } from "@prisma/client";
import { companyDomain, companyIdentityKey, companyIdentityKeys, normalizeCompanyName } from "./company-identity.service.js";
import { isDirectoryHost } from "./website-verify.service.js";

/**
 * Synchronous website normalization for storage: directory/profile URLs
 * and unparseable values become null (no website shown beats a wrong
 * one); real candidates are stored as their homepage origin. Live
 * verification (DNS/HTTP) happens in the research agent before saving.
 */
function normalizeLeadWebsite(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const url = /^https?:\/\//i.test(value.trim()) ? new URL(value.trim()) : new URL(`https://${value.trim()}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (isDirectoryHost(url.hostname) || !url.hostname.includes(".")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

type LeadDetails = {
  name: string;
  website?: string | null;
  /**
   * Authoritative identity domain (for example the recipient's email domain)
   * when no live website could be verified. Used only for matching, never
   * shown as the company website.
   */
  identityWebsite?: string | null;
  description?: string | null;
  industry?: string | null;
  location?: string | null;
  teamSize?: number | null;
  remoteFriendly?: boolean | null;
  fitReason?: string | null;
  score?: number | null;
  evidence?: Prisma.InputJsonValue;
  enrichment?: Prisma.InputJsonValue;
};

type Transaction = Prisma.TransactionClient;

export async function findOrCreateCompanyLead(
  transaction: Transaction,
  userId: string,
  details: LeadDetails,
  status?: CompanyLeadStatus
) {
  const verifiedWebsite = normalizeLeadWebsite(details.website);
  // Identity is anchored on the recipient/post domain even when the site is
  // temporarily unreachable, so a same-name company on another TLD can never
  // be matched by name alone.
  const identityWebsite = verifiedWebsite ?? normalizeLeadWebsite(details.identityWebsite);
  const keys = companyIdentityKeys(details.name, identityWebsite);
  const nameKey = keys.find((key) => key.startsWith("name:"));
  if (!nameKey || !normalizeCompanyName(details.name)) {
    throw new Error("Company name must contain at least one letter or number.");
  }

  const matches = await transaction.companyLeadIdentity.findMany({
    where: { userId, normalizedValue: { in: keys } },
    include: { companyLead: true }
  });
  const incomingDomain = companyDomain(identityWebsite);
  const match = matches.find((identity) => identity.normalizedValue.startsWith("domain:")) ??
    matches.find((identity) => {
      if (identity.normalizedValue !== nameKey) return false;
      const savedDomain = companyDomain(identity.companyLead.website);
      const savedNameHasAliases = /(?:\/|\||\bor\b)/i.test(identity.companyLead.name);
      // A known domain on either side pins the company: differing domains are
      // different companies and must never merge on a name match.
      if (incomingDomain && savedDomain && incomingDomain !== savedDomain) return false;
      return !incomingDomain || !savedDomain || incomingDomain === savedDomain || savedNameHasAliases;
    });

  const updateData = {
    lastSeenAt: new Date(),
    timesFound: { increment: 1 },
    ...(verifiedWebsite ? { website: verifiedWebsite } : {}),
    ...(details.description !== undefined ? { description: details.description } : {}),
    ...(details.industry !== undefined ? { industry: details.industry } : {}),
    ...(details.location !== undefined ? { location: details.location } : {}),
    ...(details.teamSize !== undefined ? { teamSize: details.teamSize } : {}),
    ...(details.remoteFriendly !== undefined ? { remoteFriendly: details.remoteFriendly } : {}),
    ...(details.fitReason !== undefined ? { fitReason: details.fitReason } : {}),
    ...(details.score !== undefined ? {
      score: details.score === null
        ? match?.companyLead.score ?? null
        : Math.max(details.score, match?.companyLead.score ?? 0)
    } : {}),
    ...(details.evidence !== undefined ? { evidence: details.evidence } : {}),
    ...(details.enrichment !== undefined ? { enrichment: details.enrichment } : {}),
    ...(status ? { status } : {})
  };

  if (match) {
    const lead = await transaction.companyLead.update({
      where: { id: match.companyLeadId },
      data: updateData
    });
    const missingKeys = keys.filter((key) =>
      !matches.some((identity) => identity.companyLeadId === lead.id && identity.normalizedValue === key)
    );
    if (missingKeys.length > 0) {
      await transaction.companyLeadIdentity.createMany({
        data: missingKeys.map((normalizedValue) => ({ userId, companyLeadId: lead.id, normalizedValue })),
        skipDuplicates: true
      });
    }
    return { lead, seenBefore: true };
  }

  const lead = await transaction.companyLead.create({
    data: {
      userId,
      normalizedKey: companyIdentityKey(details.name, identityWebsite),
      name: details.name,
      website: verifiedWebsite,
      description: details.description ?? null,
      industry: details.industry ?? null,
      location: details.location ?? null,
      teamSize: details.teamSize ?? null,
      remoteFriendly: details.remoteFriendly ?? null,
      fitReason: details.fitReason ?? null,
      score: details.score ?? null,
      ...(details.evidence !== undefined ? { evidence: details.evidence } : {}),
      ...(details.enrichment !== undefined ? { enrichment: details.enrichment } : {}),
      ...(status ? { status } : {}),
      identities: {
        create: keys.map((normalizedValue) => ({ userId, normalizedValue }))
      }
    }
  });
  return { lead, seenBefore: false };
}
