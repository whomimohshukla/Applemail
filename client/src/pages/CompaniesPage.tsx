import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SiteHeader } from "../components/SiteHeader.js";
import { GmailConnectButton } from "../components/GmailConnectButton.js";
import { Glyph } from "../components/Glyph.js";
import { CompanyLogo } from "../components/CompanyLogo.js";
import { PersonModal, type ContactOutDetails } from "../components/PersonModal.js";
import { PromptEditor } from "../components/PromptEditor.js";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Expand,
  ExternalLink,
  FileText,
  Link2,
  Mail,
  MapPin,
  Paperclip,
  PenLine,
  Phone,
  Send,
  Sparkles,
  User,
  Users,
  X
} from "lucide-react";
import {
  FacebookIcon,
  GitHubIcon,
  GmailIcon,
  GlobeIcon,
  LinkedInIcon,
  PhoneIcon,
  XIcon,
  YCombinatorIcon
} from "../components/Icons.js";
import { request } from "../lib/api.js";
import type {
  CompanyDetail,
  CompanyLead,
  CompanyLeadStatus,
  EmailDraft,
  EvidenceSource,
  OutreachContact
} from "../types/research.js";

type StatusFilter = "ALL" | CompanyLeadStatus;
const statuses: CompanyLeadStatus[] = ["NEW", "WATCHING", "CONTACTED", "DISMISSED"];
const statusNames: Record<CompanyLeadStatus, string> = {
  NEW: "New",
  WATCHING: "Watching",
  CONTACTED: "Contacted",
  DISMISSED: "Dismissed"
};
const knownStatuses = new Set<string>(statuses);

function isStatus(value: string): value is CompanyLeadStatus {
  return knownStatuses.has(value);
}

function isStatusFilter(value: string): value is StatusFilter {
  return value === "ALL" || isStatus(value);
}

function statusStyle(status: CompanyLeadStatus) {
  if (status === "WATCHING") return "border-sky-200 bg-sky-50 text-sky-800";
  if (status === "CONTACTED") return "border-violet-200 bg-violet-50 text-violet-800";
  if (status === "DISMISSED") return "border-neutral-200 bg-neutral-100 text-neutral-500";
  return "border-emerald-200 bg-emerald-50 text-emerald-800";
}

function statusCardStyle(status: CompanyLeadStatus) {
  if (status === "WATCHING") return "border-sky-200 bg-sky-50 text-sky-950 ring-sky-300/50";
  if (status === "CONTACTED") return "border-violet-200 bg-violet-50 text-violet-950 ring-violet-300/50";
  if (status === "DISMISSED") return "border-slate-200 bg-slate-100 text-slate-700 ring-slate-300/50";
  return "border-emerald-200 bg-emerald-50 text-emerald-950 ring-emerald-300/50";
}

function companyHost(website: string) {
  try {
    return new URL(website).hostname.replace(/^www\./, "");
  } catch {
    return website;
  }
}

function formatDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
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

/**
 * Renders a ContactOut-style outreach line, e.g.
 * "Frontend Engineer at Circuit House Technologies • Bangalore Urban | Wellfound"
 */
function outreachTargetLine(contact: OutreachContact, companyName: string, companyLocation: string | null) {
  const position = contact.position?.trim() ?? "";
  const source = sourceLabel(contact.sourceProvider);
  if (position.includes("•")) {
    const [role, location] = position.split("•");
    const cleanRole = role.trim();
    const cleanLocation = location?.trim();
    if (cleanLocation) return `${cleanRole} • ${cleanLocation} | ${source}`;
    return cleanRole ? `${cleanRole} | ${source}` : source;
  }
  const role = position
    ? position.includes(" at ")
      ? position
      : `${position} at ${companyName}`
    : `Senior engineer at ${companyName}`;
  const location = position.includes(" at ") ? null : companyLocation;
  const segments = [role, location].filter((segment) => Boolean(segment && segment.trim().length > 0));
  return `${segments.join(" • ")} | ${source}`;
}

type ContactOutSource = {
  email?: string | null;
  position?: string | null;
  company?: string | null;
  linkedinUrl?: string | null;
  phoneNumber?: string | null;
  photoUrl?: string | null;
  githubUrl?: string | null;
  twitterUrl?: string | null;
  facebookUrl?: string | null;
  websiteUrl?: string | null;
  location?: string | null;
  confidence?: number | null;
  verified?: boolean | null;
  source?: string | null;
  creditsUsed?: number | null;
  creditsRemaining?: number | null;
  details?: ContactOutDetails | null;
};

type ContactSourceData = {
  evidenceUrl?: string | null;
  reason?: string | null;
  contactOut?: ContactOutSource | null;
};

function getContactSourceData(contact: OutreachContact | null): ContactSourceData | null {
  if (!contact?.sourceData) return null;
  return contact.sourceData as unknown as ContactSourceData;
}

function CompanyEvidence({ evidence }: { evidence: EvidenceSource[] | null }) {
  if (!evidence || evidence.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {evidence.slice(0, 4).map((source) => (
        <a
          key={source.url}
          className="max-w-full truncate rounded-md bg-[#f3f2ef] px-2 py-1 text-[10px] font-medium text-neutral-600 hover:bg-neutral-200"
          href={source.url}
          target="_blank"
          rel="noreferrer"
        >
          {source.title || "Source"}
        </a>
      ))}
    </div>
  );
}

function contactPhoto(contact: OutreachContact): string | null {
  return getContactSourceData(contact)?.contactOut?.photoUrl ?? null;
}

function ContactAvatar({ contact, size = "md" }: { contact: OutreachContact; size?: "sm" | "md" }) {
  const photo = contactPhoto(contact);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photo]);
  const dimension = size === "sm" ? "size-9 rounded-xl text-[11px]" : "size-11 rounded-xl text-xs";
  const parts = contact.fullName.trim().split(/\s+/).filter(Boolean);
  const initials = parts.length === 0
    ? "?"
    : parts.length === 1
      ? parts[0].slice(0, 2).toUpperCase()
      : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  if (photo && !failed) {
    return <img src={photo} alt="" className={`${dimension} shrink-0 border border-neutral-200 object-cover shadow-sm`} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  return <span className={`${dimension} grid shrink-0 place-items-center border border-[#d9e0cc] bg-[#eef1e6] font-semibold text-[#4f5f3c]`}>{initials}</span>;
}

