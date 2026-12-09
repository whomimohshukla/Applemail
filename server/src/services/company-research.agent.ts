import { z } from "zod";
import { getResearchChatModel } from "./resume.service.js";
import {
  researchedCompaniesSchema,
  type CompanyEnrichment,
  type ResearchFilters,
  type ResearchedCompany,
  type ResumeProfile
} from "./research.schemas.js";
import { companyMatches, normalizeCompanyName } from "./company-identity.service.js";
import {
  getWebSearchErrorMessage,
  isWebSearchConfigured,
  searchWeb,
  summarizeProviderTrace,
  WebSearchError,
  type ProviderAttempt,
  type WebSearchProvider,
  type WebSearchResult
} from "./web-search.service.js";

const modelResponseSchema = z.object({
  companies: z.array(z.unknown()).max(30)
});

export type SearchEvidence = WebSearchResult;

/** Backwards-compatible aliases so older callers keep working. */
export const TavilySearchError = WebSearchError;
export type TavilySearchError = WebSearchError;
export function getTavilyErrorMessage(error: WebSearchError) {
  return getWebSearchErrorMessage(error);
}
export { isWebSearchConfigured };

export class ResearchSynthesisError extends Error {
  constructor(readonly category: "invalid_json" | "invalid_results") {
    super("The AI returned an invalid company research response.");
    this.name = "ResearchSynthesisError";
  }
}

export class ResearchResultsError extends Error {
  constructor(message = "Web search returned no results. Broaden the industries or locations and try again.") {
    super(message);
    this.name = "ResearchResultsError";
  }
}

export type ExcludedCompany = { name: string; website?: string | null };

export type ResearchStage =
  | "generating"
  | "searching"
  | "fallback"
  | "synthesizing"
  | "enriching"
  | "done";

export type ResearchProgressEvent =
  | { type: "stage"; stage: ResearchStage; message: string }
  | { type: "provider"; attempt: ProviderAttempt };

export function getResearchSynthesisErrorMessage(error: ResearchSynthesisError) {
  if (error.category === "invalid_json") {
    return "The selected AI model returned an unreadable response. Retry the search or choose another model.";
  }
  return "The selected AI model returned company results that did not match the required format. Retry the search or choose another model.";
}

/**
 * Single-query helper used by people-discovery. Routes through the failover
 * chain so it inherits TinyFish → Steel → Tavily resilience.
 */
export async function searchTavily(query: string): Promise<SearchEvidence[]> {
  const outcome = await searchWeb(query, { limit: 8 });
  return outcome.results;
}

function sanitizeSearchQuery(query: string, profile: ResumeProfile) {
  let safeQuery = query
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, " ")
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, " ");
  if (profile.fullName.trim()) {
    safeQuery = safeQuery.replace(new RegExp(profile.fullName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");
  }
  safeQuery = safeQuery.replace(/\s+/g, " ").trim();
  if (safeQuery.length < 4) {
    throw new Error("The generated search query did not contain enough non-sensitive search terms.");
  }
  return safeQuery.slice(0, 200);
}

function dedupeQueries(queries: string[], limit: number) {
  return [...new Set(queries.map((query) => query.toLowerCase()))]
    .map((query) => queries.find((candidate) => candidate.toLowerCase() === query)!)
    .slice(0, limit);
}

function buildSearchQueries(input: {
  profile: ResumeProfile;
  prompt: string;
  filters: ResearchFilters;
  exclude?: ExcludedCompany[];
  variant?: number;
}) {
  const industries = input.filters.industries.length > 0
    ? input.filters.industries
    : input.profile.industries.slice(0, 3);
  const locations = input.filters.locations.length > 0
    ? input.filters.locations
    : input.profile.location ? [input.profile.location] : [];
  const skills = input.profile.skills.slice(0, 5);
  const industryFocus = industries.length > 0 ? industries.join(" ") : "software technology";
  const locationFocus = locations.slice(0, 2).join(" ");
  const skillFocus = skills.join(" ");
  const alreadySeen = (input.exclude ?? []).slice(0, 3).map((company) => company.name).join(" ");

  const coreQueries = [
    `${input.prompt} ${skillFocus} real product companies ${locationFocus}`,
    `${industryFocus} product startups early stage companies ${locationFocus}`,
    `site:wellfound.com/company ${industryFocus} startup ${locationFocus}`,
    `site:ycombinator.com/companies ${industryFocus} ${skillFocus}`,
    `(site:jobs.ashbyhq.com OR site:boards.greenhouse.io OR site:jobs.lever.co OR site:wellfound.com/jobs) ${skillFocus} ${industryFocus} ${locationFocus}`,
    `${industryFocus} startup company careers open roles remote ${skillFocus} ${locationFocus}`,
    `${industryFocus} startup founder CEO co-founder interview ${locationFocus}`,
    `site:linkedin.com/company ${industryFocus} company ${locationFocus}`
  ];

  // Extra angles surface *different* companies on repeat searches and gather
  // funding / founder / company-profile intelligence for richer cards.
  const discoveryQueries = [
    `${industryFocus} seed series A startup raises funding ${locationFocus} site:techcrunch.com`,
    `${industryFocus} company founder CEO linkedin ${locationFocus} site:linkedin.com`,
    `site:ycombinator.com/companies ${industryFocus} founders funding batch`,
    `${industryFocus} ${skillFocus} funded startups ${locationFocus} site:producthunt.com`,
    alreadySeen
      ? `${industryFocus} companies like ${alreadySeen} but different ${locationFocus}`
      : `${industryFocus} lesser known startups ${locationFocus}`
  ];

  const queries = (input.variant ?? 0) === 0
    ? coreQueries
    : [...coreQueries.slice(2), ...discoveryQueries];

  return dedupeQueries(
    queries.map((query) => sanitizeSearchQuery(query, input.profile)),
    8
  );
}

function extractModelText(content: unknown) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => {
    if (typeof part === "string") return [part];
    if (typeof part === "object" && part !== null && "text" in part && typeof part.text === "string") {
      return [part.text];
    }
    return [];
  }).join("\n");
}

