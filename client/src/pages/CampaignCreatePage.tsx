import { useState, useEffect } from 'react';
import { createCampaign } from '../lib/campaigns-api';
import { getContacts, type Contact } from '../lib/contacts-api';
import { getEmailAccount } from '../lib/integrations-api';
import GmailConnectButton from '../components/GmailConnectButton';
import { SiteHeader } from '../components/SiteHeader';

export default function CampaignCreatePage({ 
  navigate, 
  locationState 
}: { 
  navigate: (path: string) => void;
  locationState?: { contactIds?: string[] };
}) {
  const preselectedContactIds = locationState?.contactIds || [];

  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [templateBody, setTemplateBody] = useState('');
  const [includeResume, setIncludeResume] = useState(true);
  const [delayBetweenEmails, setDelayBetweenEmails] = useState(300);
  const [followUpEnabled, setFollowUpEnabled] = useState(false);
  const [followUpDays, setFollowUpDays] = useState(7);
  const [followUpTemplate, setFollowUpTemplate] = useState('');
  
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(
    new Set(preselectedContactIds)
  );
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [gmailConnected, setGmailConnected] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      const [contactsResult, emailResult] = await Promise.all([
        getContacts(),
        getEmailAccount()
      ]);
      setContacts(contactsResult.contacts);
      setGmailConnected(emailResult.connected);
    } catch (error) {
      console.error('Failed to load data:', error);
    } finally {
      setLoading(false);
    }
  }

  function toggleContact(contactId: string) {
    const newSelected = new Set(selectedContactIds);
    if (newSelected.has(contactId)) {
      newSelected.delete(contactId);
    } else {
      newSelected.add(contactId);
    }
    setSelectedContactIds(newSelected);
  }

  async function handleCreate() {
    if (!name.trim()) {
      alert('Please enter a campaign name');
      return;
    }
    if (!subject.trim()) {
      alert('Please enter an email subject');
      return;
    }
    if (!templateBody.trim()) {
      alert('Please enter an email template');
      return;
    }
    if (selectedContactIds.size === 0) {
      alert('Please select at least one contact');
      return;
    }
    if (!gmailConnected) {
      alert('Please connect your Gmail account first');
      return;
    }

    setCreating(true);
    try {
      const result = await createCampaign({
        name,
        subject,
        templateBody,
        includeResume,
        delayBetweenEmails,
        followUpEnabled,
        followUpDays,
        followUpTemplate: followUpEnabled ? followUpTemplate : undefined,
        contactIds: Array.from(selectedContactIds),
      });

      alert('Campaign created successfully!');
      navigate(`/campaigns/${result.campaign.id}`);
    } catch (error: any) {
      alert(error.message || 'Failed to create campaign');
    } finally {
      setCreating(false);
    }
  }

  const templateVariables = [
    '{{firstName}}', '{{lastName}}', '{{fullName}}', '{{position}}',
    '{{companyName}}', '{{companyIndustry}}', '{{companyLocation}}',
    '{{myName}}', '{{mySkills}}', '{{myExperience}}'
  ];

  if (loading) {
    return (
      <div className="min-h-screen bg-[#faf9f7]">
        <SiteHeader signedIn />
        <div className="flex items-center justify-center py-20">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-neutral-300 border-t-neutral-600 rounded-full animate-spin mx-auto"></div>
            <p className="mt-4 text-neutral-600">Loading...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf9f7]">
      <SiteHeader signedIn />
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-neutral-900">Create Campaign</h1>
          <p className="text-neutral-600 mt-1">
            Set up your email outreach campaign
          </p>
        </div>

        {!gmailConnected && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-6">
            <div className="flex items-start gap-3">
              <div className="text-amber-600 text-xl">⚠️</div>
              <div className="flex-1">
                <h3 className="font-semibold text-amber-900">Gmail Not Connected</h3>
                <p className="text-sm text-amber-700 mt-1">
                  Connect your Gmail account to send emails
                </p>
                <div className="mt-3">
                  <GmailConnectButton />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-6">
          {/* Campaign Name */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6">
            <label className="block text-sm font-medium text-neutral-900 mb-2">
              Campaign Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., AI Startup Outreach Q1 2027"
              className="w-full px-4 py-2 border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
            />
          </div>

          {/* Email Template */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6">
            <div className="mb-4">
              <label className="block text-sm font-medium text-neutral-900 mb-2">
                Email Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g., Interested in {{companyName}}"
                className="w-full px-4 py-2 border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
              />
            </div>

            <label className="block text-sm font-medium text-neutral-900 mb-2">
              Email Template
            </label>
            <textarea
              value={templateBody}
              onChange={(e) => setTemplateBody(e.target.value)}
              placeholder={`Hi {{firstName}},\n\nI discovered {{companyName}} and was impressed by your work in {{companyIndustry}}.\n\nWith {{myExperience}} years in {{mySkills}}, I believe I could add value to your team.\n\nBest regards,\n{{myName}}`}
              rows={10}
              className="w-full px-4 py-2 border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10 font-mono text-sm"
            />
            <div className="mt-3">
              <p className="text-xs text-neutral-600 mb-2">Available variables:</p>
              <div className="flex flex-wrap gap-2">
                {templateVariables.map((v) => (
                  <button
                    key={v}
                    onClick={() => setTemplateBody(templateBody + v)}
                    className="px-2 py-1 bg-neutral-100 text-neutral-700 text-xs rounded hover:bg-neutral-200 transition-colors"
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Settings */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6 space-y-4">
            <h3 className="font-semibold text-neutral-900">Settings</h3>
            
            <div className="flex items-center justify-between">
              <div>
                <label className="text-sm font-medium text-neutral-900">Include Resume</label>
                <p className="text-xs text-neutral-600">Attach your resume to emails</p>
              </div>
              <input
                type="checkbox"
                checked={includeResume}
                onChange={(e) => setIncludeResume(e.target.checked)}
                className="w-5 h-5"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-neutral-900 mb-2">
                Delay Between Emails (seconds)
              </label>
              <input
                type="number"
                value={delayBetweenEmails}
                onChange={(e) => setDelayBetweenEmails(Number(e.target.value))}
                min={60}
                max={3600}
                className="w-full px-4 py-2 border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
              />
              <p className="text-xs text-neutral-600 mt-1">
                Recommended: 300 seconds (5 minutes) to avoid spam flags
              </p>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <label className="text-sm font-medium text-neutral-900">Enable Follow-ups</label>
                <p className="text-xs text-neutral-600">Send follow-up if no reply</p>
              </div>
              <input
                type="checkbox"
                checked={followUpEnabled}
                onChange={(e) => setFollowUpEnabled(e.target.checked)}
                className="w-5 h-5"
              />
            </div>

            {followUpEnabled && (
              <>
                <div>
                  <label className="block text-sm font-medium text-neutral-900 mb-2">
                    Follow-up After (days)
                  </label>
                  <input
                    type="number"
                    value={followUpDays}
                    onChange={(e) => setFollowUpDays(Number(e.target.value))}
                    min={1}
                    max={30}
                    className="w-full px-4 py-2 border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-neutral-900 mb-2">
                    Follow-up Template
                  </label>
                  <textarea
                    value={followUpTemplate}
                    onChange={(e) => setFollowUpTemplate(e.target.value)}
                    placeholder="Hi {{firstName}},\n\nJust following up on my previous email..."
                    rows={5}
                    className="w-full px-4 py-2 border border-neutral-300 rounded-lg focus:outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10 font-mono text-sm"
                  />
                </div>
              </>
            )}
          </div>

          {/* Contact Selection */}
          <div className="bg-white border border-neutral-200 rounded-xl p-6">
            <h3 className="font-semibold text-neutral-900 mb-4">
              Select Contacts ({selectedContactIds.size} selected)
            </h3>
            {contacts.length === 0 ? (
              <p className="text-neutral-600 text-center py-8">
                No contacts available. <a href="/contacts" className="text-neutral-700 hover:underline">Add contacts first</a>
              </p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {contacts.map((contact) => (
                  <label
                    key={contact.id}
                    className="flex items-center gap-3 p-3 border border-neutral-200 rounded-xl hover:bg-neutral-50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedContactIds.has(contact.id)}
                      onChange={() => toggleContact(contact.id)}
                      className="w-5 h-5"
                    />
                    <div className="flex-1">
                      <div className="font-medium text-neutral-900">{contact.fullName}</div>
                      <div className="text-sm text-neutral-600">{contact.email}</div>
                      {contact.companyLead && (
                        <div className="text-xs text-neutral-500">{contact.companyLead.name}</div>
                      )}
                    </div>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex gap-3 justify-end">
            <button
              onClick={() => navigate('/campaigns')}
              className="px-6 py-3 text-neutral-700 hover:bg-neutral-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleCreate}
              disabled={creating || !gmailConnected}
              className="px-6 py-3 bg-neutral-900 text-white rounded-lg hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {creating ? 'Creating...' : 'Create Campaign'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
