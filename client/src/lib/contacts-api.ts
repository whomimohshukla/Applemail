/**
 * Contacts API Client
 * All contact-related API calls
 */

const API_BASE = '/api/v1';

export interface Contact {
  id: string;
  email: string | null;
  emails?: string[];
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

/**
 * Choose which saved address becomes the sending address for a contact.
 * All send jobs use `contact.email`, so this is the only call needed to move
 * an already-saved address into the To field.
 */
export async function setPrimaryEmail(
  contactId: string,
  email: string
): Promise<{ contact: Contact }> {
  const response = await fetch(
    `${API_BASE}/contacts/${encodeURIComponent(contactId)}/primary-email`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email })
    }
  );

  if (!response.ok) {
    const error = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(error?.error || 'Could not change the sending email.');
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

export interface ContactsStats {
  total: number;
  verified: number;
  ready: number;
  companies: number;
}

export interface ContactsPageResult {
  contacts: Contact[];
  total: number;
  page: number;
  limit: number;
  pageCount: number;
  stats: ContactsStats;
}

export async function getContacts(filters?: {
  companyLeadId?: string;
  email?: string;
  position?: string;
  /** Free-text search across name, role, company, and (paid) email. */
  q?: string;
  /** Status filter matching the Contacts directory pills. */
  filter?: 'ALL' | 'VERIFIED' | 'READY' | 'MISSING';
  page?: number;
  limit?: number;
}): Promise<{ contacts: Contact[] } & Partial<ContactsPageResult>> {
  const params = new URLSearchParams();
  if (filters?.companyLeadId) params.append('companyLeadId', filters.companyLeadId);
  if (filters?.email) params.append('email', filters.email);
  if (filters?.position) params.append('position', filters.position);
  if (filters?.q) params.append('q', filters.q);
  if (filters?.filter && filters.filter !== 'ALL') params.append('filter', filters.filter);
  if (filters?.page !== undefined) params.append('page', String(filters.page));
  if (filters?.limit !== undefined) params.append('limit', String(filters.limit));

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