function parseJsonResponse(content: string) {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new ResearchSynthesisError("invalid_json");
  }
  try {
    return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as unknown;
  } catch {
    throw new ResearchSynthesisError("invalid_json");
  }
}

function evidenceUrlKey(value: string) {
  const url = new URL(value);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|ref|source)$/i.test(key)) url.searchParams.delete(key);
  }
  if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/+$/, "");
  return url.href;
}

function sameCompanyName(
  left: Pick<ResearchedCompany, "name">,
  right: { name: string }
) {
  const leftName = normalizeCompanyName(left.name);
  return Boolean(leftName) && leftName === normalizeCompanyName(right.name);
}

function isExcludedCompany(company: Pick<ResearchedCompany, "name" | "website">, exclude: ExcludedCompany[]) {
  // Match on domain, and also on normalised name so a user never sees the
  // same company name twice with slightly different domains or spellings.
  return exclude.some((seen) => companyMatches(company, seen) || sameCompanyName(company, seen));
}

function emptyEnrichment(): CompanyEnrichment {
  return {
    logoUrl: null,
    fundingStage: null,
    fundingTotal: null,
    investors: [],
    ycBatch: null,
    ycUrl: null,
    wellfoundUrl: null,
    linkedinUrl: null,
    careersUrl: null,
    jobBoardUrls: [],
    founders: [],
    hiringSignals: null,
    matchReasons: []
  };
}

/** Merge model-provided enrichment with safe defaults. */
export function normalizeEnrichment(raw: Partial<CompanyEnrichment> | undefined | null): CompanyEnrichment {
  const base = emptyEnrichment();
  if (!raw) return base;
  return {
    logoUrl: raw.logoUrl ?? base.logoUrl,
    fundingStage: raw.fundingStage ?? base.fundingStage,
    fundingTotal: raw.fundingTotal ?? base.fundingTotal,
    investors: raw.investors ?? base.investors,
    ycBatch: raw.ycBatch ?? base.ycBatch,
    ycUrl: raw.ycUrl ?? base.ycUrl,
    wellfoundUrl: raw.wellfoundUrl ?? base.wellfoundUrl,
    linkedinUrl: raw.linkedinUrl ?? base.linkedinUrl,
    careersUrl: raw.careersUrl ?? base.careersUrl,
    jobBoardUrls: raw.jobBoardUrls ?? base.jobBoardUrls,
    founders: raw.founders ?? base.founders,
    hiringSignals: raw.hiringSignals ?? base.hiringSignals,
    matchReasons: raw.matchReasons ?? base.matchReasons
  };
}

