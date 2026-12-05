export type ResumeProfile = {
  fullName: string;
  headline: string;
  summary: string;
  skills: string[];
  roles: string[];
  industries: string[];
  achievements: string[];
  projects: string[];
  location: string;
  yearsExperience: number | null;
};

export type ResumeRecord = {
  fileName: string;
  profile: ResumeProfile;
  suggestedPrompt: string;
  updatedAt: string;
};

export type ResearchModel = {
  id: string;
  label: string;
  provider: string;
};

export type EvidenceSource = {
  title: string;
  url: string;
  content: string;
};

export type CompanyLeadStatus = "NEW" | "WATCHING" | "CONTACTED" | "DISMISSED";

export type CompanyLead = {
  id: string;
  name: string;
  website: string | null;
  description: string | null;
  industry: string | null;
  location: string | null;
  teamSize: number | null;
  remoteFriendly: boolean | null;
  fitReason: string | null;
  score: number | null;
  evidence: EvidenceSource[] | null;
  status: CompanyLeadStatus;
  timesFound: number;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type ResearchCompany = {
  id: string;
  name: string;
  website: string;
  description: string;
  industry: string;
  location: string;
  teamSize: number | null;
  remoteFriendly: boolean | null;
  fitReason: string;
  score: number;
  evidence: EvidenceSource[];
  leadId: string | null;
  seenBefore: boolean;
  lead: { id: string; status: CompanyLeadStatus } | null;
};

export type ResearchRun = {
  id: string;
  prompt: string;
  filters: {
    maxTeamSize: number | null;
    industries: string[];
    locations: string[];
    remoteFriendly: boolean;
    resultLimit: number;
  };
  modelId: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  error: string | null;
  createdAt: string;
  companies: ResearchCompany[];
};

export type ResearchRunSummary = Omit<ResearchRun, "companies"> & {
  companyCount: number;
};
