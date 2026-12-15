import { z } from "zod";

export const modelIdSchema = z.enum([
  "openai/gpt-4.1-mini",
  "google/gemini-2.5-flash",
  "google/gemini-3.8-flash",
  "google/gemini-3.6-flash",
  "google/gemini-2.5-flash-lite"
]);

export const resumeLinksSchema = z.object({
  portfolio: z.string().max(300).default(""),
  github: z.string().max(300).default(""),
  linkedin: z.string().max(300).default(""),
  website: z.string().max(300).default(""),
  // Every other profile link a resume may carry — extracted deterministically
  // so signature blocks never silently drop part of the candidate's links.
  twitter: z.string().max(300).default(""),
  facebook: z.string().max(300).default(""),
  instagram: z.string().max(300).default(""),
  youtube: z.string().max(300).default(""),
  blog: z.string().max(300).default(""),
  medium: z.string().max(300).default(""),
  devto: z.string().max(300).default(""),
  dribbble: z.string().max(300).default(""),
  behance: z.string().max(300).default(""),
  codepen: z.string().max(300).default(""),
  stackoverflow: z.string().max(300).default(""),
  kaggle: z.string().max(300).default(""),
  leetcode: z.string().max(300).default("")
});

export const resumeProfileSchema = z.object({
  fullName: z.string().max(120),
  headline: z.string().max(200),
  // Most recent/current job title exactly as stated in the resume
  // (e.g. "Founding Full Stack Engineer"), used for email sign-offs.
  currentRole: z.string().max(160).default(""),
  email: z.string().max(254).default(""),
  phone: z.string().max(40).default(""),
  summary: z.string().max(1200),
  skills: z.array(z.string().max(80)).max(40),
  roles: z.array(z.string().max(120)).max(20),
  industries: z.array(z.string().max(100)).max(20),
  achievements: z.array(z.string().max(400)).max(10).default([]),
  projects: z.array(z.string().max(400)).max(10).default([]),
  location: z.string().max(160),
  yearsExperience: z.number().int().min(0).max(80).nullable(),
  // Optional so resumes saved before this field existed still parse cleanly.
  links: resumeLinksSchema.default({
    portfolio: "", github: "", linkedin: "", website: "", twitter: "", facebook: "", instagram: "",
    youtube: "", blog: "", medium: "", devto: "", dribbble: "", behance: "", codepen: "",
    stackoverflow: "", kaggle: "", leetcode: ""
  })
});

export const researchFiltersSchema = z.object({
  maxTeamSize: z.number().int().min(1).max(100_000).nullable().default(null),
  industries: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
  locations: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
  remoteFriendly: z.boolean().default(false),
  resultLimit: z.number().int().min(10).max(20).default(10)
}).strict();

export const researchRequestSchema = z.object({
  prompt: z.string().trim().min(10).max(3000),
  modelId: modelIdSchema,
  filters: researchFiltersSchema
}).strict();

export const companyLeadStatusSchema = z.enum(["NEW", "WATCHING", "CONTACTED", "DISMISSED"]);

const webUrlSchema = z.string().url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "https:" || protocol === "http:";
}, "Evidence links must use HTTP or HTTPS.");

const evidenceSchema = z.object({
  title: z.string().min(1).max(300),
  url: webUrlSchema,
  content: z.string().max(2400)
});

export const companyFounderSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().max(120).default(""),
  linkedinUrl: webUrlSchema.nullable().default(null)
});

/**
 * Extra, display-only company intelligence. Kept as a JSON blob so research can
 * keep adding fields without another database migration.
 */
export const companyEnrichmentSchema = z.object({
  logoUrl: webUrlSchema.nullable().default(null),
  fundingStage: z.string().max(80).nullable().default(null),
  fundingTotal: z.string().max(80).nullable().default(null),
  investors: z.array(z.string().max(80)).max(12).default([]),
  ycBatch: z.string().max(40).nullable().default(null),
  ycUrl: webUrlSchema.nullable().default(null),
  wellfoundUrl: webUrlSchema.nullable().default(null),
  linkedinUrl: webUrlSchema.nullable().default(null),
  twitterUrl: webUrlSchema.nullable().default(null),
  crunchbaseUrl: webUrlSchema.nullable().default(null),
  careersUrl: webUrlSchema.nullable().default(null),
  jobBoardUrls: z.array(webUrlSchema).max(6).default([]),
  founders: z.array(companyFounderSchema).max(8).default([]),
  foundedYear: z.number().int().min(1800).max(2100).nullable().default(null),
  technologies: z.array(z.string().max(60)).max(12).default([]),
  hiringSignals: z.string().max(400).nullable().default(null),
  matchReasons: z.array(z.string().max(200)).max(6).default([])
});

export const researchedCompanySchema = z.object({
  name: z.string().min(1).max(160).refine(
    (value) => /[a-z0-9]/i.test(value),
    "Company name must contain letters or numbers."
  ),
  website: webUrlSchema,
  description: z.string().min(1).max(1200),
  industry: z.string().max(120),
  location: z.string().max(160),
  teamSize: z.number().int().min(1).max(1_000_000).nullable(),
  remoteFriendly: z.boolean().nullable(),
  fitReason: z.string().min(1).max(1200),
  score: z.number().int().min(0).max(100),
  evidence: z.array(evidenceSchema).min(1).max(5),
  enrichment: companyEnrichmentSchema.optional()
});

export const researchedCompaniesSchema = z.object({
  companies: z.array(researchedCompanySchema).max(30)
});

export type ResumeLinks = z.infer<typeof resumeLinksSchema>;
export type ResumeProfile = z.infer<typeof resumeProfileSchema>;
export type ResearchFilters = z.infer<typeof researchFiltersSchema>;
export type CompanyFounder = z.infer<typeof companyFounderSchema>;
export type CompanyEnrichment = z.infer<typeof companyEnrichmentSchema>;
export type ResearchedCompany = z.infer<typeof researchedCompanySchema>;
