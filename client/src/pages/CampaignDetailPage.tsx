import { useEffect, useMemo, useState } from 'react';
import { 
  getCampaign, 
  startCampaign, 
  pauseCampaign, 
  deleteCampaign,
  type Campaign,
  type CampaignStats 
} from '../lib/campaigns-api';
import { SiteHeader } from '../components/SiteHeader';
import { Glyph } from '../components/Glyph.js';
import { ArrowLeft, Inbox } from 'lucide-react';
import { ArrowRight } from '../components/Icons.js';

const statusColors: Record<string, string> = {
  DRAFT: 'bg-neutral-100 text-neutral-700 ring-neutral-200',
  SCHEDULED: 'bg-sky-50 text-sky-800 ring-sky-200',
  RUNNING: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  PAUSED: 'bg-amber-50 text-amber-800 ring-amber-200',
  COMPLETED: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  CANCELLED: 'bg-neutral-100 text-neutral-500 ring-neutral-200'
};

const statusDots: Record<string, string> = {
  DRAFT: 'bg-neutral-400',
  SCHEDULED: 'bg-sky-500',
  RUNNING: 'bg-emerald-500',
  PAUSED: 'bg-amber-500',
  COMPLETED: 'bg-indigo-500',
  CANCELLED: 'bg-neutral-300'
};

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
      void loadCampaign();
    }
  }, [campaignId]);

  async function loadCampaign() {
    if (!campaignId) return;
    
    try {
      const result = await getCampaign(campaignId);
      setCampaign(result.campaign);
      setStats(result.stats);
    } catch (error) {
      setCampaign(null);
    } finally {
      setLoading(false);
    }
  }

  async function handleStart() {
    if (!campaignId || !campaign) return;
    
    if (!confirm('Start this campaign? Emails will be sent automatically from Gmail.')) return;
    
    setActionLoading(true);
    try {
      const result = await startCampaign(campaignId);
      setCampaign(result.campaign);
      setStats((current) => current ? { ...current, status: result.campaign.status } : current);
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
    } catch (error: any) {
      alert(error.message || 'Failed to pause campaign');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleDelete() {
    if (!campaign) return;
    
    if (!confirm('Delete this campaign? This cannot be undone.')) return;
    
    setActionLoading(true);
    try {
      await deleteCampaign(campaignId);
      navigate('/campaigns');
    } catch (error: any) {
      alert(error.message || 'Failed to delete campaign');
      setActionLoading(false);
    }
  }

  const statsList = useMemo(() => {
    if (!stats) return [];
    return [
      { label: 'Total contacts', value: stats.totalContacts, tone: 'text-neutral-900' },
      { label: 'Sent', value: stats.sent, tone: 'text-indigo-700' },
      { label: 'Bounced', value: stats.bounced, tone: 'text-rose-700' },
      { label: 'Replies', value: stats.replied, tone: 'text-emerald-700' },
      { label: 'Reply rate', value: stats.totalContacts > 0 ? Math.round((stats.replied / stats.totalContacts) * 100) + '%' : '0%', tone: 'text-sky-700' }
    ];
  }, [stats]);

  if (loading) {
    return (
      <main className="workspace-ui app-aurora min-h-screen">
        <SiteHeader signedIn />
        <div className="flex items-center justify-center py-24 text-center">
          <div className="w-10 h-10 border-4 border-slate-200 border-t-neutral-900 rounded-full animate-spin mx-auto"></div>
          <p className="mt-4 text-sm text-neutral-500">Loading campaign...</p>
        </div>
      </main>
    );
  }

  if (!campaign) {
    return (
      <main className="workspace-ui app-aurora min-h-screen">
        <SiteHeader signedIn />
        <div className="max-w-2xl mx-auto px-6 py-24 text-center">
          <div className="grid size-20 place-items-center rounded-full bg-neutral-100 mb-4 mx-auto">
            <span className="text-3xl">✉</span>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-neutral-900">Campaign not found</h1>
          <p className="mt-2 text-neutral-500">The campaign you requested could not be found.</p>
          <button
            type="button"
            onClick={() => navigate('/campaigns')}
            className="btn-primary btn-sm mt-6"
          >
            Back to campaigns <ArrowRight />
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="workspace-ui app-aurora min-h-screen text-neutral-900">
      <SiteHeader signedIn />

      <section className="mx-auto w-full max-w-6xl px-6 py-10 max-sm:px-4 max-sm:py-6">
        <button
          type="button"
          onClick={() => navigate('/campaigns')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 transition hover:text-neutral-900"
        >
          <Glyph icon={ArrowLeft} size={15} /> Back to campaigns
        </button>

        <div className="mt-5 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="eyebrow">Campaign details</p>
            <h1 className="page-title">{campaign.name}</h1>
            <p className="mt-2 text-sm leading-6 text-neutral-500">
              {campaign.subject}<br className="hidden sm:block" />
              Created {new Date(campaign.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusColors[campaign.status]}`}>
              {campaign.status}
            </span>
            <span className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-neutral-600">
              <span className={`size-2 rounded-full ${statusDots[campaign.status]}`} />
              {campaign.status === 'RUNNING' ? 'Active' : campaign.status === 'PAUSED' ? 'Paused' : 'Idle'}
            </span>
          </div>
        </div>

        <div className="mt-6 grid min-w-0 grid-cols-5 gap-3 max-sm:grid-cols-2">
          {statsList.map((stat) => (
            <div key={stat.label} className="stat-card animate-in !p-4">
              <p className={`text-2xl font-semibold tracking-tight ${stat.tone}`}>{stat.value}</p>
              <p className="mt-1 text-xs font-medium text-neutral-500">{stat.label}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 grid min-w-0 gap-5 lg:grid-cols-2">
          {/* Action bar */}
          <section className="card-dark animate-in p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-neutral-900 mb-3">Campaign controls</h2>
            <div className="flex flex-wrap gap-2">
              {campaign.status === 'DRAFT' && (
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={actionLoading}
                  className="btn-primary btn-sm"
                >
                  {actionLoading && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                  {actionLoading ? 'Starting...' : 'Start campaign'} <ArrowRight />
                </button>
              )}
              {campaign.status === 'RUNNING' && (
                <button
                  type="button"
                  onClick={handlePause}
                  disabled={actionLoading}
                  className="btn-ghost btn-sm"
                >
                  {actionLoading ? 'Pausing...' : 'Pause campaign'}
                </button>
              )}
              {campaign.status === 'PAUSED' && (
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={actionLoading}
                  className="btn-primary btn-sm"
                >
                  {actionLoading ? 'Resuming...' : 'Resume campaign'}
                </button>
              )}
              <button
                type="button"
                onClick={handleDelete}
                disabled={actionLoading}
                className="btn-ghost btn-sm"
              >
                Delete campaign
              </button>
            </div>
          </section>

          {/* Template */}
          <section className="card-dark animate-in delay-2 p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-neutral-900 mb-3">Email subject</h2>
            <div className="mb-4 rounded-xl border border-slate-200 bg-[#f8f6f1] p-3.5 text-sm text-neutral-800 whitespace-pre-wrap">{campaign.subject}</div>

            <h2 className="mt-6 text-sm font-semibold text-neutral-900 mb-3">Email body</h2>
            <div className="rounded-xl border border-slate-200 bg-[#f8f6f1] p-3.5 font-mono text-xs leading-relaxed text-neutral-700 whitespace-pre-wrap">{campaign.templateBody}</div>
          </section>
        </div>

        <div className="mt-8 grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* Settings */}
          <section className="card-dark animate-in delay-3 p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-neutral-900 mb-4">Campaign settings</h2>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-slate-200 bg-[#f8f6f1]">
                <span className="text-sm text-neutral-600">Include resume</span>
                <span className={`font-medium text-sm px-2.5 py-0.5 rounded-full border ${campaign.includeResume ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-neutral-50 text-neutral-600 ring-neutral-200'}`}>
                  {campaign.includeResume ? 'Attached' : 'Not attached'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-slate-200 bg-[#f8f6f1]">
                <span className="text-sm text-neutral-600">Delay between emails</span>
                <span className="font-medium text-sm text-neutral-900">{campaign.delayBetweenEmails}s</span>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-slate-200 bg-[#f8f6f1]">
                <span className="text-sm text-neutral-600">Automatic follow-up</span>
                <span className={`font-medium text-sm px-2.5 py-0.5 rounded-full border ${campaign.followUpEnabled ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-neutral-50 text-neutral-600 ring-neutral-200'}`}>
                  {campaign.followUpEnabled ? `After ${campaign.followUpDays} days` : 'Off'}
                </span>
              </div>
              {campaign.followUpTemplate && (
                <div className="mt-3">
                  <h3 className="text-xs font-medium text-neutral-600 mb-2">Follow-up template</h3>
                  <div className="rounded-xl border border-slate-200 bg-[#f8f6f1] p-3 font-mono text-xs text-neutral-700 whitespace-pre-wrap">{campaign.followUpTemplate}</div>
                </div>
              )}
            </div>
          </section>

          {/* Contacts */}
          <section className="card-dark animate-in delay-4 p-5 sm:p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-neutral-900">Recipients ({campaign.contacts?.length || 0})</h2>
            </div>
            {campaign.contacts && campaign.contacts.length > 0 ? (
              <div className="space-y-2">
                {campaign.contacts.map((cc) => (
                  <div key={cc.id} className="card-compact animate-in flex items-center justify-between gap-3 p-3">
                    <div className="grid size-8 shrink-0 place-items-center rounded-full bg-neutral-100 text-[10px] font-semibold text-neutral-600">
                      {(cc.contact.fullName[0] ?? '?').toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <div className="truncate text-sm font-medium text-neutral-900">{cc.contact.fullName}</div>
                        {cc.status === 'SENT' && <span className="size-1.5 rounded-full bg-emerald-500" aria-label="Sent" />}
                        {cc.status === 'BOUNCED' && <span className="size-1.5 rounded-full bg-rose-500" aria-label="Bounced" />}
                        {cc.status === 'REPLIED' && <span className="size-1.5 rounded-full bg-sky-500" aria-label="Replied" />}
                      </div>
                      <div className="truncate text-xs text-neutral-500">{cc.contact.email}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${cc.status === 'SENT' ? 'bg-emerald-50 text-emerald-800' : cc.status === 'BOUNCED' ? 'bg-rose-50 text-rose-800' : cc.status === 'REPLIED' ? 'bg-sky-50 text-sky-800' : 'bg-neutral-50 text-neutral-700'}`}>
                      {cc.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-[#f8f6f1] p-6 text-center">
                <span className="mx-auto grid size-12 place-items-center rounded-full bg-neutral-100 text-neutral-500" aria-hidden="true"><Glyph icon={Inbox} size={20} /></span>
                <h3 className="mt-3 font-medium text-neutral-900">No contacts yet</h3>
                <p className="mt-1 text-xs text-neutral-500">Add contacts to this campaign to start sending.</p>
              </div>
            )}
          </section>
        </div>
      </section>
    </main>
  );
}
