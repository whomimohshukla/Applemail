/**
 * Contacts API Client
 * All contact-related API calls
 */

const API_BASE = '/api/v1';

export interface Contact {
  id: string;
  email: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  position?: string;
  linkedinUrl?: string;
  phoneNumber?: string;
  confidence: number | null;
  emailVerified: boolean;
  emailSource?: string;
  sourceProvider?: string;
  sourceData?: Record<string, unknown> | null;
  emailLocked?: boolean;
  companyLeadId?: string;
  companyLead?: {
    id: string;
    name: string;
    website?: string;
  };
  createdAt: string;
}

export interface EnrichContactRequest {
  linkedinUrl?: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  companyDomain?: string;
  companyLeadId?: string;
}

export interface EnrichContactResponse {
  success: boolean;
  contact: Contact;
  creditsUsed: number;
  isNew: boolean;
}

export interface ApiCredit {
  totalCredits: number;
  ownCredits: number;
  sharedCredits: number;
}

export async function enrichContact(data: EnrichContactRequest): Promise<EnrichContactResponse> {
  const response = await fetch(`${API_BASE}/contacts/enrich`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to enrich contact');
  }

  return response.json();
}

export async function enrichCompanyContacts(data: {
  companyLeadId: string;
  companyDomain: string;
  targetRoles?: string[];
  maxContacts?: number;
}): Promise<{
  success: boolean;
  contacts: Contact[];
  totalCreditsUsed: number;
  newContactsCount: number;
}> {
  const response = await fetch(`${API_BASE}/contacts/enrich-company`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to enrich company contacts');
  }

  return response.json();
}

export async function getContacts(filters?: {
  companyLeadId?: string;
  email?: string;
  position?: string;
}): Promise<{ contacts: Contact[] }> {
  const params = new URLSearchParams();
  if (filters?.companyLeadId) params.append('companyLeadId', filters.companyLeadId);
  if (filters?.email) params.append('email', filters.email);
  if (filters?.position) params.append('position', filters.position);

  const response = await fetch(`${API_BASE}/contacts/search?${params}`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to fetch contacts');
  }

  return response.json();
}

export async function getCompanyContacts(companyLeadId: string): Promise<{ contacts: Contact[] }> {
  const response = await fetch(`${API_BASE}/contacts/company/${companyLeadId}`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to fetch company contacts');
  }

  return response.json();
}

export async function getApiCredits(): Promise<ApiCredit> {
  const response = await fetch(`${API_BASE}/contacts/credits/balance`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to fetch API credits');
  }

  return response.json();
}

export async function addApiKey(data: {
  provider: string;
  apiKey: string;
  credits: number;
  isShared?: boolean;
  sharePercentage?: number;
}): Promise<{ success: boolean }> {
  const response = await fetch(`${API_BASE}/contacts/credits/add-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to add API key');
  }

  return response.json();
}
