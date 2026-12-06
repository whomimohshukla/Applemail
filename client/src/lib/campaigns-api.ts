/**
 * Campaigns API Client
 * All campaign-related API calls
 */

const API_BASE = '/api/v1';

export interface Campaign {
  id: string;
  name: string;
  subject: string;
  templateBody: string;
  status: 'DRAFT' | 'SCHEDULED' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
  includeResume: boolean;
  delayBetweenEmails: number;
  followUpEnabled: boolean;
  followUpDays: number;
  followUpTemplate?: string;
  targetCount: number;
  sentCount: number;
  replyCount: number;
  createdAt: string;
  startedAt?: string;
  contacts?: Array<{
    id: string;
    status: string;
    contact: {
      id: string;
      fullName: string;
      email: string;
    };
  }>;
}

export interface CampaignStats {
  totalContacts: number;
  sent: number;
  bounced: number;
  replied: number;
  pending: number;
}

export interface CreateCampaignRequest {
  name: string;
  subject: string;
  templateBody: string;
  includeResume?: boolean;
  delayBetweenEmails?: number;
  followUpEnabled?: boolean;
  followUpDays?: number;
  followUpTemplate?: string;
  contactIds: string[];
}

export async function createCampaign(data: CreateCampaignRequest): Promise<{ success: boolean; campaign: Campaign }> {
  const response = await fetch(`${API_BASE}/campaigns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to create campaign');
  }

  return response.json();
}

export async function getCampaigns(status?: string): Promise<{ campaigns: Campaign[] }> {
  const params = status ? `?status=${status}` : '';
  const response = await fetch(`${API_BASE}/campaigns${params}`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to fetch campaigns');
  }

  return response.json();
}

export async function getCampaign(campaignId: string): Promise<{ campaign: Campaign; stats: CampaignStats }> {
  const response = await fetch(`${API_BASE}/campaigns/${campaignId}`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to fetch campaign');
  }

  return response.json();
}

export async function startCampaign(campaignId: string): Promise<{ success: boolean; campaign: Campaign }> {
  const response = await fetch(`${API_BASE}/campaigns/${campaignId}/start`, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to start campaign');
  }

  return response.json();
}

export async function pauseCampaign(campaignId: string): Promise<{ success: boolean; campaign: Campaign }> {
  const response = await fetch(`${API_BASE}/campaigns/${campaignId}/pause`, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to pause campaign');
  }

  return response.json();
}

export async function cancelCampaign(campaignId: string): Promise<{ success: boolean }> {
  const response = await fetch(`${API_BASE}/campaigns/${campaignId}/cancel`, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to cancel campaign');
  }

  return response.json();
}

export async function getCampaignStats(campaignId: string): Promise<CampaignStats> {
  const response = await fetch(`${API_BASE}/campaigns/${campaignId}/stats`, {
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to fetch campaign stats');
  }

  return response.json();
}

export async function deleteCampaign(campaignId: string): Promise<{ success: boolean }> {
  const response = await fetch(`${API_BASE}/campaigns/${campaignId}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to delete campaign');
  }

  return response.json();
}
