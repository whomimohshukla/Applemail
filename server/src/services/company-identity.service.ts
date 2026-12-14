import type { ResearchedCompany } from "./research.schemas.js";

const directoryDomains = [
  "notion.com",
  "notion.so",
  "notion.site",
  "linkedin.com",
  "crunchbase.com",
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "wellfound.com",
  "dealroom.co",
  "glassdoor.com",
  "indeed.com",
  "zoominfo.com",
  "tracxn.com",
  "pitchbook.com",
  "owler.com",
  "g2.com",
  "capterra.com",
  "producthunt.com",
  "ycombinator.com",
  "builtin.com",
  "rocketreach.co",
  "theorg.com"
];

/**
 * Stored name for a lead created from a post that names no company. It keeps
 * the contact/draft pipeline intact while signalling to the writer that there
 * are no company facts to claim.
 */
export const NO_COMPANY_NAME = "No company listed";

export function normalizeCompanyName(value: string) {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .toLowerCase()
    .replace(/\b(incorporated|inc|llc|ltd|limited|corp|corporation|plc|gmbh)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "-");
  return normalized;
}

export function companyDomain(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!hostname || directoryDomains.some((domain) =>
      hostname === domain || hostname.endsWith(`.${domain}`)
    )) return null;
    return hostname;
  } catch {
    return null;
  }
}

export function companyIdentityKeys(name: string, website?: string | null) {
  const cleanName = name.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
  const nameKeys = [...new Set(
    [cleanName, ...cleanName.split(/\s*(?:\/|\|)\s*|\s+\bor\b\s+/i)]
      .map(normalizeCompanyName)
      .filter(Boolean)
  )];
  const domain = companyDomain(website);
  return [
    ...(domain ? [`domain:${domain}`] : []),
    ...nameKeys.map((nameKey) => `name:${nameKey}`)
  ];
}

export function companyIdentityKey(name: string, website?: string | null) {
  return companyIdentityKeys(name, website)[0] ?? `name:${normalizeCompanyName(name)}`;
}

export function companyMatches(
  left: Pick<ResearchedCompany, "name" | "website">,
  right: { name: string; website?: string | null }
) {
  const leftDomain = companyDomain(left.website);
  const rightDomain = companyDomain(right.website);
  if (leftDomain && rightDomain && leftDomain === rightDomain) return true;
  // Two different live domains are two different companies, even when the
  // names look alike (taurgo.in and taurgo.com are not the same business).
  if (leftDomain && rightDomain && leftDomain !== rightDomain) return false;
  const leftNames = companyIdentityKeys(left.name).filter((key) => key.startsWith("name:"));
  const rightNames = new Set(companyIdentityKeys(right.name).filter((key) => key.startsWith("name:")));
  const sharesName = leftNames.some((key) => rightNames.has(key));
  return sharesName;
}
