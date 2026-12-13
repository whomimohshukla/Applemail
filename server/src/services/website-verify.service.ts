import dns from "node:dns/promises";

/**
 * Official-website verification for researched companies.
 *
 * A website is only shown to the user after it proves itself real:
 * 1. It parses as http(s) and is NOT a directory/profile host
 *    (LinkedIn, Crunchbase, Dealroom, Wellfound, … are profiles ABOUT a
 *    company, never its website).
 * 2. Its hostname actually resolves in DNS (kills invented domains).
 * 3. A live HTTP fetch succeeds (2xx/3xx) without redirecting to a
 *    different registrable domain (kills parked/sold/typo domains).
 *    Bot-block responses (401/403/429) and TLS/fetch failures are only
 *    accepted when the same domain appears in the search evidence —
 *    i.e. a real search result independently corroborates the domain.
 *
 * Anything that fails is dropped (null / "") rather than shown wrong:
 * no website is always better than a wrong website.
 */

const DIRECTORY_HOSTS = new Set([
  "linkedin.com", "crunchbase.com", "wellfound.com", "wellfound.io",
  "facebook.com", "instagram.com", "twitter.com", "x.com",
  "glassdoor.com", "indeed.com", "zoominfo.com", "rocketreach.co",
  "theorg.com", "dealroom.co", "tracxn.com", "pitchbook.com", "owler.com",
  "g2.com", "capterra.com", "producthunt.com", "ycombinator.com",
  "angel.co", "wellfound.com", "builtin.com", "similarminds.com",
  "ashbyhq.com", "greenhouse.io", "lever.co", "workable.com", "tealhq.com",
  "smartrecruiters.com", "jobvite.com", "icims.com", "myworkday.com"
]);

export function registrableDomain(hostOrUrl: string | null | undefined): string | null {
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

export function isDirectoryHost(hostOrUrl: string | null | undefined): boolean {
  const domain = registrableDomain(hostOrUrl);
  return domain ? DIRECTORY_HOSTS.has(domain) : false;
}

function parseCandidate(candidate: string): URL | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  try {
    const url = /^https?:\/\//i.test(trimmed) ? new URL(trimmed) : new URL(`https://${trimmed}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url;
  } catch {
    return null;
  }
}

async function hostResolves(hostname: string): Promise<boolean> {
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (records.length > 0) return true;
  } catch {
    // fall through to DNS-record probes
  }
  try {
    const a = await dns.resolve4(hostname);
    if (a.length > 0) return true;
  } catch { /* try next */ }
  try {
    const aaaa = await dns.resolve6(hostname);
    return aaaa.length > 0;
  } catch {
    return false;
  }
}

const websiteCache = new Map<string, Promise<string | null>>();

export function domainNameMatchesCompany(registrable: string, companyName?: string | null): boolean {
  if (!companyName?.trim()) return false;
  const companyCompact = companyName.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (companyCompact.length < 4) return false;
  const parts = registrable.split(".");
  const genericSecond = ["co", "com", "org", "net", "ac", "gov", "edu"];
  const coreParts = parts.length >= 3 && genericSecond.includes(parts[parts.length - 2]!) && parts[parts.length - 1]!.length === 2
    ? parts.slice(0, -2)
    : parts.slice(0, -1);
  const core = coreParts.join("");
  return core === companyCompact || (core.length >= 5 && companyCompact.length >= 5 && (core.includes(companyCompact) || companyCompact.includes(core)));
}

export function verifyCompanyWebsite(
  candidate: string | null | undefined,
  evidenceUrls: string[] = [],
  companyName?: string | null
): Promise<string | null> {
  if (!candidate?.trim()) return Promise.resolve(null);
  const url = parseCandidate(candidate);
  if (!url) return Promise.resolve(null);
  const registrable = registrableDomain(url.hostname);
  if (!registrable || DIRECTORY_HOSTS.has(registrable)) return Promise.resolve(null);

  const cacheKey = companyName ? `${registrable}|${companyName.toLowerCase()}` : registrable;
  const cached = websiteCache.get(cacheKey);
  if (cached) return cached;

  const promise = (async (): Promise<string | null> => {
    const evidenceDomains = new Set(
      evidenceUrls.map((e) => registrableDomain(e)).filter((d): d is string => Boolean(d))
    );
    const corroborated = evidenceDomains.has(registrable);
    const nameMatches = domainNameMatchesCompany(registrable, companyName);

    if (!(await hostResolves(url.hostname))) return null;

    try {
      const response = await fetch(url.origin, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
        headers: {
          "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
          accept: "text/html,application/xhtml+xml"
        }
      });
      const finalRegistrable = registrableDomain(response.url);
      if (finalRegistrable && finalRegistrable !== registrable) return null;
      if (response.status >= 200 && response.status < 400) {
        try {
          return new URL(response.url).origin;
        } catch {
          return url.origin;
        }
      }
      if (response.status === 401 || response.status === 403 || response.status === 429) {
        // Bot-blocked (e.g. Cloudflare): the domain demonstrably serves
        // a real site. Trust it when search evidence corroborates the
        // domain or the domain name itself matches the company.
        return corroborated || nameMatches ? url.origin : null;
      }
      // 404/5xx on the root: parked/broken/wrong unless evidence proves it.
      return corroborated && response.status < 500 ? url.origin : null;
    } catch {
      // TLS/timeout/connection failure despite resolving DNS: accept
      // only with independent corroboration (evidence or name match).
      return corroborated || nameMatches ? url.origin : null;
    }
  })();

  websiteCache.set(cacheKey, promise);
  return promise;
}

/**
 * Verify a batch of company websites with limited concurrency.
 * Returns a map from input index to verified homepage URL (or null).
 */
export async function verifyCompanyWebsites(
  candidates: Array<{ website?: string | null; name?: string | null }>,
  evidenceUrls: string[] = [],
  concurrency = 5
): Promise<Array<string | null>> {
  const results: Array<string | null> = new Array(candidates.length).fill(null);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, candidates.length) }, async () => {
    while (next < candidates.length) {
      const index = next++;
      const c = candidates[index]!;
      results[index] = await verifyCompanyWebsite(c.website, evidenceUrls, c.name).catch(() => null);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Synchronous sanity for enrichment social URLs: right host or null. */
export function sanitizeSocialUrl(value: string | null | undefined, allowedHosts: string[]): string | null {
  if (!value?.trim()) return null;
  const url = parseCandidate(value);
  if (!url) return null;
  const registrable = registrableDomain(url.hostname);
  return registrable && allowedHosts.includes(registrable) ? url.href : null;
}
