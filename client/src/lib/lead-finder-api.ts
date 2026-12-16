import { request } from "./api.js";

export type LeadFinderPerson = {
  fullName: string;
  position: string;
  company: string;
  linkedinUrl: string | null;
  location: string;
  evidenceUrl: string;
  reason: string;
  fitScore: number;
  fitLabel: string;
  isBestMatch: boolean;
  isTarget: boolean;
};

export type LeadFinderCompany = {
  name: string;
  website: string | null;
  domain: string | null;
  linkedinUrl: string | null;
  industry: string;
  description: string;
  location: string;
  teamSize: number | null;
  evidence: Array<{ title: string; url: string; content: string }>;
};

export type LeadFinderResult = {
  query: string;
  inputType: "person" | "company";
  company: LeadFinderCompany;
  people: LeadFinderPerson[];
  warnings: string[];
  modelId: string;
  premium: boolean;
};

export type LeadFinderSavedContact = {
  id: string;
  fullName: string;
  position: string;
  linkedinUrl: string | null;
  email: string | null;
  emails: string[];
  phoneNumber: string | null;
  emailVerified: boolean;
  location: string | null;
};

export type LeadFinderSaveResponse = {
  leadId: string;
  company: {
    id: string;
    name: string;
    website: string | null;
    industry: string | null;
    description: string | null;
    location: string | null;
  };
  contacts: LeadFinderSavedContact[];
  emailsFound: number;
  warnings: string[];
};

export type LeadFinderSavePayload = {
  query?: string;
  company: {
    name: string;
    website?: string | null;
    domain?: string | null;
    linkedinUrl?: string | null;
    industry?: string;
    description?: string;
    location?: string;
    teamSize?: number | null;
    evidence?: LeadFinderCompany["evidence"];
  };
  people: Array<{
    fullName: string;
    position?: string;
    company?: string;
    linkedinUrl?: string | null;
    location?: string;
    evidenceUrl: string;
    reason?: string;
    fitScore?: number;
  }>;
};

export function discoverLeadFinder(input: string, modelId?: string) {
  return request<{ result: LeadFinderResult }>("/research/lead-finder/discover", {
    method: "POST",
    body: JSON.stringify({
      input,
      ...(modelId ? { modelId } : {})
    })
  });
}

export function saveLeadFinderPeople(payload: LeadFinderSavePayload) {
  return request<LeadFinderSaveResponse>("/research/lead-finder/save", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}
