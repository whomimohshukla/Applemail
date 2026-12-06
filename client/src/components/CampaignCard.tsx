import type { Campaign } from '../lib/campaigns-api';

interface CampaignCardProps {
  campaign: Campaign;
  onView: (campaign: Campaign) => void;
}

const statusStyles: Record<string, string> = {
  DRAFT: 'bg-neutral-100 text-neutral-700',
  SCHEDULED: 'bg-neutral-200 text-neutral-700',
  RUNNING: 'bg-emerald-50 text-emerald-800',
  PAUSED: 'bg-neutral-200 text-neutral-700',
  COMPLETED: 'bg-neutral-100 text-neutral-600',
  CANCELLED: 'bg-neutral-100 text-neutral-500',
};

export default function CampaignCard({ campaign, onView }: CampaignCardProps) {
  const replyRate = campaign.sentCount > 0
    ? Math.round((campaign.replyCount / campaign.sentCount) * 100)
    : 0;

  return (
    <div
      className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm transition duration-300 hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
      onClick={() => onView(campaign)}
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="font-semibold text-neutral-900">{campaign.name}</h3>
          <p className="text-sm text-neutral-600 mt-1">{campaign.subject}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[campaign.status] ?? statusStyles.DRAFT}`}>
          {campaign.status}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-4 mb-3">
        <div>
          <div className="text-2xl font-bold text-neutral-900">{campaign.sentCount}</div>
          <div className="text-xs text-neutral-600">Sent</div>
        </div>
        <div>
          <div className="text-2xl font-bold text-neutral-700">{campaign.replyCount}</div>
          <div className="text-xs text-neutral-600">Replies</div>
        </div>
        <div>
          <div className="text-2xl font-bold text-neutral-700">{replyRate}%</div>
          <div className="text-xs text-neutral-600">Reply Rate</div>
        </div>
      </div>

      <div className="flex items-center justify-between pt-3 border-t border-neutral-200">
        <div className="text-xs text-neutral-500">
          {campaign.targetCount} contacts • Created {new Date(campaign.createdAt).toLocaleDateString()}
        </div>
        {campaign.followUpEnabled && (
          <div className="text-xs bg-neutral-100 text-neutral-700 px-2.5 py-1 rounded-full">
            Follow-ups enabled
          </div>
        )}
      </div>
    </div>
  );
}
