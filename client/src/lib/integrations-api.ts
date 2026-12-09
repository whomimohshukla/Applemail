/**
 * Integrations API Client
 * Gmail and other integrations
 */

const API_BASE = '/api/v1';

export interface EmailAccount {
  id: string;
  provider: string;
  email: string;
  isActive: boolean;
  needsRefresh?: boolean;
  createdAt: string;
}

export interface GmailOAuthConfig {
  clientId: string | null;
  redirectUri: string;
}

export async function getGmailAuthUrl(returnTo?: string): Promise<{ success: boolean; authUrl: string }> {
  const url = new URL(`${API_BASE}/integrations/gmail/auth`, window.location.origin);
  if (returnTo) url.searchParams.set('returnTo', returnTo);
  const response = await fetch(url.toString(), {
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to get Gmail auth URL');
  }

  return response.json();
}

export async function getEmailAccount(): Promise<{ connected: boolean; account?: EmailAccount; oauth?: GmailOAuthConfig }> {
  const response = await fetch(`${API_BASE}/integrations/email`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to fetch email account');
  }

  return response.json();
}

export async function disconnectEmail(): Promise<{ success: boolean }> {
  const response = await fetch(`${API_BASE}/integrations/email/disconnect`, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to disconnect email');
  }

  return response.json();
}

export async function refreshEmailTokens(): Promise<{ success: boolean }> {
  const response = await fetch(`${API_BASE}/integrations/email/refresh`, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to refresh tokens');
  }

  return response.json();
}

// ContactOut API Key Management
export async function getApiKey(): Promise<{ apiKey: string | null }> {
  const response = await fetch(`${API_BASE}/integrations/contactout/key`, {
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to fetch API key');
  }

  return response.json();
}

export async function setApiKey(data: { apiKey: string }): Promise<{ success: boolean; message: string; sandbox?: boolean }> {
  const response = await fetch(`${API_BASE}/integrations/contactout/key`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to save API key');
  }

  return response.json();
}

export type ContactOutTestAction =
  | "usage"
  | "company"
  | "linkedin"
  | "people"
  | "decision-makers"
  | "contact"
  | "verify";

export interface ContactOutTestInput {
  action: ContactOutTestAction;
  domain?: string;
  companyName?: string;
  companyDomain?: string;
  jobTitles?: string[];
  location?: string;
  linkedinUrl?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  pageSize?: number;
}

export interface ContactOutTestResult {
  action: ContactOutTestAction;
  request: {
    method: string;
    path: string;
    query?: Record<string, string>;
    body?: Record<string, unknown>;
  };
  httpStatus: number;
  sandbox: boolean;
  ok: boolean;
  message: string | null;
  normalized: unknown;
  normalizedError: string | null;
  raw: unknown;
}

export async function testContactOut(input: ContactOutTestInput): Promise<ContactOutTestResult> {
  const response = await fetch(`${API_BASE}/integrations/contactout/test`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null) as { error?: string; code?: string } | null;
    throw new Error(error?.error || 'ContactOut test failed');
  }

  return response.json();
}