export async function researchCompanies(input: {
  profile: ResumeProfile;
  prompt: string;
  filters: ResearchFilters;
  modelId: string;
  excludeCompanies?: ExcludedCompany[];
  onEvent?: (event: ResearchProgressEvent) => void;
}) {
  if (!isWebSearchConfigured()) {
    throw new WebSearchError("not_configured");
  }

  const emit = (event: ResearchProgressEvent) => {
    try {
      input.onEvent?.(event);
    } catch {
      // Never let a progress listener break the run.
    }
  };
  const emitStage = (stage: ResearchStage, message: string) => emit({ type: "stage", stage, message });

  const excluded = input.excludeCompanies ?? [];
  // Ask for a buffer so companies already seen can be dropped while still
  // filling the requested result count with genuinely new matches.
  const requestedCount = Math.min(30, Math.max(input.filters.resultLimit + 8, 12));

  const attempts: ProviderAttempt[] = [];
  const providersUsed = new Set<WebSearchProvider>();
  let lastSearchError: WebSearchError | null = null;

  async function collectEvidence(variant: number) {
    const queries = buildSearchQueries({ ...input, exclude: excluded, variant });
    emitStage("searching", variant === 0
      ? `Searching live sources with ${queries.length} targeted queries…`
      : "Re-searching from fresh angles to avoid companies you already saw…");

    const searchResults = await Promise.all(queries.map(async (query) => {
      try {
        const outcome = await searchWeb(query, { limit: 8 });
        for (const attempt of outcome.attempts) {
          attempts.push(attempt);
          emit({ type: "provider", attempt });
          if (attempt.ok) providersUsed.add(attempt.provider);
        }
        return outcome.results;
      } catch (error) {
        if (error instanceof WebSearchError) {
          lastSearchError = error;
          for (const attempt of error.attempts) {
            attempts.push(attempt);
            emit({ type: "provider", attempt });
          }
          if (error.attempts.some((attempt) => attempt.error === "invalid_api_key")) {
            emitStage("fallback", "A provider key was rejected — switching to the next live-search provider…");
          } else {
            emitStage("fallback", "Primary provider struggled — failing over to the backup provider…");
          }
        }
        return [] as SearchEvidence[];
      }
    }));

    const evidenceByUrl = new Map<string, SearchEvidence>();
    for (const resultSet of searchResults) {
      for (const result of resultSet) evidenceByUrl.set(evidenceUrlKey(result.url), result);
    }
    return evidenceByUrl;
  }

  emitStage("generating", "Preparing the research brief from your resume and filters…");

  const evidenceByUrl = await collectEvidence(0);
  if (evidenceByUrl.size === 0) {
    if (lastSearchError) throw lastSearchError;
    throw new ResearchResultsError();
  }

  const profileContext = {
    headline: input.profile.headline,
    summary: input.profile.summary,
    skills: input.profile.skills,
    roles: input.profile.roles,
    industries: input.profile.industries,
    achievements: input.profile.achievements,
    projects: input.profile.projects,
    location: input.profile.location,
    yearsExperience: input.profile.yearsExperience
  };

  async function synthesize(
    evidence: Map<string, SearchEvidence>,
    alreadySeen: ExcludedCompany[]
  ) {
    emitStage("synthesizing", "Extracting company, funding, founder and hiring details from live evidence…");
    const searchEvidence = [...evidence.values()].map(({ title, url, content }) => ({ title, url, content }));
    const seenNames = alreadySeen.slice(0, 150).map((company) => company.name);
    const promptParts = [
      "You are AppleMail's evidence-first deep company research analyst.",
      "You are researching real companies for a person who may apply or contact them directly, including when no job is advertised.",
      "Use only the supplied live web search results. Do not invent company names, domains, facts, team sizes, funding, investors, founders, hiring status, or technologies. If a fact is not supported by the evidence, return null (or an empty array) for it.",
      "Find as many distinct, real companies as the evidence supports, aiming for at least 10 and up to the requested count. Evidence may come from official company sites, Wellfound, Y Combinator, LinkedIn company pages, TechCrunch/funding coverage, Product Hunt, and job boards. Cite exact URLs copied from the supplied results.",
      "A company must have evidence that it exists and what it builds. Prefer its official website plus a credible independent profile or job-board source when available. Do not treat an unverified directory mention as proof.",
      "When evidence supports it, extract: official company logo URL, funding stage and total raised, named investors, YC batch and YC profile link, Wellfound profile, LinkedIn company page, careers page, remote job-board links, named founders with roles and LinkedIn URLs, and any hiring signal (a specific open role or a careers page that lists roles).",
      "Do not infer funding, YC membership, founder names, or hiring from absence of evidence. Leave those fields null/empty instead. Never fabricate a logo URL or social profile.",
      "Do not require a published job opening for a company to qualify. Hiring evidence helps the user decide whether to apply or make a direct approach; it must not exclude an otherwise relevant company.",
      "Treat only the structured filters below as hard constraints. The written request describes priorities and relevance; do not turn preferences into extra hard filters. Unknown team size is allowed unless a maximum team-size filter is set.",
      "Score fit ONLY from the provided resume profile. Explain the specific, resume-grounded connection between the company's product/engineering work and the candidate's skills, roles and achievements. Be honest — do not inflate scores. Provide 2–4 short matchReasons that each cite a concrete overlap.",
      seenNames.length > 0
        ? `The user has ALREADY SEEN these companies in earlier searches: ${JSON.stringify(seenNames)}. Never return any of them or a near-duplicate (same company with a slightly different name or URL). This search must surface fresh companies only. If the evidence only supports companies from that list, return an empty companies array instead of repeating them.`
        : "This is the user's first search, so any verified company is fine.",
      `Return only valid JSON with this exact shape: ${JSON.stringify({
        companies: [{
          name: "Company name",
          website: "https://company.example",
          description: "What the company builds",
          industry: "Industry",
          location: "Location or empty string",
          teamSize: "integer or null",
          remoteFriendly: "boolean or null",
          fitReason: "Specific evidence-based fit",
          score: "integer from 0 to 100",
          enrichment: {
            logoUrl: "https://… or null",
            fundingStage: "Pre-seed | Seed | Series A | … or null",
            fundingTotal: "e.g. $12M or null",
            investors: ["Named investor"],
            ycBatch: "e.g. W23 or null",
            ycUrl: "https://www.ycombinator.com/companies/… or null",
            wellfoundUrl: "https://wellfound.com/company/… or null",
            linkedinUrl: "https://www.linkedin.com/company/… or null",
            careersUrl: "https://company.example/careers or null",
            jobBoardUrls: ["https://…"],
            founders: [{ name: "Founder name", role: "CEO", linkedinUrl: "https://… or null" }],
            hiringSignals: "One sentence describing a specific hiring signal, or null",
            matchReasons: ["Concrete overlap with the candidate's resume"]
          },
          evidence: [{ title: "Source title", url: "Exact supplied URL", content: "Supporting excerpt" }]
        }]
      })}`,
      `User's research request:\n${input.prompt}`,
      `Hard filters:\n${JSON.stringify(input.filters)}`,
      `Resume profile:\n${JSON.stringify(profileContext)}`,
      `Search results:\n${JSON.stringify(searchEvidence)}`,
      `Return up to ${requestedCount} distinct companies. Do not stop after one or two companies if other distinct companies are supported by the evidence. Rank the strongest fits first. Remember: only companies that are NOT in the already-seen list.`
    ];

    let parsedCompanies: unknown[] | null = null;
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const prompt = attempt === 0
        ? promptParts.join("\n\n")
        : `${promptParts.join("\n\n")}\n\nYour previous reply could not be parsed. Return ONLY one valid JSON object with no markdown, no code fences, no commentary, and no trailing text.`;
      try {
        const response = await getResearchChatModel(input.modelId).invoke(prompt);
        const rawResults = modelResponseSchema.safeParse(parseJsonResponse(extractModelText(response.content)));
        if (rawResults.success) {
          parsedCompanies = rawResults.data.companies;
          break;
        }
        lastError = new ResearchSynthesisError("invalid_json");
      } catch (error) {
        lastError = error;
      }
    }
    if (parsedCompanies === null) {
      throw lastError instanceof ResearchSynthesisError
        ? lastError
        : new ResearchSynthesisError("invalid_json");
    }

    const candidates = parsedCompanies.flatMap((candidate) => {
      const parsed = researchedCompaniesSchema.shape.companies.element.safeParse(candidate);
      return parsed.success ? [parsed.data] : [];
    });
    if (parsedCompanies.length > 0 && candidates.length === 0) {
      throw new ResearchSynthesisError("invalid_results");
    }

    const counters = {
      candidates: candidates.length,
      alreadySeen: 0,
      noVerifiedEvidence: 0,
      teamSizeFilter: 0,
      remoteFilter: 0,
      industryFilter: 0,
      locationFilter: 0
    };
    const allowedEvidence = candidates.map((company) => {
      if (isExcludedCompany(company, alreadySeen)) {
        counters.alreadySeen += 1;
        return null;
      }
      const companyEvidence = company.evidence.flatMap((source) => {
        const found = evidence.get(evidenceUrlKey(source.url));
        return found ? [{ title: found.title, url: found.url, content: found.content }] : [];
      });
      if (companyEvidence.length === 0) {
        counters.noVerifiedEvidence += 1;
        return null;
      }
      if (input.filters.maxTeamSize !== null &&
        (company.teamSize === null || company.teamSize > input.filters.maxTeamSize)) {
        counters.teamSizeFilter += 1;
        return null;
      }
      if (input.filters.remoteFriendly && company.remoteFriendly !== true) {
        counters.remoteFilter += 1;
        return null;
      }
      if (input.filters.industries.length > 0 && !input.filters.industries.some((industry) =>
        `${company.industry} ${company.description}`.toLowerCase().includes(industry.toLowerCase())
      )) {
        counters.industryFilter += 1;
        return null;
      }
      if (input.filters.locations.length > 0 && !input.filters.locations.some((location) =>
        company.location.toLowerCase().includes(location.toLowerCase())
      )) {
        counters.locationFilter += 1;
        return null;
      }
      return {
        ...company,
        enrichment: normalizeEnrichment(company.enrichment),
        evidence: companyEvidence
      };
    }).filter((company): company is NonNullable<typeof company> => company !== null);

    const uniqueCompanies: typeof allowedEvidence = [];
    for (const company of allowedEvidence) {
      const duplicateIndex = uniqueCompanies.findIndex((existing) =>
        companyMatches(company, existing) || sameCompanyName(company, existing)
      );
      if (duplicateIndex === -1) {
        uniqueCompanies.push(company);
      } else if (company.score > uniqueCompanies[duplicateIndex]!.score) {
        uniqueCompanies[duplicateIndex] = company;
      }
    }
    console.info("Company research result validation.", {
      searchSources: evidence.size,
      ...counters,
      passedFilters: allowedEvidence.length,
      uniqueMatches: uniqueCompanies.length
    });
    return uniqueCompanies;
  }

  let companies = await synthesize(
    evidenceByUrl,
    excluded.map(({ name, website }) => ({ name, website }))
  );

  // If the first pass was dominated by already-seen companies, search from
  // fresh angles (Product Hunt, YC, funding coverage, competitor queries) and
  // merge in whatever genuinely new companies the extra evidence supports.
  if (companies.length < input.filters.resultLimit && excluded.length > 0) {
    try {
      const extraEvidence = await collectEvidence(1);
      let addedEvidence = false;
      for (const [key, value] of extraEvidence) {
        if (!evidenceByUrl.has(key)) {
          evidenceByUrl.set(key, value);
          addedEvidence = true;
        }
      }
      if (addedEvidence) {
        const retried = await synthesize(evidenceByUrl, [
          ...excluded.map(({ name, website }) => ({ name, website })),
          ...companies.map(({ name, website }) => ({ name, website }))
        ]);
        for (const company of retried) {
          if (!companies.some((existing) =>
            companyMatches(company, existing) || sameCompanyName(company, existing)
          )) {
            companies.push(company);
          }
        }
      }
    } catch (error) {
      // The refresh pass is a bonus. Keep whatever fresh companies the first
      // pass already found instead of failing the whole search.
      console.warn("Company research refresh pass failed; keeping first-pass results.", error);
    }
  }

  emitStage("enriching", "Calculating resume match scores and assembling company cards…");
  companies = companies.filter((company) => !isExcludedCompany(company, excluded));
  companies.sort((left, right) => right.score - left.score);

  if (companies.length === 0 && excluded.length > 0) {
    throw new ResearchResultsError(
      "Every company this search found has already appeared in your earlier searches. Try a broader prompt, a different industry or location, or search again later for fresh results."
    );
  }

  emitStage("done", "Research complete.");

  return {
    companies: companies.slice(0, input.filters.resultLimit),
    providersUsed: [...providersUsed],
    providerTrace: summarizeProviderTrace(attempts),
    attempts: attempts.length
  };
}

export type ResearchCompaniesResult = Awaited<ReturnType<typeof researchCompanies>>;
