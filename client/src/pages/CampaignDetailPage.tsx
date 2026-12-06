import { useState, useEffect } from 'react';
import { 
  getCampaign, 
  startCampaign, 
  pauseCampaign, 
  deleteCampaign,
  type Campaign,
  type CampaignStats 
} from '../lib/campaigns-api';
import { SiteHeader } from '../components/SiteHeader';

export default function CampaignDetailPage({ 
  campaignId, 
  navigate 
}: { 
  campaignId: string;
  navigate: (path: string) => void;
}) {
  
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [stats, setStats] = useState<CampaignStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    if (campaignId) {
      loadCampaign();
    }
  }, [campaignId]);

  async function loadCampaign() {
    if (!campaignId) return;
    
    try {
      const result = await getCampaign(campaignId);
      setCampaign(result.campaign);
      setStats(result.stats);
    } catch (error) {
      console.error('Failed to load campaign:', error);
      alert('Campaign not found');
      navigate('/campaigns');
    } finally {
      setLoading(false);
    }
  }

  async function handleStart() {
    if (!campaignId || !campaign) return;
    
    if (!confirm('Start this campaign? Emails will be sent automatically.')) return;
    
    setActionLoading(true);
    try {
      const result = await startCampaign(campaignId);
      setCampaign(result.campaign);
      alert('Campaign started!');
    } catch (error: any) {
      alert(error.message || 'Failed to start campaign');
    } finally {
      setActionLoading(false);
    }
  }

  async function handlePause() {
    if (!campaignId || !campaign) return;
    
    setActionLoading(true);
    try {
      const result = await pauseCampaign(campaignId);
      setCampaign(result.campaign);
      alert('Campaign paused');
    } catch (error: any) {
      alert(error.message || 'Failed to pause campaign');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleDelete() {
    if (!campaignId) return;
    
    if (!confirm('Delete this campaign? This cannot be undone.')) return;
    
    setActionLoading(true);
    try {
      await deleteCampaign(campaignId);
      alert('Campaign deleted');
      navigate('/campaigns');
    } catch (error: any) {
      alert(error.message || 'Failed to delete campaign');
      setActionLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#faf9f7]">
        <SiteHeader signedIn />
        <div className="flex items-center justify-center py-20">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-neutral-300 border-t-neutral-600 rounded-full animate-spin mx-auto"></div>
            <p className="mt-4 text-neutral-600">Loading campaign...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="min-h-screen bg-[#faf9f7]">
        <SiteHeader signedIn />
        <div className="max-w-6xl mx-auto px-6 py-16 text-center">
          <h1 className="text-2xl font-semibold text-neutral-900">Campaign not found</h1>
          <button
            onClick={() => navigate('/campaigns')}
            className="mt-6 px-4 py-2 bg-neutral-800 text-white rounded-lg hover:bg-neutral-700"
          >
            Back to Campaigns
          </button>
        </div>
      </div>
    );
  }

  const statusColors: Record<Campaign['status'], string> = {
    DRAFT: 'bg-neutral-100 text-neutral-700',
    SCHEDULED: 'bg-neutral-200 text-neutral-700',
    RUNNING: 'bg-neutral-100 text-neutral-700',
    PAUSED: 'bg-neutral-200 text-neutral-700',
    COMPLETED: 'bg-neutral-100 text-neutral-600',
    CANCELLED: 'bg-neutral-100 text-neutral-500'
  };

  return (
    <div className="min-h-screen bg-[#faf9f7]">
      <SiteHeader signedIn />
      
      <div className="max-w-6xl mx-auto px-6 py-16 max-md:py-10">
        {/* Header */}
        <div className="mb-8">
          <button
            onClick={() => navigate('/campaigns')}
            className="text-sm text-neutral-600 hover:text-neutral-900 mb-4 inline-flex items-center gap-1"
          >
            ← Back to Campaigns
          </button>
          
          <div className="flex items-start justify-between gap-4 max-md:flex-col">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <h1 className="font-display text-4xl font-semibold tracking-[-.06em]">{campaign.name}</h1>
                <span className={`px-3 py-1 rounded-full text-xs font-medium ${statusColors[campaign.status]}`}>
                  {campaign.status}
                </span>
              </div>
              <p className="text-neutral-600">
                Created {new Date(campaign.createdAt).toLocaleDateString()}
              </p>
            </div>
            
            <div className="flex gap-2">
              {campaign.status === 'DRAFT' && (
                <button
                  onClick={handleStart}
                  disabled={actionLoading}
                  className="inline-flex min-h-10 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {actionLoading ? 'Starting...' : 'Start Campaign'}
                </button>
              )}
              
              {campaign.status === 'RUNNING' && (
                <button
                  onClick={handlePause}
                  disabled={actionLoading}
                  className="inline-flex min-h-10 items-center rounded-xl border border-neutral-200 bg-white px-4 text-sm font-semibold text-neutral-700 shadow-sm transition hover:bg-neutral-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {actionLoading ? 'Pausing...' : 'Pause Campaign'}
                </button>
              )}
              
              {campaign.status === 'PAUSED' && (
                <button
                  onClick={handleStart}
                  disabled={actionLoading}
                  className="inline-flex min-h-10 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {actionLoading ? 'Resuming...' : 'Resume Campaign'}
                </button>
              )}
              
              <button
                onClick={handleDelete}
                disabled={actionLoading}
                className="inline-flex min-h-10 items-center rounded-xl border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Delete
              </button>
            </div>
          </div>
        </div>

        {/* Stats */}
        {stats && (
          <div className="grid grid-cols-5 gap-4 mb-8 max-md:grid-cols-2">
            <div className="bg-white border border-neutral-200 rounded-lg p-5 shadow-sm">
              <div className="text-3xl font-display font-semibold text-neutral-900">{stats.totalContacts}</div>
              <div className="text-sm text-neutral-600 mt-1">Total Contacts</div>
            </div>
            <div className="bg-white border border-neutral-200 rounded-lg p-5 shadow-sm">
              <div className="text-3xl font-display font-semibold text-neutral-900">{stats.sent}</div>
              <div className="text-sm text-neutral-600 mt-1">Sent</div>
            </div>
            <div className="bg-white border border-neutral-200 rounded-lg p-5 shadow-sm">
              <div className="text-3xl font-display font-semibold text-neutral-900">{stats.bounced}</div>
              <div className="text-sm text-neutral-600 mt-1">Bounced</div>
            </div>
            <div className="bg-white border border-neutral-200 rounded-lg p-5 shadow-sm">
              <div className="text-3xl font-display font-semibold text-neutral-900">{stats.replied}</div>
              <div className="text-sm text-neutral-600 mt-1">Replied</div>
            </div>
            <div className="bg-white border border-neutral-200 rounded-lg p-5 shadow-sm">
              <div className="text-3xl font-display font-semibold text-neutral-900">{stats.totalContacts > 0 ? Math.round((stats.replied / stats.totalContacts) * 100) : 0}</div>
              <div className="text-sm text-neutral-600 mt-1">Reply Rate</div>
            </div>
          </div>
        )}

        {/* Campaign Details */}
        <div className="grid gap-6">
          {/* Email Template */}
          <div className="bg-white border border-neutral-200 rounded-lg p-7 shadow-sm">
            <h2 className="font-display text-lg font-semibold tracking-tight mb-4">Email Template</h2>
            <div className="mb-4">
              <div className="text-sm font-medium text-neutral-700 mb-2">Subject:</div>
              <div className="px-4 py-3 bg-neutral-50 rounded-lg text-sm">{campaign.subject}</div>
            </div>
            <div>
              <div className="text-sm font-medium text-neutral-700 mb-2">Body:</div>
              <div className="px-4 py-3 bg-neutral-50 rounded-lg text-sm whitespace-pre-wrap font-mono">
                {campaign.templateBody}
              </div>
            </div>
          </div>

          {/* Settings */}
          <div className="bg-white border border-neutral-200 rounded-lg p-7 shadow-sm">
            <h2 className="font-display text-lg font-semibold tracking-tight mb-4">Settings</h2>
            <div className="grid gap-3 text-sm">
              <div className="flex justify-between">
                <span className="text-neutral-600">Include Resume:</span>
                <span className="font-medium">{campaign.includeResume ? 'Yes' : 'No'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Delay Between Emails:</span>
                <span className="font-medium">{campaign.delayBetweenEmails}s</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Follow-ups Enabled:</span>
                <span className="font-medium">{campaign.followUpEnabled ? 'Yes' : 'No'}</span>
              </div>
              {campaign.followUpEnabled && (
                <>
                  <div className="flex justify-between">
                    <span className="text-neutral-600">Follow-up After:</span>
                    <span className="font-medium">{campaign.followUpDays} days</span>
                  </div>
                  {campaign.followUpTemplate && (
                    <div className="mt-3">
                      <div className="text-neutral-700 font-medium mb-2">Follow-up Template:</div>
                      <div className="px-4 py-3 bg-neutral-50 rounded-lg whitespace-pre-wrap font-mono text-xs">
                        {campaign.followUpTemplate}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Contacts */}
          <div className="bg-white border border-neutral-200 rounded-lg p-7 shadow-sm">
            <h2 className="font-display text-lg font-semibold tracking-tight mb-4">
              Contacts ({campaign.contacts?.length || 0})
            </h2>
            {campaign.contacts && campaign.contacts.length > 0 ? (
              <div className="space-y-2">
                {campaign.contacts.map((cc) => (
                  <div key={cc.id} className="flex items-center justify-between p-3 bg-neutral-50 rounded-lg">
                    <div>
                      <div className="font-medium text-sm">{cc.contact.fullName}</div>
                      <div className="text-xs text-neutral-600">{cc.contact.email}</div>
                    </div>
                    <span className={`px-2 py-1 rounded text-xs font-medium ${
                      cc.status === 'SENT' ? 'bg-neutral-100 text-neutral-700' :
                      cc.status === 'BOUNCED' ? 'bg-neutral-200 text-neutral-500' :
                      cc.status === 'REPLIED' ? 'bg-neutral-200 text-neutral-700' :
                      'bg-neutral-100 text-neutral-600'
                    }`}>
                      {cc.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-neutral-600 text-sm">No contacts added yet</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
