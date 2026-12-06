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

export async function getEmailAccount(): Promise<{ connected: boolean; account?: EmailAccount }> {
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

export async function setApiKey(data: { apiKey: string }): Promise<{ success: boolean; message: string }> {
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
