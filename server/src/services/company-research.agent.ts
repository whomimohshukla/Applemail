import { z } from "zod";
import { env } from "../config/env.js";
import { getResearchChatModel } from "./resume.service.js";
import {
  researchedCompaniesSchema,
  type ResearchFilters,
  type ResumeProfile
} from "./research.schemas.js";
import { companyMatches } from "./company-identity.service.js";

const tavilyResponseSchema = z.object({
  results: z.array(z.object({
    title: z.string(),
    url: z.string().url(),
    content: z.string()
  })).default([])
});

const modelResponseSchema = z.object({
  companies: z.array(z.unknown()).max(30)
});

export type SearchEvidence = z.infer<typeof tavilyResponseSchema>["results"][number];

export class TavilySearchError extends Error {
  constructor(
    readonly category: "invalid_api_key" | "rate_limited" | "provider_unavailable" | "network_error" | "invalid_response"
  ) {
    super("Tavily web search failed.");
    this.name = "TavilySearchError";
  }
}

export class ResearchSynthesisError extends Error {
  constructor(readonly category: "invalid_json" | "invalid_results") {
    super("The AI returned an invalid company research response.");
    this.name = "ResearchSynthesisError";
  }
}

export class ResearchResultsError extends Error {
  constructor() {
    super("Web search returned no results. Broaden the industries or locations and try again.");
    this.name = "ResearchResultsError";
  }
}

export function getTavilyErrorMessage(error: TavilySearchError) {
  switch (error.category) {
    case "invalid_api_key":
      return "Tavily rejected TAVILY_API_KEY. Replace it in server/.env with a valid key, then restart the API.";
    case "rate_limited":
      return "Tavily rate-limited the search or the account has reached its quota. Check the Tavily account and try again later.";
    case "provider_unavailable":
      return "Tavily web search is temporarily unavailable. Try again later.";
    case "network_error":
      return "AppleMail could not reach Tavily. Check your internet connection and try again.";
    case "invalid_response":
      return "Tavily returned an unexpected response. Check the Tavily service status and retry.";
  }
}

export function getResearchSynthesisErrorMessage(error: ResearchSynthesisError) {
  if (error.category === "invalid_json") {
    return "The selected AI model returned an unreadable response. Retry the search or choose another model.";
  }
  return "The selected AI model returned company results that did not match the required format. Retry the search or choose another model.";
}

export async function searchTavily(query: string): Promise<SearchEvidence[]> {
  if (!env.TAVILY_API_KEY) {
    throw new Error("Company search is not configured. Add TAVILY_API_KEY to server/.env.");
  }
  let response: Response;
  try {
    response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: env.TAVILY_API_KEY,
        query,
        search_depth: "advanced",
        max_results: 8,
        include_answer: false,
        include_raw_content: false
      }),
      signal: AbortSignal.timeout(15_000)
    });
  } catch {
    throw new TavilySearchError("network_error");
  }
  if (response.status === 401 || response.status === 403) {
    throw new TavilySearchError("invalid_api_key");
  }
  if (response.status === 429) {
    throw new TavilySearchError("rate_limited");
  }
  if (response.status >= 500) {
    throw new TavilySearchError("provider_unavailable");
  }
  if (!response.ok) {
    throw new TavilySearchError("invalid_response");
  }

  try {
    const result = tavilyResponseSchema.parse(await response.json());
    return result.results.filter((item) => {
      const url = new URL(item.url);
      return url.protocol === "https:" || url.protocol === "http:";
    }).map((item) => ({
      title: item.title.slice(0, 300),
      url: new URL(item.url).href,
      content: item.content.slice(0, 2_400)
    }));
  } catch (error) {
    if (error instanceof TavilySearchError) throw error;
    throw new TavilySearchError("invalid_response");
  }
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

