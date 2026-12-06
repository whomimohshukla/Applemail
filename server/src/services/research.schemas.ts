import { z } from "zod";

export const modelIdSchema = z.enum([
  "openai/gpt-4.1-mini",
  "google/gemini-2.5-flash"
]);

export const resumeProfileSchema = z.object({
  fullName: z.string().max(120),
  headline: z.string().max(200),
  summary: z.string().max(1200),
  skills: z.array(z.string().max(80)).max(40),
  roles: z.array(z.string().max(120)).max(20),
  industries: z.array(z.string().max(100)).max(20),
  achievements: z.array(z.string().max(400)).max(10).default([]),
  projects: z.array(z.string().max(400)).max(10).default([]),
  location: z.string().max(160),
  yearsExperience: z.number().int().min(0).max(80).nullable()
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
  evidence: z.array(evidenceSchema).min(1).max(5)
});

export const researchedCompaniesSchema = z.object({
  companies: z.array(researchedCompanySchema).max(30)
});

export type ResumeProfile = z.infer<typeof resumeProfileSchema>;
export type ResearchFilters = z.infer<typeof researchFiltersSchema>;
export type ResearchedCompany = z.infer<typeof researchedCompanySchema>;
