import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, MapPin, Phone, X } from "lucide-react";
import { Glyph } from "./Glyph.js";
import {
  FacebookIcon,
  GitHubIcon,
  GmailIcon,
  GlobeIcon,
  LinkedInIcon,
  XIcon
} from "./Icons.js";
import type { OutreachContact } from "../types/research.js";

export type ContactOutProfile = {
  photoUrl?: string | null;
  location?: string | null;
  company?: string | null;
  websiteUrl?: string | null;
  githubUrl?: string | null;
  linkedinUrl?: string | null;
  twitterUrl?: string | null;
  facebookUrl?: string | null;
  confidence?: number | null;
  verified?: boolean | null;
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function sourceLabel(sourceProvider: string) {
  switch (sourceProvider) {
    case "contactout": return "ContactOut";
    case "apollo": return "Apollo";
    case "hunter": return "Hunter";
    case "wellfound": return "Wellfound";
    case "tavily": return "Web search";
    default: return sourceProvider ? sourceProvider.replace(/-/g, " ") : "Web search";
  }
}

function Avatar({ name, photoUrl }: { name: string; photoUrl?: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photoUrl]);
  if (photoUrl && !failed) {
    return (
      <img
        src={photoUrl}
        alt=""
        className="size-20 rounded-2xl border border-neutral-200 object-cover shadow-sm"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className="grid size-20 shrink-0 place-items-center rounded-2xl border border-[#d9e0cc] bg-[#eef1e6] font-display text-2xl font-semibold text-[#4f5f3c]">
      {initials(name)}
    </span>
  );
}

function SocialLink({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={label}
      aria-label={label}
      className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 shadow-sm transition hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow"
    >
      {children}
    </a>
  );
}

/**
 * Full person card shown when a decision-maker is clicked. Surfaces every
 * scraped field (role, email, phone, location, all socials, provenance) and
 * keeps brand icons in their original colors.
 */
export function PersonModal({
  contact,
  companyName,
  companyLocation,
  photoUrl,
  profile,
  evidenceUrl,
  reason,
  findingEmail,
  onClose,
  onFindEmail,
  onWrite
}: {
  contact: OutreachContact;
  companyName: string;
  companyLocation: string | null;
  photoUrl?: string | null;
  profile: ContactOutProfile | null;
  evidenceUrl?: string | null;
  reason?: string | null;
  findingEmail: boolean;
  onClose: () => void;
  onFindEmail: () => void;
  onWrite: () => void;
}) {
  const location = profile?.location ?? companyLocation ?? null;
  const company = profile?.company ?? companyName;
  const website = profile?.websiteUrl ?? null;
  const linkedin = profile?.linkedinUrl ?? contact.linkedinUrl ?? null;
  const github = profile?.githubUrl ?? null;
  const twitter = profile?.twitterUrl ?? null;
  const facebook = profile?.facebookUrl ?? null;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-neutral-950/40 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${contact.fullName} profile`}
    >
      <div
        className="my-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-neutral-200 bg-[#fbfaf6] shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="relative border-b border-neutral-200 bg-white px-5 py-5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-4 grid size-8 place-items-center rounded-lg border border-neutral-200 bg-white text-neutral-500 transition hover:bg-neutral-50"
            aria-label="Close profile"
          >
            <Glyph icon={X} size={15} />
          </button>
          <div className="flex items-start gap-4 pr-8">
            <Avatar name={contact.fullName} photoUrl={photoUrl} />
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">DECISION MAKER</p>
              <h2 className="mt-1 text-xl font-semibold tracking-[-.02em] text-neutral-900">{contact.fullName}</h2>
              <p className="mt-0.5 text-sm text-neutral-600">
                {contact.position || "Senior team member"} · {company}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {contact.emailVerified && (
                  <span className="rounded-full bg-[#eaf0e0] px-2 py-0.5 text-[10px] font-semibold text-[#4f5f3c]">Verified email</span>
                )}
                {contact.confidence !== null && (
                  <span className="rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-[10px] font-medium text-neutral-600">{contact.confidence}% confidence</span>
                )}
                <span className="rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                  {sourceLabel(contact.sourceProvider)}
                </span>
                {location && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                    <Glyph icon={MapPin} size={11} /> {location}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-4 p-5 sm:p-6">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-neutral-200 bg-white p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                <GmailIcon className="size-3.5" /> Email
              </p>
              {contact.email ? (
                <>
                  <p className="mt-1 break-all text-sm font-medium text-neutral-900">{contact.email}</p>
                  <p className="mt-0.5 text-[10px] text-neutral-500">
                    {contact.emailSource === "manual" ? "Manual entry" : sourceLabel(contact.emailSource)}
                    {contact.emailVerified ? " · verified" : ""}
                  </p>
                </>
              ) : (
                <p className="mt-1 text-sm text-neutral-500">Not found yet — use ContactOut or add it manually.</p>
              )}
            </div>
            <div className="rounded-xl border border-neutral-200 bg-white p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                <Glyph icon={Phone} size={12} /> Phone
              </p>
              <p className="mt-1 text-sm font-medium text-neutral-900">{contact.phoneNumber || "Not provided"}</p>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-white p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                <Glyph icon={FileText} size={12} /> Role
              </p>
              <p className="mt-1 text-sm font-medium text-neutral-900">{contact.position || "Senior team member"}</p>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-white p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                <Glyph icon={MapPin} size={12} /> Location
              </p>
              <p className="mt-1 text-sm font-medium text-neutral-900">{location || "Not provided"}</p>
            </div>
          </div>

          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Links</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {linkedin && (
                <SocialLink href={linkedin} label="LinkedIn">
                  <LinkedInIcon /> LinkedIn
                </SocialLink>
              )}
              {github && (
                <SocialLink href={github} label="GitHub">
                  <GitHubIcon /> GitHub
                </SocialLink>
              )}
              {twitter && (
                <SocialLink href={twitter} label="X">
                  <XIcon /> X
                </SocialLink>
              )}
              {facebook && (
                <SocialLink href={facebook} label="Facebook">
                  <FacebookIcon /> Facebook
                </SocialLink>
              )}
              {website && (
                <SocialLink href={website} label="Website">
                  <span className="text-neutral-600"><GlobeIcon /></span> Website
                </SocialLink>
              )}
              {!linkedin && !github && !twitter && !facebook && !website && (
                <p className="text-xs text-neutral-500">No public social profiles were found for this person.</p>
              )}
            </div>
          </div>

          {(evidenceUrl || reason) && (
            <div className="rounded-xl border border-[#e3e8d8] bg-[#f4f6ee] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5f7247]">How we found them</p>
              {reason && <p className="mt-1 text-xs leading-5 text-neutral-700">{reason}</p>}
              {evidenceUrl && (
                <a className="mt-1 block truncate text-[11px] font-medium text-[#4f5f3c] underline decoration-[#c3d1ab] underline-offset-2" href={evidenceUrl} target="_blank" rel="noreferrer">
                  {evidenceUrl}
                </a>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-4">
            {!contact.email && (
              <button
                type="button"
                onClick={onFindEmail}
                disabled={findingEmail}
                className="btn-primary btn-sm"
              >
                {findingEmail ? "Looking up email…" : "Find work email"}
              </button>
            )}
            <button type="button" onClick={onWrite} className={contact.email ? "btn-primary btn-sm" : "btn-secondary btn-sm"}>
              {contact.email ? "Write outreach email" : "Write email anyway"}
            </button>
            <button type="button" onClick={onClose} className="btn-ghost btn-sm ml-auto">Close</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