export function CompaniesPage({ navigate }: { navigate: (path: string) => void }) {
  const [leads, setLeads] = useState<CompanyLead[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [page, setPage] = useState(1);
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CompanyDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [discoverNotice, setDiscoverNotice] = useState("");
  const [discovering, setDiscovering] = useState(false);

  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [personViewId, setPersonViewId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [composerEditor, setComposerEditor] = useState<null | "body" | "followUp">(null);
  const [composerError, setComposerError] = useState("");
  const [sending, setSending] = useState(false);
  const [sendNotice, setSendNotice] = useState("");
  const [findingEmailId, setFindingEmailId] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [savingManualEmail, setSavingManualEmail] = useState(false);
  const [copiedField, setCopiedField] = useState("");
  const [contactOutKey, setContactOutKey] = useState("");
  const [savingContactOutKey, setSavingContactOutKey] = useState(false);
  const [contactOutNotice, setContactOutNotice] = useState("");
  const draftRequest = useRef(0);
  const activeLeadRef = useRef<string | null>(null);
  const autoDiscoveryAttempts = useRef<Set<string>>(new Set());
  const restoredContact = useRef(false);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await request<{ leads: CompanyLead[] }>("/research/leads");
      setLeads(result.leads);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load your companies.");
    } finally {
      setLoading(false);
    }
  }, []);

  const openLead = useCallback(async (leadId: string) => {
    activeLeadRef.current = leadId;
    restoredContact.current = false;
    setSelectedLeadId(leadId);
    setDetail(null);
    setDetailLoading(true);
    setDetailError("");
    setDiscoverNotice("");
    setSelectedContactId(null);
    setDraft(null);
    setComposerError("");
    setSendNotice("");
    setManualEmail("");
    try {
      const result = await request<CompanyDetail>(`/research/leads/${encodeURIComponent(leadId)}`);
      if (activeLeadRef.current !== leadId) return;
      setDetail(result);
      // One-click flow: if this company has no people yet, start the
      // people + email discovery immediately instead of making the user ask.
      if (result.contacts.length === 0 && !autoDiscoveryAttempts.current.has(leadId)) {
        autoDiscoveryAttempts.current.add(leadId);
        void discoverPeople(leadId, result.modelId);
      }
    } catch (loadError) {
      if (activeLeadRef.current === leadId) {
        setDetailError(loadError instanceof Error ? loadError.message : "Could not load this company.");
      }
    } finally {
      if (activeLeadRef.current === leadId) setDetailLoading(false);
    }
  }, []);

  const openedInitialLead = useRef(false);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  useEffect(() => {
    if (openedInitialLead.current) return;
    const leadId = new URLSearchParams(window.location.search).get("lead");
    if (!leadId) {
      openedInitialLead.current = true;
      return;
    }
    openedInitialLead.current = true;
    void openLead(leadId);
  }, [openLead]);

  // Coming back from Gmail OAuth: reopen the same person and re-draft.
  useEffect(() => {
    if (restoredContact.current || !detail) return;
    const contactId = new URLSearchParams(window.location.search).get("contact");
    if (!contactId) return;
    const contact = detail.contacts.find((item) => item.id === contactId);
    if (!contact) return;
    restoredContact.current = true;
    selectContact(contact);
  }, [detail]);

  function closeDetail() {
    activeLeadRef.current = null;
    setSelectedLeadId(null);
    setDetail(null);
    setDetailError("");
    setSelectedContactId(null);
    setDraft(null);
    setManualEmail("");
    window.history.replaceState({}, "", "/companies");
  }

  // Full-screen company view behaves like a page: lock the list behind it,
  // contain its own scrolling, and close on Escape.
  useEffect(() => {
    if (!selectedLeadId) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [selectedLeadId]);

  useEffect(() => {
    if (!selectedLeadId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (personViewId || composerEditor) return;
      closeDetail();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLeadId, personViewId, composerEditor]);

  const filteredLeads = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return leads.filter((lead) => {
      const matchesStatus = statusFilter === "ALL" || lead.status === statusFilter;
      const matchesQuery = !normalizedQuery || [
        lead.name,
        lead.industry ?? "",
        lead.location ?? "",
        lead.website ?? "",
        lead.description ?? "",
        lead.fitReason ?? ""
      ].some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesStatus && matchesQuery;
    });
  }, [leads, query, statusFilter]);

  const COMPANIES_PER_PAGE = 10;
  const pageCount = Math.max(1, Math.ceil(filteredLeads.length / COMPANIES_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const pagedLeads = useMemo(
    () => filteredLeads.slice((currentPage - 1) * COMPANIES_PER_PAGE, currentPage * COMPANIES_PER_PAGE),
    [filteredLeads, currentPage]
  );

  // A new search or status filter starts from the first page again.
  useEffect(() => {
    setPage(1);
  }, [query, statusFilter]);

  function goToPage(next: number) {
    setPage(Math.max(1, Math.min(pageCount, next)));
    document.getElementById("companies-list")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const selectedContact = detail?.contacts.find((contact) => contact.id === selectedContactId) ?? null;
  const contactSourceData = getContactSourceData(selectedContact);
  const contactOutSource = contactSourceData?.contactOut ?? null;
  const personView = detail?.contacts.find((contact) => contact.id === personViewId) ?? null;
  const personViewSource = getContactSourceData(personView);

  const topOutreachContact = useMemo(() => {
    if (!detail) return null;
    const contacts = [...detail.contacts].sort((a, b) => (b.confidence ?? -1) - (a.confidence ?? -1));
    return contacts[0] ?? null;
  }, [detail]);
  const detailIntel = detail?.lead.enrichment ?? null;

  async function changeStatus(lead: CompanyLead, status: CompanyLeadStatus) {
    if (lead.status === status) return;
    setError("");
    setNotice("");
    setSavingIds((current) => new Set(current).add(lead.id));
    try {
      const result = await request<{ lead: CompanyLead }>(`/research/leads/${encodeURIComponent(lead.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setLeads((current) => current.map((item) => item.id === lead.id ? result.lead : item));
      setDetail((current) => current && current.lead.id === lead.id ? { ...current, lead: result.lead } : current);
      setNotice(`${result.lead.name} is now ${statusNames[status].toLowerCase()}.`);
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Could not update this company's status.");
    } finally {
      setSavingIds((current) => {
        const updated = new Set(current);
        updated.delete(lead.id);
        return updated;
      });
    }
  }

  async function discoverPeople(leadId: string, modelId: string | null) {
    setDiscovering(true);
    setDetailError("");
    setDiscoverNotice("");
    setContactOutNotice("");
    try {
      const result = await request<CompanyDetail>(`/research/leads/${encodeURIComponent(leadId)}/discover`, {
        method: "POST",
        body: JSON.stringify({ modelId: modelId ?? undefined, maxContacts: 6 })
      });
      if (activeLeadRef.current !== leadId) return;
      setDetail(result);
      setSelectedContactId(null);
      setDraft(null);
      const warning = result.warnings?.length ? ` ${result.warnings.join(" ")}` : "";
      setDiscoverNotice(`Found ${result.discovered ?? result.contacts.length} people and ${result.emailsFound ?? 0} emails.${warning}`);
    } catch (discoverError) {
      if (activeLeadRef.current === leadId) {
        setDetailError(discoverError instanceof Error ? discoverError.message : "Could not find people for this company.");
      }
    } finally {
      setDiscovering(false);
    }
  }

  async function writeDraft(contact: OutreachContact) {
    if (!selectedLeadId) return;
    const requestId = draftRequest.current + 1;
    draftRequest.current = requestId;
    setDrafting(true);
    setComposerError("");
    setSendNotice("");
    try {
      const result = await request<{ draft: EmailDraft }>(
        `/research/leads/${encodeURIComponent(selectedLeadId)}/contacts/${encodeURIComponent(contact.id)}/draft`,
        {
          method: "POST",
          body: JSON.stringify({ contactId: contact.id, modelId: detail?.modelId ?? undefined })
        }
      );
      if (draftRequest.current === requestId) setDraft(result.draft);
    } catch (draftError) {
      if (draftRequest.current === requestId) {
        setComposerError(draftError instanceof Error ? draftError.message : "Could not write an email for this contact.");
      }
    } finally {
      if (draftRequest.current === requestId) setDrafting(false);
    }
  }

  function selectContact(contact: OutreachContact) {
    draftRequest.current += 1;
    setSelectedContactId(contact.id);
    setDraft(null);
    setDrafting(false);
    setComposerError("");
    setSendNotice("");
    setManualEmail("");
    if (contact.email) void writeDraft(contact);
  }

  async function findEmail(contact: OutreachContact, email?: string) {
    if (!selectedLeadId) return;
    // Invalidate any draft that belonged to a different person.
    draftRequest.current += 1;
    setDraft(null);
    setDrafting(false);
    setSendNotice("");
    setFindingEmailId(contact.id);
    setSelectedContactId(contact.id);
    setComposerError("");
    setDiscoverNotice("");
    try {
      const result = await request<{ contact: OutreachContact; detail: CompanyDetail }>(
        `/research/leads/${encodeURIComponent(selectedLeadId)}/contacts/${encodeURIComponent(contact.id)}/email`,
        {
          method: "POST",
          body: JSON.stringify(email ? { email } : {})
        }
      );
      setDetail(result.detail);
      setDiscoverNotice(email ? `Email saved for ${result.contact.fullName}.` : `Email found for ${result.contact.fullName}.`);
      setSelectedContactId(result.contact.id);
      setDraft(null);
      setManualEmail("");
      if (result.contact.email) void writeDraft(result.contact);
    } catch (emailError) {
      setComposerError(emailError instanceof Error ? emailError.message : "Could not find an email for this contact.");
    } finally {
      setFindingEmailId("");
    }
  }

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(""), 1500);
    } catch {
      setComposerError("Could not copy to clipboard.");
    }
  }

  async function saveManualEmail() {
    if (!selectedContact) return;
    const value = manualEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setComposerError("Enter a valid email address, for example name@company.com.");
      return;
    }
    setSavingManualEmail(true);
    await findEmail(selectedContact, value);
    setSavingManualEmail(false);
  }

  async function saveContactOutKey() {
    const key = contactOutKey.trim();
    if (!key) return;
    setSavingContactOutKey(true);
    setContactOutNotice("");
    try {
      await request("/integrations/contactout/key", {
        method: "POST",
        body: JSON.stringify({ apiKey: key })
      });
      setContactOutKey("");
      setDetail((current) => current ? { ...current, contactOutConfigured: true } : current);
      if (selectedLeadId && detail) {
        if (discovering) {
          setContactOutNotice("Key saved. When the current people search finishes, click Find more people to fetch work emails.");
        } else {
          setContactOutNotice("ContactOut key saved. Searching for work emails now...");
          void discoverPeople(selectedLeadId, detail.modelId);
        }
      } else {
        setContactOutNotice("ContactOut key saved.");
      }
    } catch (keyError) {
      setContactOutNotice(keyError instanceof Error ? keyError.message : "Could not save the ContactOut key.");
    } finally {
      setSavingContactOutKey(false);
    }
  }

  async function sendEmail() {
    if (!selectedLeadId || !selectedContact || !draft) return;
    setSending(true);
    setComposerError("");
    setSendNotice("");
    try {
      await request(`/research/leads/${encodeURIComponent(selectedLeadId)}/contacts/${encodeURIComponent(selectedContact.id)}/send`, {
        method: "POST",
        body: JSON.stringify({
          subject: draft.subject,
          body: draft.body,
          followUpSubject: draft.followUpSubject,
          followUpBody: draft.followUpBody,
          followUpDays: 4
        })
      });
      const refreshed = await request<CompanyDetail>(`/research/leads/${encodeURIComponent(selectedLeadId)}`);
      setDetail(refreshed);
      setLeads((current) => current.map((item) => item.id === refreshed.lead.id ? refreshed.lead : item));
      setSendNotice(`Email sent to ${selectedContact.fullName}. A follow-up is scheduled automatically in 4 days unless they reply.`);
      setSelectedContactId(null);
      setDraft(null);
    } catch (sendError) {
      setComposerError(sendError instanceof Error ? sendError.message : "Could not send this email.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="workspace-ui min-h-screen bg-[#f7f8fb] text-neutral-900">
      <SiteHeader signedIn />
      <section className="mx-auto w-full max-w-7xl px-6 py-10 max-sm:px-4 max-sm:py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-medium tracking-[.15em] text-neutral-500">COMPANY → PEOPLE → EMAIL → FOLLOW-UP</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-.055em]">Companies &amp; outreach</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-500">Open a company to find its senior people, get their work emails, write a personalized email from your resume, send it, and schedule the follow-up — all in one place.</p>
          </div>
          <button type="button" onClick={() => navigate("/workspace")} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-neutral-900 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 hover:shadow-md">
            Find more companies
          </button>
        </div>

        <nav className="mt-6 grid grid-cols-4 gap-2 max-sm:grid-cols-2" aria-label="Outreach flow">
          {[
            ["01", "Search", "Resume + prompt"],
            ["02", "Company", "Pick a match"],
            ["03", "People", "Find emails"],
            ["04", "Send", "Follow-up scheduled"]
          ].map(([number, title, caption]) => (
            <div key={number} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
              <p className="text-[10px] font-semibold text-indigo-600">{number}</p>
              <p className="mt-0.5 text-xs font-semibold text-neutral-800">{title}</p>
              <p className="text-[10px] text-neutral-500">{caption}</p>
            </div>
          ))}
        </nav>

        <div className="mt-7 grid grid-cols-4 gap-3 max-sm:grid-cols-2">
          {statuses.map((status) => (
            <button
              key={status}
              className={`rounded-2xl border p-4 text-left shadow-sm hover:-translate-y-0.5 hover:shadow-md ${statusCardStyle(status)} ${statusFilter === status ? "ring-2" : ""}`}
              onClick={() => setStatusFilter((current) => current === status ? "ALL" : status)}
            >
              <span className="block text-2xl font-semibold tracking-tight">{leads.filter((lead) => lead.status === status).length}</span>
              <span className="mt-1 block text-xs text-neutral-500">{statusNames[status]}</span>
            </button>
          ))}
        </div>

        {error && <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-rose-200 border-l-4 border-l-rose-500 bg-rose-50 px-4 py-3 text-sm text-rose-950 shadow-sm" role="alert"><p>{error}</p><button className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100" onClick={() => setError("")}>Dismiss</button></div>}
        {notice && <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-emerald-200 border-l-4 border-l-emerald-500 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 shadow-sm" role="status"><p>{notice}</p><button className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100" onClick={() => setNotice("")}>Dismiss</button></div>}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="company-search">Search companies</label>
          <input
            id="company-search"
            className="h-11 min-w-48 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm outline-none shadow-sm focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10 max-sm:min-w-full"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, industry, location..."
          />
          <label className="sr-only" htmlFor="company-status-filter">Filter by status</label>
          <select
            id="company-status-filter"
            className="h-11 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10"
            value={statusFilter}
            onChange={(event) => {
              if (isStatusFilter(event.target.value)) setStatusFilter(event.target.value);
            }}
          >
            <option value="ALL">All statuses</option>
            {statuses.map((status) => <option value={status} key={status}>{statusNames[status]}</option>)}
          </select>
          <span className="ml-auto text-sm font-medium text-slate-500">
            Showing {filteredLeads.length === 0 ? 0 : (currentPage - 1) * COMPANIES_PER_PAGE + 1}–{Math.min(currentPage * COMPANIES_PER_PAGE, filteredLeads.length)} of {filteredLeads.length} companies
          </span>
        </div>

        {loading ? (
          <div className="mt-4 rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm" role="status" aria-busy="true">
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-indigo-50">
              <span className="size-6 animate-spin rounded-full border-[2.5px] border-indigo-200 border-t-indigo-700" />
            </span>
            <p className="mt-4 text-base font-semibold text-slate-800">Loading your company list</p>
            <p className="mt-1 text-sm text-slate-500">Gathering your saved companies and evidence.</p>
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm">
            <h2 className="font-display text-xl font-semibold tracking-tight">{leads.length ? "No matching companies" : "Your company list is ready"}</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-neutral-500">
              {leads.length
                ? "Try another search or status filter."
                : "Run a search from the Research page. Matches are saved here so you can find people and send outreach."}
            </p>
            {!leads.length && <button className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-neutral-900 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800" onClick={() => navigate("/workspace")}>Start company research</button>}
          </div>
        ) : (
          <ul id="companies-list" className="mt-4 grid scroll-mt-24 grid-cols-1 gap-3 lg:grid-cols-2">
            {pagedLeads.map((lead, index) => {
              const intel = lead.enrichment ?? null;
              return (
              <li key={lead.id} data-reveal style={{ transitionDelay: `${(index % 4) * 55}ms` }} className="card-dark border-dark flex min-w-0 flex-col overflow-hidden p-0">
                <div className="flex flex-1 flex-col gap-3 p-5">
                  <div className="flex items-start gap-3">
                    <CompanyLogo name={lead.name} website={lead.website} logoUrl={intel?.logoUrl ?? null} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="break-words text-base font-semibold text-neutral-900">{lead.name}</h2>
                        {intel?.ycBatch && <span className="inline-flex items-center gap-1 rounded-full bg-[#f26625] px-1.5 py-0.5 text-[9px] font-bold uppercase text-white"><YCombinatorIcon className="size-2.5 rounded-[2px]" /> YC {intel.ycBatch}</span>}
                        {lead.remoteFriendly === true && <span className="rounded-full bg-[#eaf0e0] px-1.5 py-0.5 text-[9px] font-semibold text-[#4f5f3c]">Remote</span>}
                      </div>
                      <p className="mt-1 text-xs text-neutral-500">{[lead.industry, lead.location, lead.teamSize ? `~${lead.teamSize} people` : ""].filter(Boolean).join(" · ") || "Company details unverified"}</p>
                      {intel?.fundingStage && <p className="mt-1 text-[10px] font-medium text-[#7a6423]">{intel.fundingStage}{intel.fundingTotal ? ` · ${intel.fundingTotal} raised` : ""}</p>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {lead.score !== null && <span className="rounded-lg border border-[#dbe3d0] bg-[#f7f9f2] px-2.5 py-1 text-xs font-bold text-neutral-800">{lead.score}<span className="text-[9px] font-medium text-neutral-500">/100</span></span>}
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusStyle(lead.status)}`}>{statusNames[lead.status]}</span>
                    </div>
                  </div>
                  {lead.website && <a className="truncate text-xs text-neutral-500 underline decoration-neutral-300 underline-offset-4" href={lead.website} target="_blank" rel="noreferrer">{companyHost(lead.website)}</a>}
                  {lead.description && <p className="line-clamp-2 text-xs leading-5 text-neutral-600">{lead.description}</p>}
                  {lead.fitReason && <p className="line-clamp-2 text-xs leading-5 text-neutral-600"><span className="font-semibold text-neutral-700">Why it fits: </span>{lead.fitReason}</p>}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {intel?.linkedinUrl && <a className="rounded-md bg-[#e8f0fa] px-2 py-1 text-[10px] font-semibold text-[#0A66C2]" href={intel.linkedinUrl} target="_blank" rel="noreferrer">LinkedIn</a>}
                    {intel?.wellfoundUrl && <a className="rounded-md bg-[#eef1e6] px-2 py-1 text-[10px] font-semibold text-[#4f5f3c]" href={intel.wellfoundUrl} target="_blank" rel="noreferrer">Wellfound</a>}
                    {intel?.ycUrl && <a className="rounded-md bg-[#fdeee6] px-2 py-1 text-[10px] font-semibold text-[#b4522f]" href={intel.ycUrl} target="_blank" rel="noreferrer">YC profile</a>}
                    {intel?.careersUrl && <a className="rounded-md bg-[#f2f0e9] px-2 py-1 text-[10px] font-semibold text-neutral-600" href={intel.careersUrl} target="_blank" rel="noreferrer">Careers</a>}
                    {(intel?.jobBoardUrls ?? []).slice(0, 2).map((url) => <a key={url} className="rounded-md bg-[#eef1e6] px-2 py-1 text-[10px] font-semibold text-[#4f5f3c]" href={url} target="_blank" rel="noreferrer">Open role</a>)}
                  </div>
                  <CompanyEvidence evidence={lead.evidence} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200/70 bg-[#fbfaf6] px-5 py-3">
                  <select
                    aria-label={`Status for ${lead.name}`}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-800 outline-none focus:border-[#a4b885] disabled:opacity-60"
                    value={lead.status}
                    disabled={savingIds.has(lead.id)}
                    onChange={(event) => {
                      if (isStatus(event.target.value)) void changeStatus(lead, event.target.value);
                    }}
                  >
                    {statuses.map((status) => <option value={status} key={status}>{statusNames[status]}</option>)}
                  </select>
                  <button
                    type="button"
                    onClick={() => void openLead(lead.id)}
                    className="btn-primary btn-xs"
                  >
                    Find people &amp; email <Glyph icon={ArrowRight} size={13} />
                  </button>
                </div>
              </li>
              );
            })}
          </ul>
        )}

        {!loading && filteredLeads.length > 0 && pageCount > 1 && (
          <nav className="mt-6 flex flex-wrap items-center justify-center gap-2" aria-label="Company pages">
            <button
              type="button"
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage === 1}
              className="btn-ghost btn-sm disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            {pageCount <= 8 ? (
              Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => (
                <button
                  key={pageNumber}
                  type="button"
                  onClick={() => goToPage(pageNumber)}
                  aria-current={pageNumber === currentPage ? "page" : undefined}
                  className={`${pageNumber === currentPage ? "btn-primary" : "btn-ghost"} btn-sm !min-w-10`}
                >
                  {pageNumber}
                </button>
              ))
            ) : (
              <span className="px-3 text-sm font-medium text-neutral-600">Page {currentPage} of {pageCount}</span>
            )}
            <button
              type="button"
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage === pageCount}
              className="btn-ghost btn-sm disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </nav>
        )}
      </section>

      {selectedLeadId && createPortal(
        <div
          className="company-overlay fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-[#f6f4ee]"
          role="dialog"
          aria-modal="true"
          aria-label="Company details and outreach"
        >
          <div className="company-page-enter min-h-full">
            <header className="sticky top-0 z-20 border-b border-neutral-200/80 bg-[#f6f4ee]/92 backdrop-blur-xl">
              <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
                <button
                  type="button"
                  onClick={closeDetail}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 shadow-sm transition hover:-translate-x-0.5 hover:border-[#a4b885] hover:text-[#4f5f3c]"
                >
                  <Glyph icon={ArrowLeft} size={14} /> Back to companies
                </button>
                <div className="hidden h-7 w-px bg-neutral-200 sm:block" />
                <CompanyLogo name={detail?.lead.name ?? "Company"} website={detail?.lead.website ?? null} logoUrl={detail?.lead.enrichment?.logoUrl ?? null} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-display text-lg font-semibold tracking-[-.035em]">{detail?.lead.name ?? "Loading company…"}</h2>
                    {detail && detail.lead.score !== null && (
                      <span className="rounded-md border border-[#dbe3d0] bg-white px-2 py-0.5 text-[11px] font-bold text-neutral-800">{detail.lead.score}<span className="font-medium text-neutral-500"> /100 fit</span></span>
                    )}
                    {detail && (
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusStyle(detail.lead.status)}`}>{statusNames[detail.lead.status]}</span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-neutral-500">
                    {detail
                      ? [detail.lead.industry, detail.lead.location, detail.lead.website ? companyHost(detail.lead.website) : ""].filter(Boolean).join(" · ") || "Company research & outreach"
                      : "Loading company details and people…"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeDetail}
                  className="grid size-10 shrink-0 place-items-center rounded-xl border border-neutral-200 bg-white text-neutral-500 shadow-sm transition hover:rotate-90 hover:text-neutral-900"
                  aria-label="Close company"
                >
                  <Glyph icon={X} size={18} />
                </button>
              </div>
            </header>

            <div className="mx-auto grid w-full max-w-5xl gap-5 px-4 py-5 sm:px-6 sm:py-7">
              {detailLoading ? (
                <div className="grid gap-4" role="status" aria-busy="true" aria-live="polite">
                  <div className="animate-pulse rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="size-12 rounded-xl bg-neutral-200" />
                      <div className="min-w-0 flex-1">
                        <div className="h-4 w-40 max-w-full rounded bg-neutral-200" />
                        <div className="mt-2 h-3 w-64 max-w-full rounded bg-neutral-100" />
                      </div>
                      <div className="h-8 w-20 rounded-lg bg-neutral-100" />
                    </div>
                    <div className="mt-5 grid gap-2">
                      <div className="h-3 w-full rounded bg-neutral-100" />
                      <div className="h-3 w-11/12 rounded bg-neutral-100" />
                      <div className="h-3 w-3/4 rounded bg-neutral-100" />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 px-1 text-xs font-medium text-neutral-500">
                    <span className="size-4 animate-spin rounded-full border-2 border-neutral-300 border-t-[#5f7243]" />
                    Opening company details, people and work emails…
                  </div>
                  <div className="grid animate-pulse gap-3 sm:grid-cols-2">
                    {[0, 1, 2, 3].map((item) => (
                      <div key={item} className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
                        <div className="flex items-center gap-3">
                          <div className="size-11 rounded-xl bg-neutral-200" />
                          <div className="min-w-0 flex-1">
                            <div className="h-3.5 w-32 max-w-full rounded bg-neutral-200" />
                            <div className="mt-2 h-3 w-44 max-w-full rounded bg-neutral-100" />
                          </div>
                        </div>
                        <div className="mt-4 h-8 w-full rounded-lg bg-neutral-100" />
                        <div className="mt-3 flex gap-1.5">
                          <div className="size-7 rounded-md bg-neutral-100" />
                          <div className="size-7 rounded-md bg-neutral-100" />
                          <div className="ml-auto h-7 w-20 rounded-md bg-neutral-100" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : detailError && !detail ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-950" role="alert">{detailError}</div>
              ) : detail ? (
                <>
                  {sendNotice && (
                    <div className="rounded-xl border border-emerald-200 border-l-4 border-l-emerald-500 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-950 shadow-sm" role="status">
                      {sendNotice}
                    </div>
                  )}
                  <section className="company-panel-in overflow-hidden rounded-3xl border border-neutral-200 bg-white shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-100 bg-[#fbfaf6] p-5 sm:p-6">
                      <div className="min-w-0">
                        <p className="eyebrow">Company profile</p>
                        <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-[-.045em] text-neutral-900">{detail.lead.name}</h2>
                        <p className="mt-1 text-xs text-neutral-500">
                          {[
                            detail.lead.industry,
                            detail.lead.location,
                            detail.lead.teamSize ? `~${detail.lead.teamSize} people` : "",
                            detail.lead.remoteFriendly === true ? "Remote friendly" : ""
                          ].filter(Boolean).join(" · ") || "Company details are still being verified"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-medium ${statusStyle(detail.lead.status)}`}>{statusNames[detail.lead.status]}</span>
                        {detail.lead.score !== null && <span className="rounded-full border border-[#dbe3d0] bg-white px-2.5 py-1 text-[11px] font-bold text-neutral-800">{detail.lead.score}<span className="font-medium text-neutral-500"> /100 fit</span></span>}
                        {detail.lead.website && (
                          <a href={detail.lead.website} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 shadow-sm transition hover:-translate-y-0.5 hover:border-[#a4b885] hover:text-[#4f5f3c]">
                            Website <Glyph icon={ExternalLink} size={12} />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                      <div className="min-w-0">
                        {detail.lead.description && <p className="text-sm leading-6 text-neutral-700">{detail.lead.description}</p>}
                        {detail.lead.fitReason && <p className="mt-3 text-sm leading-6 text-neutral-600"><span className="font-semibold text-neutral-800">Why it fits: </span>{detail.lead.fitReason}</p>}
                        {detailIntel?.matchReasons && detailIntel.matchReasons.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {detailIntel.matchReasons.slice(0, 6).map((reason) => (
                              <span key={reason} className="rounded-full bg-[#f2f4ec] px-2.5 py-1 text-[10px] font-medium text-[#55613f]">{reason}</span>
                            ))}
                          </div>
                        )}
                        {detailIntel?.hiringSignals && (
                          <p className="mt-3 rounded-xl border border-[#e9d9a6] bg-[#fdf6e3] px-3 py-2 text-xs leading-5 text-[#7a6423]"><span className="font-semibold">Hiring signal: </span>{detailIntel.hiringSignals}</p>
                        )}
                        {topOutreachContact && (
                          <p className="mt-3 text-sm leading-5 text-neutral-600">{outreachTargetLine(topOutreachContact, detail.lead.name, detail.lead.location)}</p>
                        )}
                        {detail.prompt && <p className="mt-3 rounded-xl bg-[#f7f6f3] px-3 py-2 text-[11px] leading-5 text-neutral-500"><span className="font-semibold text-neutral-600">Your search intent: </span>{detail.prompt}</p>}
                        <div className="mt-3">
                          <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">SOURCES</p>
                          <CompanyEvidence evidence={detail.lead.evidence} />
                        </div>
                      </div>

                      <div className="grid min-w-0 gap-3 content-start">
                        <div className="rounded-2xl border border-neutral-200 bg-[#fbfaf6] p-4">
                          <p className="flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[.14em] text-neutral-500"><Glyph icon={Building2} size={12} /> SNAPSHOT</p>
                          <dl className="mt-2.5 grid gap-2 text-[11px]">
                            {[
                              ["Industry", detail.lead.industry],
                              ["Location", detail.lead.location],
                              ["Team size", detail.lead.teamSize ? `~${detail.lead.teamSize} people` : null],
                              ["Stage", detailIntel?.fundingStage],
                              ["Raised", detailIntel?.fundingTotal],
                              ["Y Combinator", detailIntel?.ycBatch ? `YC ${detailIntel.ycBatch}` : null],
                              ["Found", detail.lead.timesFound > 1 ? `${detail.lead.timesFound}× across searches` : "First search"]
                            ].filter(([, value]) => Boolean(value)).map(([label, value]) => (
                              <div key={label as string} className="flex items-start justify-between gap-3">
                                <dt className="text-neutral-500">{label}</dt>
                                <dd className="min-w-0 text-right font-medium text-neutral-800">{value}</dd>
                              </div>
                            ))}
                          </dl>
                          {detailIntel?.investors && detailIntel.investors.length > 0 && (
                            <p className="mt-3 border-t border-neutral-200 pt-2 text-[11px] leading-5 text-neutral-600"><span className="font-semibold text-neutral-800">Investors: </span>{detailIntel.investors.join(", ")}</p>
                          )}
                        </div>

                        {([
                          { label: "Website", url: detail.lead.website },
                          { label: "LinkedIn", url: detailIntel?.linkedinUrl },
                          { label: "Wellfound", url: detailIntel?.wellfoundUrl },
                          { label: "Y Combinator", url: detailIntel?.ycUrl },
                          { label: "Careers", url: detailIntel?.careersUrl },
                          ...(detailIntel?.jobBoardUrls ?? []).map((url) => ({ label: "Open role", url }))
                        ].filter((link) => Boolean(link.url))).length > 0 && (
                          <div className="rounded-2xl border border-neutral-200 bg-white p-4">
                            <p className="flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[.14em] text-neutral-500"><Glyph icon={Link2} size={12} /> LINKS</p>
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {([
                                { label: "Website", url: detail.lead.website },
                                { label: "LinkedIn", url: detailIntel?.linkedinUrl },
                                { label: "Wellfound", url: detailIntel?.wellfoundUrl },
                                { label: "Y Combinator", url: detailIntel?.ycUrl },
                                { label: "Careers", url: detailIntel?.careersUrl },
                                ...(detailIntel?.jobBoardUrls ?? []).map((url) => ({ label: "Open role", url }))
                              ].filter((link) => Boolean(link.url))).map((link) => (
                                <a key={`${link.label}-${link.url}`} href={link.url!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-[#f2f0e9] px-2.5 py-1.5 text-[10px] font-semibold text-neutral-700 transition hover:bg-[#e8ede0] hover:text-[#4f5f3c]">
                                  {link.label} <Glyph icon={ExternalLink} size={10} />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}

                        {detailIntel?.founders && detailIntel.founders.length > 0 && (
                          <div className="rounded-2xl border border-neutral-200 bg-white p-4">
                            <p className="flex items-center gap-1.5 font-mono text-[9px] font-semibold tracking-[.14em] text-neutral-500"><Glyph icon={Users} size={12} /> FOUNDERS &amp; LEADERSHIP</p>
                            <ul className="mt-2.5 grid gap-2">
                              {detailIntel.founders.slice(0, 6).map((founder) => (
                                <li key={`${founder.name}-${founder.role}`} className="flex items-center gap-2">
                                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#eef1e6] text-[10px] font-bold text-[#4f5f3c]">
                                    {founder.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}
                                  </span>
                                  <span className="min-w-0">
                                    <span className="block truncate text-[11px] font-semibold text-neutral-800">{founder.name}</span>
                                    <span className="block truncate text-[10px] text-neutral-500">{founder.role || "Founder"}</span>
                                  </span>
                                  {founder.linkedinUrl && (
                                    <a className="ml-auto shrink-0 rounded p-0.5 transition hover:opacity-80" href={founder.linkedinUrl} target="_blank" rel="noreferrer" aria-label={`Open ${founder.name} on LinkedIn`}>
                                      <LinkedInIcon />
                                    </a>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-[#fbfaf6] px-4 py-3 text-[11px] text-neutral-500">
                          <span className="inline-flex items-center gap-1.5"><Glyph icon={Calendar} size={12} /> First seen</span>
                          <span className="font-medium text-neutral-700">{formatDate(detail.lead.firstSeenAt) || "—"}</span>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">STEP 3</p>
                        <h3 className="mt-1 text-base font-semibold">People &amp; work emails</h3>
                        <p className="mt-1 text-xs leading-5 text-neutral-500">A research agent finds founders, executives, and senior team members from public sources, then ContactOut resolves their work email.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => selectedLeadId && void discoverPeople(selectedLeadId, detail?.modelId ?? null)}
                        disabled={discovering}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-neutral-900 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {discovering && <span className="size-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                        {discovering ? "Finding people..." : detail.contacts.length > 0 ? "Find more people" : "Find decision makers"}
                      </button>
                    </div>

                    {!detail.contactOutConfigured && (
                      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-[11px] leading-5 text-amber-900">
                        <p className="font-semibold">Add ContactOut to fetch work emails</p>
                        <p className="mt-1">People and LinkedIn profiles are still found without it. Paste your ContactOut API key here to turn on email lookup without leaving this flow. Sandbox/demo keys only return sample data.</p>
                        <form
                          className="mt-2 flex flex-wrap items-center gap-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void saveContactOutKey();
                          }}
                        >
                          <input
                            type="password"
                            value={contactOutKey}
                            onChange={(event) => setContactOutKey(event.target.value)}
                            placeholder="ContactOut API key"
                            className="h-9 min-w-52 flex-1 rounded-lg border border-amber-300 bg-white px-3 text-xs outline-none focus:border-amber-500 focus:ring-4 focus:ring-amber-100"
                            autoComplete="off"
                          />
                          <button
                            type="submit"
                            disabled={savingContactOutKey || !contactOutKey.trim()}
                            className="inline-flex min-h-9 items-center rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                          >
                            {savingContactOutKey ? "Saving..." : "Save key"}
                          </button>
                        </form>
                        {contactOutNotice && <p className="mt-2 font-medium">{contactOutNotice}</p>}
                      </div>
                    )}
                    {detail.contactOutConfigured && !detail.contactOutSandbox && contactOutNotice && (
                      <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-5 text-emerald-900" role="status">{contactOutNotice}</p>
                    )}
                    {!detail.premium && (
                      <>
                        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-[11px] leading-5 text-amber-900">
                          <p className="font-semibold">Full Access required for email lookups</p>
                          <p className="mt-1">Unlock verified work emails, phone numbers, and sending with Full Access.</p>
                          <button
                            type="button"
                            onClick={() => navigate("/billing")}
                            className="inline-flex min-h-9 items-center rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                          >
                            Upgrade now
                          </button>
                        </div>
                        <form
                          className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-[11px] leading-5 text-amber-900"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void saveContactOutKey();
                          }}
                        >
                          <p className="font-semibold text-xs text-amber-900 mt-1">Even with a key, email lookups require Full Access.</p>
                          <input
                            type="password"
                            value={contactOutKey}
                            onChange={(event) => setContactOutKey(event.target.value)}
                            placeholder="ContactOut API key"
                            className="h-9 min-w-52 flex-1 rounded-lg border border-amber-300 bg-white px-3 text-xs outline-none focus:border-amber-500 focus:ring-4 focus:ring-amber-100"
                            autoComplete="off"
                          />
                          <button
                            type="submit"
                            disabled={!contactOutKey.trim()}
                            className="inline-flex min-h-9 items-center rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                          >
                            Save key
                          </button>
                        </form>
                      </>
                    )}
                    {detail.premium && detail.contactOutConfigured && !detail.contactOutSandbox && contactOutNotice && (
                      <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-5 text-emerald-900" role="status">{contactOutNotice}</p>
                    )}
                    {discoverNotice && <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-5 text-emerald-900" role="status">{discoverNotice}</p>}
                    {detailError && detail && <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-5 text-rose-900" role="alert">{detailError}</p>}

                    {detail.contacts.length === 0 ? (
                      <p className="mt-4 rounded-lg border border-dashed border-slate-300 bg-[#fdfdfc] px-4 py-6 text-center text-xs leading-5 text-neutral-500">
                        No people found yet. Select “Find decision makers” to search public team pages and LinkedIn profiles.
                      </p>
                    ) : (
                      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                        {detail.contacts.map((contact, index) => {
                          const social = getContactSourceData(contact)?.contactOut;
                          const hasEmail = Boolean(contact.email);
                          return (
                            <li
                              key={contact.id}
                              className={`company-card-in group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${
                                hasEmail ? "border-[#d7e0c8]" : "border-neutral-200"
                              } ${selectedContactId === contact.id ? "ring-2 ring-[#a4b885]/50" : ""}`}
                              style={{ animationDelay: `${index * 45}ms` }}
                            >
                              <button type="button" onClick={() => setPersonViewId(contact.id)} className="flex min-w-0 flex-1 items-start gap-3 p-4 text-left">
                                <ContactAvatar contact={contact} />
                                <span className="min-w-0 flex-1">
                                  <span className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-sm font-semibold text-neutral-900">{contact.fullName}</span>
                                    {contact.emailVerified && (
                                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#eaf0e0] px-1.5 py-0.5 text-[9px] font-semibold text-[#4f5f3c]">
                                        <Glyph icon={Check} size={9} strokeWidth={3} /> Verified
                                      </span>
                                    )}
                                  </span>
                                  <span className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-neutral-600">{contact.position || "Senior team member"}</span>
                                  <span className={`mt-2 flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] ${hasEmail ? "bg-[#f4f6ee] font-medium text-[#41502f]" : "bg-neutral-100 text-neutral-500"}`}>
                                    <Glyph icon={Mail} size={11} />
                                    <span className="min-w-0 flex-1 truncate">{contact.email || "Email not found yet"}</span>
                                  </span>
                                </span>
                                <Glyph icon={ArrowRight} size={14} />
                              </button>
                              <div className="flex flex-wrap items-center gap-1.5 border-t border-neutral-100 bg-[#fbfaf6]/70 px-3 py-2">
                                {social?.linkedinUrl || contact.linkedinUrl ? (
                                  <a href={social?.linkedinUrl ?? contact.linkedinUrl ?? "#"} target="_blank" rel="noreferrer" aria-label="LinkedIn" className="grid size-7 place-items-center rounded-md border border-neutral-200 bg-white transition hover:border-[#0A66C2]/40 hover:bg-[#e8f0fa]"><LinkedInIcon /></a>
                                ) : null}
                                {social?.githubUrl ? (
                                  <a href={social.githubUrl} target="_blank" rel="noreferrer" aria-label="GitHub" className="grid size-7 place-items-center rounded-md border border-neutral-200 bg-white transition hover:bg-neutral-50"><GitHubIcon /></a>
                                ) : null}
                                {social?.twitterUrl ? (
                                  <a href={social.twitterUrl} target="_blank" rel="noreferrer" aria-label="X" className="grid size-7 place-items-center rounded-md border border-neutral-200 bg-white transition hover:bg-neutral-50"><XIcon /></a>
                                ) : null}
                                {social?.facebookUrl ? (
                                  <a href={social.facebookUrl} target="_blank" rel="noreferrer" aria-label="Facebook" className="grid size-7 place-items-center rounded-md border border-neutral-200 bg-white transition hover:bg-[#e7f0fe]"><FacebookIcon /></a>
                                ) : null}
                                {social?.websiteUrl ? (
                                  <a href={social.websiteUrl} target="_blank" rel="noreferrer" aria-label="Website" className="grid size-7 place-items-center rounded-md border border-neutral-200 bg-white text-neutral-600 transition hover:bg-neutral-50"><GlobeIcon /></a>
                                ) : null}
                                {!hasEmail ? (
                                  <button
                                    type="button"
                                    onClick={() => void findEmail(contact)}
                                    disabled={findingEmailId === contact.id}
                                    className="ml-auto rounded-lg bg-neutral-900 px-2.5 py-1.5 text-[10px] font-semibold text-white transition hover:bg-neutral-700 disabled:opacity-50"
                                  >
                                    {findingEmailId === contact.id ? "Finding…" : "Find email"}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => selectContact(contact)}
                                    className="ml-auto rounded-lg bg-[#5f7247] px-2.5 py-1.5 text-[10px] font-semibold text-white transition hover:bg-[#4f5f3c]"
                                  >
                                    Send email
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>

                  {selectedContact && (
                    <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
                      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 bg-[#fbfaf6] px-5 py-4">
                        <div className="min-w-0">
                          <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">STEP 4 · OUTREACH COMPOSER</p>
                          <h3 className="mt-1 truncate text-base font-semibold text-neutral-900">Email {selectedContact.fullName}</h3>
                          <p className="mt-0.5 truncate text-xs text-neutral-500">Personalized from your resume, this company, and {selectedContact.firstName}'s role.</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPersonViewId(selectedContact.id)}
                            className="btn-secondary btn-xs"
                          >
                            <Glyph icon={User} size={13} /> Profile
                          </button>
                          <button
                            type="button"
                            onClick={() => void writeDraft(selectedContact)}
                            disabled={drafting}
                            className="btn-primary btn-xs"
                          >
                            <Glyph icon={Sparkles} size={13} /> {drafting ? "Writing…" : draft ? "Rewrite" : "Write draft"}
                          </button>
                        </div>
                      </header>

                      <div className="grid lg:grid-cols-[268px_minmax(0,1fr)]">
                        <aside className="border-b border-neutral-200 bg-[#fbfaf6] p-4 lg:border-b-0 lg:border-r">
                          <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm">
                            <div className="flex items-start gap-3">
                              <ContactAvatar contact={selectedContact} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-neutral-900">{selectedContact.fullName}</p>
                                <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-neutral-600">{selectedContact.position || "Senior team member"}</p>
                                <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#f1f3ea] px-2 py-0.5 text-[9px] font-semibold text-[#4f5f3c]">
                                  {sourceLabel(selectedContact.sourceProvider)}
                                  {selectedContact.confidence !== null ? ` · ${selectedContact.confidence}%` : ""}
                                </span>
                              </div>
                            </div>

                            <dl className="mt-3 grid gap-2 border-t border-neutral-100 pt-3 text-[11px]">
                              <div className="flex items-start gap-2">
                                <dt className="mt-0.5 text-neutral-400"><Glyph icon={Mail} size={13} /></dt>
                                <dd className="min-w-0 flex-1">
                                  {selectedContact.email ? (
                                    <span className="flex items-center gap-1.5">
                                      <span className="min-w-0 flex-1 truncate font-medium text-neutral-800">{selectedContact.email}</span>
                                      <button type="button" onClick={() => void copyValue("email", selectedContact.email!)} className="shrink-0 text-neutral-400 hover:text-neutral-700" aria-label="Copy email">
                                        <Glyph icon={copiedField === "email" ? Check : Copy} size={12} />
                                      </button>
                                    </span>
                                  ) : (
                                    <span className="text-neutral-400">Email not found yet</span>
                                  )}
                                </dd>
                              </div>
                              <div className="flex items-start gap-2">
                                <dt className="mt-0.5 text-neutral-400"><Glyph icon={Building2} size={13} /></dt>
                                <dd className="min-w-0 flex-1 truncate font-medium text-neutral-800">{contactOutSource?.details?.company?.name ?? contactOutSource?.company ?? detail.lead.name}</dd>
                              </div>
                              <div className="flex items-start gap-2">
                                <dt className="mt-0.5 text-neutral-400"><Glyph icon={MapPin} size={13} /></dt>
                                <dd className="min-w-0 flex-1 truncate text-neutral-700">{contactOutSource?.details?.location ?? contactOutSource?.location ?? detail.lead.location ?? "Location not provided"}</dd>
                              </div>
                              {(selectedContact.phoneNumber || contactOutSource?.details?.phones?.[0]) && (
                                <div className="flex items-start gap-2">
                                  <dt className="mt-0.5 text-neutral-400"><Glyph icon={Phone} size={13} /></dt>
                                  <dd className="min-w-0 flex-1 truncate font-medium text-neutral-800">{selectedContact.phoneNumber || contactOutSource?.details?.phones?.[0]}</dd>
                                </div>
                              )}
                            </dl>

                            {contactOutSource?.details?.summary && (
                              <p className="mt-3 line-clamp-4 border-t border-neutral-100 pt-3 text-[11px] leading-5 text-neutral-600">{contactOutSource.details.summary}</p>
                            )}
                            {(contactOutSource?.details?.skills?.length ?? 0) > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {contactOutSource?.details?.skills?.slice(0, 6).map((skill) => (
                                  <span key={skill} className="rounded-md bg-[#eef1e6] px-1.5 py-0.5 text-[10px] font-medium text-[#4f5f3c]">{skill}</span>
                                ))}
                              </div>
                            )}

                            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-neutral-100 pt-3">
                              {[
                                { url: contactOutSource?.linkedinUrl ?? selectedContact.linkedinUrl, label: "LinkedIn", icon: <LinkedInIcon />, hover: "hover:bg-[#e8f0fa]" },
                                { url: contactOutSource?.githubUrl, label: "GitHub", icon: <GitHubIcon />, hover: "hover:bg-neutral-100" },
                                { url: contactOutSource?.twitterUrl, label: "X", icon: <XIcon />, hover: "hover:bg-neutral-100" },
                                { url: contactOutSource?.facebookUrl, label: "Facebook", icon: <FacebookIcon />, hover: "hover:bg-[#e7f0fe]" },
                                { url: contactOutSource?.websiteUrl, label: "Website", icon: <span className="text-neutral-600"><GlobeIcon /></span>, hover: "hover:bg-neutral-100" }
                              ].filter((link) => Boolean(link.url)).map((link) => (
                                <a
                                  key={link.label}
                                  href={link.url!}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label={link.label}
                                  title={link.label}
                                  className={`grid size-8 place-items-center rounded-lg border border-neutral-200 bg-white transition ${link.hover}`}
                                >
                                  {link.icon}
                                </a>
                              ))}
                            </div>
                          </div>

                          <div className="mt-3 rounded-xl border border-neutral-200 bg-white p-3">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Company</p>
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              <CompanyLogo name={detail.lead.name} website={detail.lead.website} logoUrl={detail.lead.enrichment?.logoUrl ?? null} size="sm" />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-neutral-900">{detail.lead.name}</p>
                                <p className="truncate text-[10px] text-neutral-500">{detail.lead.industry || "Company"}</p>
                              </div>
                            </div>
                            {detail.lead.website && (
                              <a className="mt-2 block truncate text-[10px] font-medium text-[#4f5f3c] underline decoration-[#c3d1ab] underline-offset-2" href={detail.lead.website} target="_blank" rel="noreferrer">
                                {companyHost(detail.lead.website)}
                              </a>
                            )}
                            {((detailIntel?.technologies?.length ?? 0) > 0 || detailIntel?.foundedYear) && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {detailIntel?.foundedYear && <span className="rounded-md border border-neutral-200 bg-[#fbfaf6] px-1.5 py-0.5 text-[9px] font-medium text-neutral-600">Founded {detailIntel.foundedYear}</span>}
                                {detailIntel?.technologies?.slice(0, 4).map((technology) => (
                                  <span key={technology} className="rounded-md border border-neutral-200 bg-[#fbfaf6] px-1.5 py-0.5 text-[9px] font-medium text-neutral-600">{technology}</span>
                                ))}
                              </div>
                            )}
                          </div>
                        </aside>

                        <div className="min-w-0 p-4 sm:p-5">
                          {!selectedContact.email ? (
                            <div className="rounded-xl border border-[#e9d9a6] bg-[#fdf6e3] p-4">
                              <p className="text-sm font-semibold text-[#6b5618]">No work email for {selectedContact.firstName} yet</p>
                              <p className="mt-1 text-xs leading-5 text-[#7a6423]">Look it up with ContactOut, or paste an address you found on LinkedIn and we will draft the email immediately.</p>
                              <div className="mt-3 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void findEmail(selectedContact)}
                                  disabled={findingEmailId === selectedContact.id}
                                  className="btn-primary btn-sm"
                                >
                                  {findingEmailId === selectedContact.id ? "Looking up…" : "Look up with ContactOut"}
                                </button>
                                {!detail.contactOutConfigured && (
                                  <span className="text-[11px] leading-4 text-[#7a6423]">Add a ContactOut key in the people section above to enable lookups.</span>
                                )}
                              </div>
                              <form
                                className="mt-3 flex flex-wrap items-center gap-2"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  void saveManualEmail();
                                }}
                              >
                                <input
                                  type="email"
                                  value={manualEmail}
                                  onChange={(event) => setManualEmail(event.target.value)}
                                  placeholder="name@company.com"
                                  className="field min-w-0 flex-1"
                                  autoComplete="off"
                                />
                                <button type="submit" disabled={savingManualEmail || !manualEmail.trim()} className="btn-secondary btn-sm">
                                  {savingManualEmail ? "Saving…" : "Save email"}
                                </button>
                              </form>
                              {composerError && <p className="mt-2 text-xs font-medium text-[#8a3d24]" role="alert">{composerError}</p>}
                            </div>
                          ) : !detail.emailAccount ? (
                            <div className="rounded-xl border border-[#e9d9a6] bg-[#fdf6e3] p-4">
                              <p className="text-sm font-semibold text-[#6b5618]">Connect Gmail to send</p>
                              <p className="mt-1 text-xs leading-5 text-[#7a6423]">ApplyEmail sends from your own Gmail account and schedules the follow-up automatically. You will come straight back to this person.</p>
                              <div className="mt-3">
                                <GmailConnectButton returnTo={`/companies?lead=${encodeURIComponent(detail.lead.id)}&contact=${encodeURIComponent(selectedContact.id)}`} />
                              </div>
                            </div>
                          ) : null}

                          {drafting ? (
                            <div className="rounded-xl border border-[#dbe3d0] bg-[#f7f9f2] p-4" role="status">
                              <div className="flex items-center gap-3">
                                <span className="grid size-9 place-items-center rounded-lg bg-[#5f7247] text-white"><span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /></span>
                                <div>
                                  <p className="text-sm font-semibold text-neutral-900">Writing a personalized email</p>
                                  <p className="text-xs text-neutral-500">Using your resume, this company, {selectedContact.firstName}'s role, and your search intent.</p>
                                </div>
                              </div>
                              <div className="mt-4 grid gap-2">
                                <div className="h-9 animate-pulse rounded-lg bg-white" />
                                <div className="h-3 w-11/12 animate-pulse rounded bg-white" />
                                <div className="h-3 w-full animate-pulse rounded bg-white" />
                                <div className="h-3 w-9/12 animate-pulse rounded bg-white" />
                              </div>
                            </div>
                          ) : draft ? (
                            <div className="grid gap-3">
                              <div className="rounded-xl border border-neutral-200 bg-white shadow-sm">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-2.5">
                                  <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Subject</p>
                                  <span className="text-[10px] tabular-nums text-neutral-400">{draft.subject.length}/200</span>
                                </div>
                                <input
                                  className="w-full border-0 bg-transparent px-4 py-3 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
                                  value={draft.subject}
                                  onChange={(event) => setDraft({ ...draft, subject: event.target.value })}
                                  maxLength={200}
                                  placeholder="Subject line"
                                />
                              </div>

                              <div className="rounded-xl border border-neutral-200 bg-white shadow-sm">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-2.5">
                                  <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Message</p>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-[10px] tabular-nums text-neutral-400">{draft.body.length}/10,000</span>
                                    <button type="button" onClick={() => setComposerEditor("body")} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-[10px] font-medium text-neutral-700 transition hover:border-[#a4b885] hover:bg-[#f5f8ee] hover:text-[#4f5f3c]">
                                      <Glyph icon={Expand} size={11} /> Full screen
                                    </button>
                                    <button type="button" onClick={() => void copyValue("body", draft.body)} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-[10px] font-medium text-neutral-600 hover:bg-neutral-50">
                                      <Glyph icon={copiedField === "body" ? Check : Copy} size={11} /> {copiedField === "body" ? "Copied" : "Copy"}
                                    </button>
                                  </div>
                                </div>
                                <textarea
                                  className="min-h-64 w-full resize-y border-0 bg-transparent px-4 py-3 text-sm leading-6 text-neutral-800 outline-none [field-sizing:content]"
                                  value={draft.body}
                                  onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                                  maxLength={10000}
                                  placeholder="Write your message"
                                />
                              </div>

                              <details className="group rounded-xl border border-neutral-200 bg-[#fbfaf6] p-3">
                                <summary className="flex cursor-pointer items-center justify-between gap-2 text-[11px] font-semibold text-neutral-700">
                                  <span className="inline-flex items-center gap-1.5"><Glyph icon={PenLine} size={13} /> Automatic follow-up · 4 days</span>
                                  <Glyph icon={ChevronDown} size={13} />
                                </summary>
                                <div className="mt-3 grid gap-2">
                                  <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Follow-up subject
                                    <input className="field" value={draft.followUpSubject} onChange={(event) => setDraft({ ...draft, followUpSubject: event.target.value })} maxLength={200} />
                                  </label>
                                  <div className="grid gap-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-medium text-neutral-600">Follow-up body</span>
                                      <button type="button" onClick={() => setComposerEditor("followUp")} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-medium text-neutral-600 transition hover:border-[#a4b885] hover:bg-[#f5f8ee] hover:text-[#4f5f3c]">
                                        <Glyph icon={Expand} size={11} /> Full screen
                                      </button>
                                    </div>
                                    <textarea className="min-h-24 rounded-lg border border-neutral-200 bg-white p-3 text-xs leading-5 outline-none focus:border-[#a4b885] focus:ring-4 focus:ring-[#a4b885]/15" value={draft.followUpBody} onChange={(event) => setDraft({ ...draft, followUpBody: event.target.value })} maxLength={4000} />
                                  </div>
                                  <p className="text-[10px] leading-5 text-neutral-500">Sent only if there is no reply in the Gmail thread.</p>
                                </div>
                              </details>

                              <p className="rounded-lg bg-[#f4f6ee] px-3 py-2 text-[11px] leading-5 text-[#55613f]">
                                Drafted from your resume and live company research. Review and edit before sending — the follow-up is scheduled automatically in 4 days if there is no reply.
                              </p>
                              {composerError && <p className="rounded-lg border border-[#e7b7a4] bg-[#fdeee6] px-3 py-2 text-xs text-[#8a3d24]" role="alert">{composerError}</p>}
                              {sendNotice && <p className="rounded-lg border border-[#cdd8bd] bg-[#eaf0e0] px-3 py-2 text-xs leading-5 text-[#41502f]" role="status">{sendNotice}</p>}

                              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-3">
                                <p className="text-[10px] leading-4 text-neutral-500">
                                  <span className="inline-flex items-center gap-1 align-middle"><GmailIcon className="size-3" /> From</span>{" "}
                                  <span className="font-semibold text-neutral-700">{detail.emailAccount?.email ?? "your Gmail"}</span>
                                  {detail.emailAccount?.needsRefresh ? " · token refreshes automatically" : ""}
                                  <br />Follow-up queued 4 days after sending.
                                </p>
                                <button
                                  type="button"
                                  onClick={() => void sendEmail()}
                                  disabled={sending || !selectedContact.email || !detail.emailAccount || !draft.subject.trim() || !draft.body.trim()}
                                  className="btn-primary btn-md"
                                >
                                  {sending ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Glyph icon={Send} size={15} />}
                                  {sending ? "Sending…" : "Send email"}
                                </button>
                              </div>
                            </div>
                          ) : selectedContact.email ? (
                            <div className="rounded-xl border border-dashed border-neutral-300 bg-[#fdfdfc] px-4 py-8 text-center">
                              {composerError ? <p className="text-xs text-[#8a3d24]">{composerError}</p> : <p className="text-xs text-neutral-500">No draft yet for {selectedContact.firstName}.</p>}
                              <button
                                type="button"
                                onClick={() => void writeDraft(selectedContact)}
                                className="btn-primary btn-sm mt-3"
                              >
                                <Glyph icon={Sparkles} size={13} /> Write the email
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </section>
                  )}

                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">ACTIVITY</p>
                    <h3 className="mt-1 text-base font-semibold">Sent emails &amp; follow-ups</h3>
                    {detail.messages.length === 0 ? (
                      <p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-[#fdfdfc] px-4 py-5 text-center text-xs text-neutral-500">Nothing sent yet. Pick a person above to write and send the first email — once their email is found we draft from your resume and research, send straight to Gmail, and follow up automatically.</p>
                    ) : (
                      <ul className="mt-3 grid gap-2">
                        {detail.messages.map((message) => (
                          <li key={message.id} className="rounded-xl border border-slate-200 p-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-neutral-800">{message.subject}</p>
                                <p className="mt-0.5 text-[11px] text-neutral-500">To {message.contact.fullName} · {message.contact.email || "no email"} · {formatDateTime(message.sentAt ?? message.createdAt)}</p>
                              </div>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-600">{message.status.replace(/_/g, " ")}</span>
                            </div>
                            {message.followUps.map((followUp) => (
                              <p key={followUp.id} className={`mt-2 rounded-md px-2 py-1 text-[10px] ${
                                followUp.status === "PENDING" ? "bg-amber-50 text-amber-900" :
                                followUp.status === "SENT" ? "bg-emerald-50 text-emerald-900" :
                                "bg-slate-50 text-slate-600"
                              }`}>
                                Follow-up {followUp.status.toLowerCase()}
                                {followUp.status === "PENDING" ? ` · scheduled ${formatDate(followUp.scheduledFor)}` : ""}
                                {followUp.sentAt ? ` · sent ${formatDateTime(followUp.sentAt)}` : ""}
                                {followUp.cancelReason ? ` · ${followUp.cancelReason}` : ""}
                              </p>
                            ))}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </>
              ) : null}
            </div>
          </div>

          {personView && detail && (
            <PersonModal
              contact={personView}
              companyName={detail.lead.name}
              companyLocation={detail.lead.location}
              photoUrl={personViewSource?.contactOut?.photoUrl ?? null}
              profile={personViewSource?.contactOut ?? null}
              evidenceUrl={personViewSource?.evidenceUrl ?? null}
              reason={personViewSource?.reason ?? null}
              findingEmail={findingEmailId === personView.id}
              onClose={() => setPersonViewId(null)}
              onFindEmail={() => {
                setPersonViewId(null);
                void findEmail(personView);
              }}
              onWrite={() => {
                setPersonViewId(null);
                selectContact(personView);
              }}
            />
          )}
        </div>,
        document.body
      )}

      <PromptEditor
        open={composerEditor === "body" && Boolean(draft)}
        onClose={() => setComposerEditor(null)}
        onSave={(value) => {
          setDraft((current) => (current ? { ...current, body: value } : current));
          setComposerEditor(null);
        }}
        title="Write your outreach email"
        eyebrow="MESSAGE"
        subtitle="Edit in a focused full-screen surface. Nothing sends until you review and press send."
        value={draft?.body ?? ""}
        maxLength={10000}
        saveLabel="Use this message"
        placeholder="Write your message"
      />

      <PromptEditor
        open={composerEditor === "followUp" && Boolean(draft)}
        onClose={() => setComposerEditor(null)}
        onSave={(value) => {
          setDraft((current) => (current ? { ...current, followUpBody: value } : current));
          setComposerEditor(null);
        }}
        title="Write your follow-up"
        eyebrow="AUTOMATIC FOLLOW-UP"
        subtitle="Sent only if there is no reply in the Gmail thread. Keep it short and reference your first note."
        value={draft?.followUpBody ?? ""}
        maxLength={4000}
        saveLabel="Use this follow-up"
        placeholder="Hi {{firstName}}, …"
      />
    </main>
  );
}
