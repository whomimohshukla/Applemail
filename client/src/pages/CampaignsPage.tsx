import { useEffect, useMemo, useState } from 'react';
import { getCampaigns, type Campaign } from '../lib/campaigns-api';
import CampaignCard from '../components/CampaignCard';
import { SiteHeader } from '../components/SiteHeader';
import { ArrowRight } from '../components/Icons.js';
import { Glyph } from '../components/Glyph.js';
import { Plus } from 'lucide-react';

const filters = ['', 'DRAFT', 'RUNNING', 'PAUSED', 'COMPLETED'] as const;

export default function CampaignsPage({ navigate }: { navigate: (path: string) => void }) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('');
  const [error, setError] = useState('');

  useEffect(() => {
    void loadCampaigns();
  }, [filter]);

  async function loadCampaigns() {
    setLoading(true);
    setError('');
    try {
      const { campaigns: fetchedCampaigns } = await getCampaigns(filter || undefined);
      setCampaigns(fetchedCampaigns);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load campaigns.');
    } finally {
      setLoading(false);
    }
  }

  function handleViewCampaign(campaign: Campaign) {
    navigate(`/campaigns/${campaign.id}`);
  }

  const stats = useMemo(() => {
    const running = campaigns.filter((campaign) => campaign.status === 'RUNNING').length;
    const sent = campaigns.reduce((total, campaign) => total + campaign.sentCount, 0);
    const replies = campaigns.reduce((total, campaign) => total + campaign.replyCount, 0);
    return { total: campaigns.length, running, sent, replies };
  }, [campaigns]);

  return (
    <main className="workspace-ui app-aurora min-h-screen text-neutral-900">
      <SiteHeader signedIn />

      <section className="mx-auto w-full max-w-6xl px-6 py-9 max-sm:px-4 max-sm:py-6">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="eyebrow">Outreach campaigns</p>
            <h1 className="page-title">Campaigns</h1>
            <p className="page-subtitle">
              Build a sequence from your contacts, send it from Gmail, and track replies and follow-ups in one place.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/contacts')}
              className="btn-ghost !min-h-10 !text-sm"
            >
              Contacts
            </button>
            <button
              type="button"
              onClick={() => navigate('/campaigns/create')}
              className="btn-primary !min-h-10 !text-sm"
            >
              <Glyph icon={Plus} size={16} strokeWidth={2.2} /> New campaign
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-4 gap-3 max-sm:grid-cols-2">
          {[
            { label: 'Campaigns', value: stats.total, accent: 'stat-accent' },
            { label: 'Running', value: stats.running, accent: 'stat-accent stat-accent-green' },
            { label: 'Emails sent', value: stats.sent, accent: 'stat-accent stat-accent-coral' },
            { label: 'Replies', value: stats.replies, accent: 'stat-accent stat-accent-cream' }
          ].map((stat) => (
            <div key={stat.label} className="stat-card animate-in">
              <span className={stat.accent} aria-hidden="true" />
              <span className="stat-value">{stat.value}</span>
              <span className="stat-label">{stat.label}</span>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {filters.map((value) => (
            <button
              key={value || 'ALL'}
              type="button"
              onClick={() => setFilter(value)}
              className={`pill ${filter === value ? 'pill-active' : ''}`}
            >
              {value || 'All'}
              <span className="pill-count">
                {value ? campaigns.filter((campaign) => campaign.status === value).length : campaigns.length}
              </span>
            </button>
          ))}
        </div>

        {error && (
          <div className="alert alert-error mt-5" role="alert">
            <p>{error}</p>
            <button type="button" onClick={() => void loadCampaigns()} className="alert-dismiss">
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5">
                <div className="h-4 w-1/3 rounded bg-slate-100" />
                <div className="mt-2 h-3 w-2/3 rounded bg-slate-100" />
                <div className="mt-4 grid grid-cols-3 gap-2">
                  {[0, 1, 2].map((cell) => <div key={cell} className="h-16 rounded-xl bg-slate-50" />)}
                </div>
              </div>
            ))}
          </div>
        ) : campaigns.length === 0 ? (
          <div className="empty-state mt-5">
            <span className="empty-icon" aria-hidden="true">✉</span>
            <h2 className="empty-title">No campaigns yet</h2>
            <p className="empty-copy">
              Pick contacts, write one message with resume variables, and send a personalized campaign from your Gmail account.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/campaigns/create')}
                className="btn-primary btn-sm"
              >
                Create campaign <ArrowRight />
              </button>
              <button
                type="button"
                onClick={() => navigate('/contacts')}
                className="btn-ghost btn-sm"
              >
                View contacts
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {campaigns.map((campaign) => (
              <CampaignCard key={campaign.id} campaign={campaign} onView={handleViewCampaign} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
