import { useEffect, useMemo, useState } from 'react';
import { getContacts, enrichContact, type Contact } from '../lib/contacts-api';
import { getBillingSummary } from '../lib/billing-api';
import ContactCard from '../components/ContactCard';
import { SiteHeader } from '../components/SiteHeader';
import { ArrowRight, LinkedInIcon } from '../components/Icons.js';
import { Glyph } from '../components/Glyph.js';
import { Plus, UsersRound } from 'lucide-react';
import { BadgeCheck, Shield, Sparkles } from 'lucide-react';

type ContactFilter = 'ALL' | 'VERIFIED' | 'READY' | 'MISSING';

export default function ContactsPage({ navigate }: { navigate: (path: string, state?: any) => void }) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [premium, setPremium] = useState(false);
  const [selectedContacts, setSelectedContacts] = useState<Set<string>>(new Set());
  const [showEnrichForm, setShowEnrichForm] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ContactFilter>('ALL');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    setError("");
    try {
      const summary = await getBillingSummary();
      setPremium(summary.premium);
      void loadContacts();
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load your plan.");
      void loadContacts();
    }
  }

  async function loadContacts() {
    setError('');
    try {
      const { contacts: fetchedContacts } = await getContacts();
      setContacts(fetchedContacts);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load contacts.');
    } finally {
      setLoading(false);
    }
  }

  async function handleEnrich() {
    if (!linkedinUrl.trim()) {
      setError('Enter a LinkedIn profile URL first.');
      return;
    }

    setEnriching(true);
    setError('');
    setNotice('');
    try {
      const result = await enrichContact({ linkedinUrl: linkedinUrl.trim() });
      setContacts((current) => [result.contact, ...current.filter((item) => item.id !== result.contact.id)]);
      setLinkedinUrl('');
      setShowEnrichForm(false);
      setNotice(`Contact found${result.creditsUsed ? ` · ${result.creditsUsed} credit(s) used` : ''}.`);
    } catch (enrichError) {
      setError(enrichError instanceof Error ? enrichError.message : 'Failed to find contact.');
    } finally {
      setEnriching(false);
    }
  }

  function toggleSelect(contact: Contact) {
    setSelectedContacts((current) => {
      const next = new Set(current);
      if (next.has(contact.id)) {
        next.delete(contact.id);
      } else {
        next.add(contact.id);
      }
      return next;
    });
  }

  function handleCreateCampaign() {
    if (selectedContacts.size === 0) {
      setError('Select at least one contact first.');
      return;
    }
    navigate('/campaigns/create', { contactIds: Array.from(selectedContacts) });
  }

  const stats = useMemo(() => {
    const verified = contacts.filter((contact) => contact.emailVerified).length;
    const ready = contacts.filter((contact) => Boolean(contact.email)).length;
    const companies = new Set(contacts.map((contact) => contact.companyLead?.id).filter(Boolean)).size;
    return { total: contacts.length, verified, ready, companies };
  }, [contacts]);

  const filteredContacts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return contacts.filter((contact) => {
      const matchesFilter =
        filter === 'ALL' ||
        (filter === 'VERIFIED' && contact.emailVerified) ||
        (filter === 'READY' && Boolean(contact.email)) ||
        (filter === 'MISSING' && !contact.email);
      const matchesQuery =
        !needle ||
        [contact.fullName, contact.email ?? '', contact.position ?? '', contact.companyLead?.name ?? '']
          .some((value) => value.toLowerCase().includes(needle));
      return matchesFilter && matchesQuery;
    });
  }, [contacts, filter, query]);

  return (
    <main className="workspace-ui app-aurora min-h-screen pb-28 text-neutral-900">
      <SiteHeader signedIn />

      <section className="mx-auto w-full max-w-6xl px-6 py-9 max-sm:px-4 max-sm:py-6">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="eyebrow">People directory</p>
            <h1 className="page-title">Your contacts</h1>
            <p className="page-subtitle">
              Everyone you have discovered across companies. Pick people, then build a campaign in one flow.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/companies')}
              className="btn-ghost !min-h-10 !text-sm"
            >
              Companies
            </button>
            <button
              type="button"
              onClick={() => { setShowEnrichForm((open) => !open); setError(''); }}
              className="btn-primary !min-h-10 !text-sm"
            >
              <Glyph icon={Plus} size={16} strokeWidth={2.2} /> Add contact
            </button>
          </div>
        </div>

            <div className="mt-6 grid grid-cols-4 gap-3 max-sm:grid-cols-2">
          {[
            { label: 'Total contacts', value: stats.total, accent: 'stat-accent' },
            { label: 'Verified', value: stats.verified, accent: 'stat-accent stat-accent-green' },
            { label: 'Ready to email', value: stats.ready, accent: 'stat-accent stat-accent-coral' },
            { label: 'Companies', value: stats.companies, accent: 'stat-accent stat-accent-aqua' }
          ].map((stat) => (
            <div key={stat.label} className="stat-card animate-in">
              <span className={stat.accent} aria-hidden="true" />
              <span className="stat-value">{stat.value}</span>
              <span className="stat-label">{stat.label}</span>
            </div>
          ))}
        </div>

        {showEnrichForm && (
          <section className="card-dark animate-in mt-5 rounded-2xl border border-indigo-100 bg-indigo-50 p-5 shadow-sm">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-neutral-700 shadow-sm">
                <LinkedInIcon />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-semibold text-neutral-900">Find a contact by LinkedIn</h2>
                <p className="mt-0.5 text-xs text-neutral-500">Uses one ContactOut lookup credit per search.</p>
                <form
                  className="mt-3 flex flex-wrap items-center gap-2"
                  onSubmit={(event) => { event.preventDefault(); void handleEnrich(); }}
                >
                  <input
                    type="url"
                    value={linkedinUrl}
                    onChange={(event) => setLinkedinUrl(event.target.value)}
                    placeholder="https://linkedin.com/in/johndoe"
                    className="field-input min-w-52 flex-1"
                    disabled={enriching || !premium}
                  />
                  <button
                    type="submit"
                    disabled={enriching || !premium}
                    className="btn-primary !min-h-11 !text-sm"
                  >
                    {enriching && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                    {enriching ? 'Finding...' : 'Find contact'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowEnrichForm(false); setLinkedinUrl(''); }}
                    className="btn-ghost !min-h-11 !text-sm"
                  >
                    Cancel
                  </button>
                </form>
              </div>
            </div>
          </section>
        )}

        {(error || notice) && (
          <div
            className={`mt-5 ${error ? 'alert alert-error' : 'alert alert-success'}`}
            role={error ? 'alert' : 'status'}
          >
            <p>{error || notice}</p>
            <button
              type="button"
              className="alert-dismiss"
              onClick={() => { setError(''); setNotice(''); }}
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="toolbar mt-6">
          <label className="sr-only" htmlFor="contact-search">Search contacts</label>
          <input
            id="contact-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, company, role, or email..."
            className="field-input min-w-48 flex-1 max-md:min-w-full"
          />
          <div className="flex flex-wrap gap-1.5">
            {([
              ['ALL', 'All'],
              ['READY', 'Ready'],
              ['VERIFIED', 'Verified'],
              ['MISSING', 'Missing email']
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={`pill ${filter === value ? 'pill-active' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="toolbar-count">{filteredContacts.length} people</span>
        </div>

        {loading ? (
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex gap-3">
                  <div className="size-12 rounded-full bg-slate-100" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-1/2 rounded bg-slate-100" />
                    <div className="h-3 w-2/3 rounded bg-slate-100" />
                  </div>
                </div>
                <div className="mt-4 h-20 rounded-xl bg-slate-50" />
              </div>
            ))}
          </div>
        ) : filteredContacts.length === 0 ? (
          <div className="empty-state mt-5">
            <span className="empty-icon" aria-hidden="true"><Glyph icon={UsersRound} size={22} /></span>
            <h2 className="empty-title">
              {contacts.length ? 'No contacts match this view' : 'No contacts yet'}
            </h2>
            <p className="empty-copy">
              {contacts.length
                ? 'Try another search or filter.'
                : 'Open a company from your research matches and find its decision-makers. They will appear here automatically.'}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/companies')}
                className="btn-primary btn-sm"
              >
                Go to companies <ArrowRight />
              </button>
              <button
                type="button"
                onClick={() => navigate('/workspace')}
                className="btn-ghost btn-sm"
              >
                Run a search
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {filteredContacts.map((contact) => (
              <ContactCard
                key={contact.id}
                contact={contact}
                onSelect={toggleSelect}
                selected={selectedContacts.has(contact.id)}
              />
            ))}
          </div>
        )}
      </section>

      {selectedContacts.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 px-4 py-3 shadow-[0_-12px_40px_-24px_rgba(21,19,15,.4)] backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-neutral-700">
              <span className="font-semibold text-neutral-900">{selectedContacts.size}</span> selected for your campaign
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedContacts(new Set())}
                className="btn-ghost btn-sm"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={handleCreateCampaign}
                className="btn-primary btn-sm"
              >
                Create campaign ({selectedContacts.size}) <ArrowRight />
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
