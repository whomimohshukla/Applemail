export type User = {
  id: string;
  email: string;
  name: string;
  providers: string[];
};

export type ResumeLinks = {
  portfolio: string;
  github: string;
  linkedin: string;
  website: string;
};

export type ResumeProfile = {
  fullName: string;
  headline: string;
  currentRole: string;
  email: string;
  phone: string;
  summary: string;
  skills: string[];
  roles: string[];
  industries: string[];
  achievements: string[];
  projects: string[];
  location: string;
  yearsExperience: number | null;
  links: ResumeLinks;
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

export type ResearchFilters = {
  maxTeamSize: number | null;
  industries: string[];
  locations: string[];
  remoteFriendly: boolean;
  resultLimit: number;
};

export type EvidenceSource = {
  title: string;
  url: string;
  content: string;
};

export type CompanyEnrichment = {
  logoUrl?: string | null;
  fundingStage?: string | null;
  fundingTotal?: string | null;
  investors?: string[];
  ycBatch?: string | null;
  ycUrl?: string | null;
  wellfoundUrl?: string | null;
  linkedinUrl?: string | null;
  twitterUrl?: string | null;
  crunchbaseUrl?: string | null;
  careersUrl?: string | null;
  jobBoardUrls?: string[];
  founders?: { name: string; role: string; linkedinUrl: string | null }[];
  foundedYear?: number | null;
  technologies?: string[];
  hiringSignals?: string | null;
  matchReasons?: string[];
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
  enrichment?: CompanyEnrichment | null;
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
  enrichment?: CompanyEnrichment | null;
  leadId: string | null;
  seenBefore: boolean;
  lead: { id: string; status: CompanyLeadStatus } | null;
};

export type ResearchRunSummary = {
  id: string;
  prompt: string;
  filters: ResearchFilters;
  modelId: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  error: string | null;
  createdAt: string;
  companyCount: number;
};

export type ResearchRun = {
  id: string;
  prompt: string;
  filters: ResearchFilters;
  modelId: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  error: string | null;
  createdAt: string;
  companies: ResearchCompany[];
};

export type OutreachContact = {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string | null;
  emails?: string[];
  emailVerified: boolean;
  emailSource: string;
  position: string | null;
  linkedinUrl: string | null;
  phoneNumber: string | null;
  confidence: number | null;
  sourceProvider: string;
  sourceData?: Record<string, unknown> | null;
  emailLocked?: boolean;
  createdAt: string;
};

export type FollowUpRecord = {
  id: string;
  messageId: string;
  subject: string | null;
  body: string | null;
  scheduledFor: string;
  status: "PENDING" | "SCHEDULED" | "SENT" | "CANCELLED" | "SKIPPED";
  sentAt: string | null;
  cancelReason: string | null;
};

export type OutreachMessageRecord = {
  id: string;
  contactId: string;
  subject: string;
  body: string;
  status: string;
  sentAt: string | null;
  createdAt: string;
  contact: { id: string; fullName: string; email: string | null };
  followUps: FollowUpRecord[];
};

export type CompanyDetail = {
  lead: CompanyLead;
  prompt: string;
  modelId: string | null;
  contacts: OutreachContact[];
  messages: OutreachMessageRecord[];
  emailAccount: { email: string; needsRefresh: boolean } | null;
  premium: boolean;
  emailLocked: boolean;
  contactOutConfigured: boolean;
  contactOutSandbox: boolean;
  resumeFileName: string | null;
  resumeHasOriginalFile: boolean;
  warnings?: string[];
  discovered?: number;
  emailsFound?: number;
};

export type EmailDraft = {
  subject: string;
  body: string;
  coverLetter: string;
  followUpSubject: string;
  followUpBody: string;
};

export type QuickPostEvidence = {
  title: string;
  url: string;
  content: string;
};

export type QuickPostAnalysis = {
  person: { fullName: string; position: string; linkedinUrl: string };
  emails: string[];
  primaryEmail: string;
  phone: string;
  company: {
    name: string;
    website: string;
    industry: string;
    description: string;
    location: string;
  };
  hiringRole: string;
  postSummary: string;
  evidence: QuickPostEvidence[];
  warnings: string[];
  modelId: string;
};

export type QuickDraftRequest = {
  personName: string;
  personPosition?: string;
  personLinkedinUrl?: string;
  email: string;
  phone?: string;
  companyName: string;
  website?: string;
  industry?: string;
  description?: string;
  location?: string;
  hiringRole?: string;
  postSummary?: string;
  postText?: string;
  evidence?: QuickPostEvidence[];
  modelId?: string;
};

export type QuickDraftResult = {
  leadId: string;
  contactId: string;
  company: {
    id: string;
    name: string;
    website: string | null;
    industry: string | null;
    description: string | null;
    location: string | null;
  };
  contact: {
    id: string;
    fullName: string;
    position: string | null;
    email: string | null;
    linkedinUrl: string | null;
    phoneNumber: string | null;
  };
  draft: EmailDraft;
  modelId: string;
};

export type CampaignStatus = "DRAFT" | "SCHEDULED" | "RUNNING" | "PAUSED" | "COMPLETED" | "CANCELLED";

export type CampaignCompany = {
  id: string;
  name: string;
  website?: string | null;
  industry?: string | null;
  location?: string | null;
};

export type CampaignMessage = {
  id: string;
  contactId: string;
  campaignId: string | null;
  subject: string;
  body: string;
  status: string;
  sentAt?: string | null;
  createdAt?: string;
  error?: string | null;
  metadata?: {
    includeResume?: boolean;
    resumeFileName?: string | null;
    renderedBody?: string;
    followUp?: { subject?: string; body?: string } | null;
  } | null;
  followUps?: {
    id: string;
    status: string;
    scheduledFor: string;
    sentAt?: string | null;
    subject?: string | null;
    body?: string | null;
  }[];
};

export type Campaign = {
  id: string;
  name: string;
  subject: string;
  templateBody: string;
  status: CampaignStatus;
  includeResume: boolean;
  delayBetweenEmails: number;
  followUpEnabled: boolean;
  followUpDays: number;
  followUpTemplate?: string | null;
  targetCount: number;
  sentCount: number;
  replyCount: number;
  createdAt: string;
  startedAt?: string | null;
  company?: CampaignCompany | null;
  contacts?: {
    id: string;
    status: string;
    sentAt?: string | null;
    contact: {
      id: string;
      fullName: string;
      email: string | null;
      emails?: string[];
      position?: string | null;
      companyLeadId?: string | null;
      companyLead?: CampaignCompany | null;
    };
  }[];
  messages?: CampaignMessage[];
  _count?: { contacts: number; messages: number };
};

export type CampaignStats = {
  targetCount: number;
  sentCount: number;
  pendingCount: number;
  replyCount: number;
  bounceCount: number;
  openRate: number;
  replyRate: number;
};

export type CampaignTemplateDraft = {
  subject: string;
  body: string;
  followUpSubject: string;
  followUpBody: string;
};

export type SentMessage = {
  id: string;
  subject: string;
  body: string;
  status: string;
  sentAt: string;
  bodyIncludesSignature: boolean;
  campaign: { id: string; name: string; status: string } | null;
  resumeAttached: boolean;
  resumeFileName: string | null;
  coverLetterAttached: boolean;
  followUp: {
    status: string;
    scheduledFor: string;
    sentAt: string | null;
    subject: string | null;
    body: string | null;
    cancelReason: string | null;
  } | null;
};

export type SentCompany = {
  id: string;
  name: string;
  website: string | null;
  industry: string | null;
  contacts: {
    id: string;
    fullName: string;
    email: string | null;
    emails: string[];
    position: string | null;
    messages: SentMessage[];
    lastSentAt: string;
  }[];
  messageCount: number;
  lastSentAt: string;
};

export type SentHistory = {
  companies: SentCompany[];
  totals: {
    messages: number;
    companies: number;
    people: number;
    resumes: number;
    replies: number;
  };
};

export type Contact = {
  id: string;
  email: string | null;
  emails?: string[];
  firstName: string;
  lastName: string;
  fullName: string;
  position?: string | null;
  linkedinUrl?: string | null;
  phoneNumber?: string | null;
  confidence: number | null;
  emailVerified: boolean;
  emailSource?: string;
  sourceProvider?: string;
  sourceData?: Record<string, unknown> | null;
  emailLocked?: boolean;
  companyLeadId?: string | null;
  companyLead?: { id: string; name: string; website?: string | null } | null;
  createdAt: string;
};

export type BillingSummary = {
  plan: "FREE" | "PRO";
  planName: string;
  premium: boolean;
  status: "ACTIVE" | "TRIALING" | "PAST_DUE" | "CANCELED";
  currentPeriodEnd: string | null;
  priceUsd: number;
  interval: "month";
  checkoutMode: "razorpay" | "demo";
  benefits: string[];
};

export type EmailAccountStatus = {
  connected: boolean;
  account?: {
    id: string;
    provider: string;
    email: string;
    isActive: boolean;
    needsRefresh?: boolean;
    createdAt: string;
  };
  oauth?: { clientId: string | null; redirectUri: string };
};
