import type { Contact } from '../lib/contacts-api';
import { emailsOf } from '../lib/contact-emails.js';
import { GitHubIcon, GmailIcon, LinkedInIcon, PhoneIcon, XIcon } from './Icons.js';
import { Glyph } from './Glyph.js';
import { Check } from 'lucide-react';

interface ContactCardProps {
  contact: Contact;
  onSelect?: (contact: Contact) => void;
  selected?: boolean;
  onPrimaryEmailChange?: (contact: Contact, email: string) => void;
  primaryEmailBusy?: boolean;
}

type ContactOutSnapshot = {
  photoUrl?: string | null;
  githubUrl?: string | null;
  twitterUrl?: string | null;
  company?: string | null;
  location?: string | null;
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function contactOutSnapshot(contact: Contact): ContactOutSnapshot | null {
  const data = contact.sourceData;
  if (!data || typeof data !== 'object') return null;
  const snapshot = (data as { contactOut?: ContactOutSnapshot }).contactOut;
  return snapshot ?? null;
}

function contactLocation(contact: Contact): string | null {
  const snapshot = contactOutSnapshot(contact);
  if (snapshot?.location) return snapshot.location;
  const data = contact.sourceData;
  if (!data || typeof data !== 'object') return null;
  const location = (data as { location?: unknown }).location;
  return typeof location === 'string' && location.trim() ? location.trim() : null;
}

export default function ContactCard({ contact, onSelect, selected, onPrimaryEmailChange, primaryEmailBusy }: ContactCardProps) {
  const snapshot = contactOutSnapshot(contact);
  const emails = emailsOf(contact);
  const confidence = contact.confidence ?? 0;
  const company = contact.companyLead?.name ?? snapshot?.company ?? null;
  const location = contactLocation(contact);
  const tone =
    confidence >= 80 ? 'bg-emerald-600' : confidence >= 60 ? 'bg-amber-500' : 'bg-neutral-400';

  return (
    <div
      onClick={onSelect ? () => onSelect(contact) : undefined}
      className={`card-glow group relative flex flex-col gap-4 p-5 text-left outline-none animate-in ${
        onSelect ? 'cursor-pointer' : ''
      } ${
        selected
          ? '!border-[#a8c594] bg-[#f3f7ef] ring-2 ring-[#8fae78]/30'
          : ''
      }`}
    >
      <div className="flex items-start gap-3">
        {snapshot?.photoUrl ? (
          <img
            src={snapshot.photoUrl}
            alt={contact.fullName}
            className="size-12 shrink-0 rounded-full border border-neutral-200 bg-neutral-100 object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="grid size-12 shrink-0 place-items-center rounded-full border border-[#cfe0bf] bg-[#eaf2e2] text-sm font-semibold text-[#3f5a36]">
            {initials(contact.fullName)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[15px] font-semibold text-neutral-900">{contact.fullName}</h2>
            {contact.emailVerified && (
              <span className="rounded-full bg-[#e2eed9] px-2 py-0.5 text-[10px] font-semibold text-[#334a2f] ring-1 ring-inset ring-[#c2d6b2]">
                Verified
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-sm text-neutral-600">{contact.position || 'Team member'}</p>
          <p className="mt-1 truncate text-xs text-neutral-500">
            {[company, location].filter(Boolean).join(' · ') || 'Company not linked'}
          </p>
        </div>
        {onSelect ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onSelect(contact);
            }}
            aria-pressed={Boolean(selected)}
            aria-label={selected ? `Deselect ${contact.fullName}` : `Select ${contact.fullName}`}
            className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8fae78] ${
              selected
                ? 'border-transparent bg-indigo-700 text-white'
                : 'border-slate-200 bg-white text-transparent group-hover:border-sky-300'
            }`}
          >
            <Glyph icon={Check} size={12} strokeWidth={3} />
          </button>
        ) : (
          <span
            aria-hidden="true"
            className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs transition ${
              selected
                ? 'border-transparent bg-indigo-700 text-white'
                : 'border-slate-200 bg-white text-transparent group-hover:border-sky-300'
            }`}
          >
            <Glyph icon={Check} size={12} strokeWidth={3} />
          </span>
        )}
      </div>

      <div className="grid gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
        {emails.length > 0 ? (
          <ul className="grid gap-1.5">
            {emails.map((email) => (
              <li key={email} className="flex min-w-0 items-center gap-2 text-sm">
                <span className="shrink-0"><GmailIcon className="size-4" /></span>
                <span className={`min-w-0 flex-1 truncate ${email === contact.email ? 'font-medium text-neutral-900' : 'text-neutral-600'}`}>
                  {email}
                </span>
                {email === contact.email && (
                  <span className="shrink-0 rounded-full bg-[#e2eed9] px-1.5 py-0.5 text-[9px] font-semibold text-[#3a5033]">Sending</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex items-center gap-2 text-sm text-neutral-500">
            <span className="shrink-0"><GmailIcon className="size-4" /></span>
            <span>Email not found yet</span>
          </div>
        )}
        {emails.length > 1 && onPrimaryEmailChange && (
          <label className="mt-0.5 flex items-center gap-2 border-t border-slate-200 pt-2 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
            Send to
            <select
              value={contact.email ?? ''}
              disabled={primaryEmailBusy}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => onPrimaryEmailChange(contact, event.target.value)}
              className="field-input field-input-sm min-w-0 flex-1"
            >
              {emails.map((email) => (
                <option key={email} value={email}>{email}</option>
              ))}
            </select>
          </label>
        )}
        {contact.phoneNumber && (
          <div className="flex items-center gap-2 text-sm text-neutral-800">
            <span className="text-neutral-400"><PhoneIcon /></span>
            <span className="truncate">{contact.phoneNumber}</span>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          {contact.linkedinUrl && (
            <a
              href={contact.linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:border-teal-400/40 hover:shadow-sm"
              aria-label={`Open ${contact.fullName} on LinkedIn`}
            >
              <LinkedInIcon />
            </a>
          )}
          {snapshot?.githubUrl && (
            <a
              href={snapshot.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:border-neutral-400 hover:shadow-sm"
              aria-label={`Open ${contact.fullName} on GitHub`}
            >
              <GitHubIcon />
            </a>
          )}
          {snapshot?.twitterUrl && (
            <a
              href={snapshot.twitterUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="grid size-8 place-items-center rounded-lg border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:border-neutral-400 hover:shadow-sm"
              aria-label={`Open ${contact.fullName} on X`}
            >
              <XIcon />
            </a>
          )}
          <span className="ml-auto text-[11px] font-medium text-neutral-500">
            {contact.confidence !== null ? `${contact.confidence}% confidence` : 'Confidence unknown'}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100">
          <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(6, Math.min(100, confidence))}%` }} />
        </div>
        <span className="text-[10px] font-medium uppercase tracking-wide text-neutral-400">
          {contact.emailSource === 'manual' ? 'Manual' : contact.sourceProvider || 'ContactOut'}
        </span>
      </div>
    </div>
  );
}
