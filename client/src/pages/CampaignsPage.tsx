import { useState, useEffect } from 'react';
import { getCampaigns, type Campaign } from '../lib/campaigns-api';
import CampaignCard from '../components/CampaignCard';
import { SiteHeader } from '../components/SiteHeader';

export default function CampaignsPage({ navigate }: { navigate: (path: string) => void }) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('');

  useEffect(() => {
    loadCampaigns();
  }, [filter]);

  async function loadCampaigns() {
    try {
      const { campaigns: fetchedCampaigns } = await getCampaigns(filter || undefined);
      setCampaigns(fetchedCampaigns);
    } catch (error) {
      console.error('Failed to load campaigns:', error);
    } finally {
      setLoading(false);
    }
  }

  function handleViewCampaign(campaign: Campaign) {
    navigate(`/campaigns/${campaign.id}`);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#faf9f7]">
        <SiteHeader signedIn />
        <div className="flex items-center justify-center py-20">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-neutral-300 border-t-neutral-600 rounded-full animate-spin mx-auto"></div>
            <p className="mt-4 text-neutral-600">Loading campaigns...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf9f7]">
      <SiteHeader signedIn />
      <div className="max-w-6xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-neutral-900">Campaigns</h1>
            <p className="text-neutral-600 mt-1">
              {campaigns.length} campaign{campaigns.length !== 1 ? 's' : ''} found
            </p>
          </div>
          <button
            onClick={() => navigate('/campaigns/create')}
            className="inline-flex min-h-10 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800"
          >
            + New Campaign
          </button>
        </div>

        <div className="mb-6 flex gap-2">
          {['', 'RUNNING', 'DRAFT', 'COMPLETED'].map((status) => (
            <button
              key={status}
              onClick={() => setFilter(status)}
              className={`inline-flex min-h-10 items-center rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                filter === status
                  ? 'bg-neutral-900 text-white shadow-sm'
                  : 'border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              {status || 'All'}
            </button>
          ))}
        </div>

        {campaigns.length === 0 ? (
          <div className="bg-white border border-neutral-200 rounded-xl p-12 text-center">
            <div className="text-6xl mb-4">📧</div>
            <h3 className="text-xl font-semibold text-neutral-900 mb-2">No campaigns yet</h3>
            <p className="text-neutral-600 mb-6">
              Create your first email campaign to start reaching out to companies
            </p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => navigate('/contacts')}
                className="inline-flex min-h-11 items-center rounded-xl border border-neutral-200 bg-white px-4 text-sm font-semibold text-neutral-700 shadow-sm transition hover:bg-neutral-50"
              >
                View Contacts
              </button>
              <button
                onClick={() => navigate('/campaigns/create')}
                className="inline-flex min-h-11 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800"
              >
                Create Campaign
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            {campaigns.map((campaign) => (
              <CampaignCard
                key={campaign.id}
                campaign={campaign}
                onView={handleViewCampaign}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