function buildSearchQueries(input: {
  profile: ResumeProfile;
  prompt: string;
  filters: ResearchFilters;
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
  const queries = [
    `${input.prompt} ${skillFocus} real product companies ${locationFocus}`,
    `${industryFocus} product startups early stage companies ${locationFocus}`,
    `site:wellfound.com/company ${industryFocus} startup ${locationFocus}`,
    `site:wellfound.com/jobs ${skillFocus} ${industryFocus} ${locationFocus}`,
    `(site:jobs.ashbyhq.com OR site:boards.greenhouse.io OR site:jobs.lever.co) ${skillFocus} ${industryFocus} ${locationFocus}`,
    `${industryFocus} startup company careers open roles ${skillFocus} ${locationFocus}`
  ].map((query) => sanitizeSearchQuery(query, input.profile));
  return [...new Set(queries.map((query) => query.toLowerCase()))]
    .map((query) => queries.find((candidate) => candidate.toLowerCase() === query)!)
    .slice(0, 6);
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

export async function researchCompanies(input: {
  profile: ResumeProfile;
  prompt: string;
  filters: ResearchFilters;
  modelId: string;
}) {
  if (!env.TAVILY_API_KEY) {
    throw new Error("Company search is not configured. Add TAVILY_API_KEY to server/.env.");
  }

  const queries = buildSearchQueries(input);
  const searchResults = await Promise.all(queries.map((query) => searchTavily(query)));
  const evidenceByUrl = new Map<string, SearchEvidence>();
  for (const resultSet of searchResults) {
    for (const result of resultSet) evidenceByUrl.set(evidenceUrlKey(result.url), result);
  }
  if (evidenceByUrl.size === 0) {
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
  const searchEvidence = [...evidenceByUrl.values()].map(({ title, url, content }) => ({ title, url, content }));
  const response = await getResearchChatModel(input.modelId).invoke([
    "You are AppleMail's evidence-first company research analyst.",
    "You are researching real companies for a person who may apply or contact them directly, including when no job is advertised.",
    "Use only the supplied web search results. Do not invent company names, domains, facts, team sizes, hiring status, or technologies.",
    "Find as many distinct, real companies as the evidence supports, aiming for at least 10 and up to the requested count. Search evidence may come from company sites, Wellfound, and job boards; cite exact URLs copied from the supplied results.",
    "A company must have evidence that it exists and what it builds. Prefer its official website plus a credible independent profile or job-board source when available. Do not treat an unverified directory mention as proof.",
    "If a supplied result shows a specific job opening or careers listing, include that source in the company's evidence. If a source explicitly says there are no open roles, include that source too. Do not infer hiring status from search-result absence; the UI will label missing hiring evidence as unverified.",
    "Do not require a published job opening for a company to qualify. Hiring evidence helps the user decide whether to apply or make a direct approach; it must not exclude an otherwise relevant company.",
    "Treat only the structured filters below as hard constraints. The written request describes priorities and relevance; do not turn preferences into extra hard filters. Unknown team size is allowed unless a maximum team-size filter is set.",
    "Estimate fit only from the provided resume profile and explain the specific product or engineering connection. Do not include personal contact information.",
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
        evidence: [{ title: "Source title", url: "Exact supplied URL", content: "Supporting excerpt" }]
      }]
    })}`,
    `User's research request:\n${input.prompt}`,
    `Hard filters:\n${JSON.stringify(input.filters)}`,
    `Resume profile:\n${JSON.stringify(profileContext)}`,
    `Search results:\n${JSON.stringify(searchEvidence)}`,
    `Return up to ${input.filters.resultLimit} distinct companies, aiming to return at least 10. Do not stop after one or two companies if other distinct companies are supported by the evidence. Rank the strongest fits first.`
  ].join("\n\n"));

  const rawResults = modelResponseSchema.safeParse(parseJsonResponse(extractModelText(response.content)));
  if (!rawResults.success) {
    throw new ResearchSynthesisError("invalid_results");
  }
  const candidates = rawResults.data.companies.flatMap((candidate) => {
    const parsed = researchedCompaniesSchema.shape.companies.element.safeParse(candidate);
    return parsed.success ? [parsed.data] : [];
  });
  if (rawResults.data.companies.length > 0 && candidates.length === 0) {
    throw new ResearchSynthesisError("invalid_results");
  }

  const counters = {
    candidates: candidates.length,
    noVerifiedEvidence: 0,
    teamSizeFilter: 0,
    remoteFilter: 0,
    industryFilter: 0,
    locationFilter: 0
  };
  const allowedEvidence = candidates.map((company) => {
    const evidence = company.evidence.flatMap((source) => {
      const found = evidenceByUrl.get(evidenceUrlKey(source.url));
      return found ? [{ title: found.title, url: found.url, content: found.content }] : [];
    });
    if (evidence.length === 0) {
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
    return { ...company, evidence };
  }).filter((company): company is NonNullable<typeof company> => company !== null);

  const uniqueCompanies: typeof allowedEvidence = [];
  for (const company of allowedEvidence) {
    const duplicateIndex = uniqueCompanies.findIndex((existing) => companyMatches(company, existing));
    if (duplicateIndex === -1) {
      uniqueCompanies.push(company);
    } else if (company.score > uniqueCompanies[duplicateIndex]!.score) {
      uniqueCompanies[duplicateIndex] = company;
    }
  }
  console.info("Company research result validation.", {
    searchSources: evidenceByUrl.size,
    ...counters,
    passedFilters: allowedEvidence.length,
    uniqueMatches: uniqueCompanies.length
  });
  return uniqueCompanies.slice(0, input.filters.resultLimit);
}
