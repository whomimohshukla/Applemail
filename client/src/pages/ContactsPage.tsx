import { useState, useEffect } from 'react';
import { getContacts, enrichContact, type Contact } from '../lib/contacts-api';
import ContactCard from '../components/ContactCard';
import { SiteHeader } from '../components/SiteHeader';
import { ArrowRight } from '../components/Icons.js';

export default function ContactsPage({ navigate }: { navigate: (path: string, state?: any) => void }) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedContacts, setSelectedContacts] = useState<Set<string>>(new Set());
  const [showEnrichForm, setShowEnrichForm] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [linkedinUrl, setLinkedinUrl] = useState('');

  useEffect(() => {
    loadContacts();
  }, []);

  async function loadContacts() {
    try {
      const { contacts: fetchedContacts } = await getContacts();
      setContacts(fetchedContacts);
    } catch (error) {
      console.error('Failed to load contacts:', error);
    } finally {
      setLoading(false);
    }
  }

  async function handleEnrich() {
    if (!linkedinUrl.trim()) {
      alert('Please enter a LinkedIn URL');
      return;
    }

    setEnriching(true);
    try {
      const result = await enrichContact({ linkedinUrl });
      setContacts([result.contact, ...contacts]);
      setLinkedinUrl('');
      setShowEnrichForm(false);
      alert(`Contact found! ${result.creditsUsed} credit(s) used.`);
    } catch (error: any) {
      alert(error.message || 'Failed to find contact');
    } finally {
      setEnriching(false);
    }
  }

  function toggleSelect(contact: Contact) {
    const newSelected = new Set(selectedContacts);
    if (newSelected.has(contact.id)) {
      newSelected.delete(contact.id);
    } else {
      newSelected.add(contact.id);
    }
    setSelectedContacts(newSelected);
  }

  function handleCreateCampaign() {
    if (selectedContacts.size === 0) {
      alert('Please select at least one contact');
      return;
    }
    navigate('/campaigns/create', { contactIds: Array.from(selectedContacts) });
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#faf9f7]">
        <SiteHeader signedIn />
        <div className="flex items-center justify-center py-20">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-neutral-300 border-t-neutral-600 rounded-full animate-spin mx-auto"></div>
            <p className="mt-4 text-neutral-600">Loading contacts...</p>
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
            <h1 className="text-3xl font-bold tracking-tight text-neutral-900">Contacts</h1>
            <p className="text-neutral-600 mt-1">
              {contacts.length} contact{contacts.length !== 1 ? 's' : ''} found
              {selectedContacts.size > 0 && ` • ${selectedContacts.size} selected`}
            </p>
          </div>
          <div className="flex gap-3">
            {selectedContacts.size > 0 && (
              <button
                onClick={handleCreateCampaign}
                className="inline-flex min-h-10 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800"
              >
                Create Campaign ({selectedContacts.size}) <ArrowRight />
              </button>
            )}
            <button
              onClick={() => setShowEnrichForm(!showEnrichForm)}
              className="inline-flex min-h-10 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800"
            >
              + Add Contact
            </button>
          </div>
        </div>

        {showEnrichForm && (
          <div className="bg-white border border-neutral-200 rounded-xl p-6 mb-6">
            <h3 className="font-semibold text-neutral-900 mb-4">Find Contact by LinkedIn</h3>
            <div className="flex gap-3">
              <input
                type="url"
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                placeholder="https://linkedin.com/in/johndoe"
                className="flex-1 px-4 py-2.5 border border-neutral-200 rounded-lg focus:outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
                disabled={enriching}
              />
              <button
                onClick={handleEnrich}
                disabled={enriching}
                className="inline-flex min-h-10 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {enriching ? 'Finding...' : 'Find Contact'}
              </button>
              <button
                onClick={() => setShowEnrichForm(false)}
                className="inline-flex min-h-10 items-center rounded-xl border border-neutral-200 bg-white px-4 text-sm font-semibold text-neutral-700 shadow-sm transition hover:bg-neutral-50"
              >
                Cancel
              </button>
            </div>
            <p className="text-xs text-neutral-500 mt-2">
              Uses 1 ContactOut credit per search
            </p>
          </div>
        )}

        {contacts.length === 0 ? (
          <div className="bg-white border border-neutral-200 rounded-xl p-12 text-center">
            <div className="text-6xl mb-4">👥</div>
            <h3 className="text-xl font-semibold text-neutral-900 mb-2">No contacts yet</h3>
            <p className="text-neutral-600 mb-6">
              Start by researching companies and finding their key contacts
            </p>
            <button
              onClick={() => navigate('/workspace')}
              className="inline-flex min-h-11 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800"
            >
              Research Companies
            </button>
          </div>
        ) : (
          <div className="grid gap-4">
            {contacts.map((contact) => (
              <ContactCard
                key={contact.id}
                contact={contact}
                onSelect={toggleSelect}
                selected={selectedContacts.has(contact.id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
