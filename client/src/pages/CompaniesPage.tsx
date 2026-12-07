import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SiteHeader } from "../components/SiteHeader.js";
import { GmailConnectButton } from "../components/GmailConnectButton.js";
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
  confidence?: number | null;
  verified?: boolean | null;
  source?: string | null;
  creditsUsed?: number | null;
  creditsRemaining?: number | null;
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

export function CompaniesPage({ navigate }: { navigate: (path: string) => void }) {
  const [leads, setLeads] = useState<CompanyLead[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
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
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [composerError, setComposerError] = useState("");
  const [sending, setSending] = useState(false);
  const [sendNotice, setSendNotice] = useState("");
  const [findingEmailId, setFindingEmailId] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [savingManualEmail, setSavingManualEmail] = useState(false);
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

  const selectedContact = detail?.contacts.find((contact) => contact.id === selectedContactId) ?? null;
  const contactSourceData = getContactSourceData(selectedContact);
  const contactOutSource = contactSourceData?.contactOut ?? null;

  const topOutreachContact = useMemo(() => {
    if (!detail) return null;
    const contacts = [...detail.contacts].sort((a, b) => (b.confidence ?? -1) - (a.confidence ?? -1));
    return contacts[0] ?? null;
  }, [detail]);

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
          body: JSON.stringify({ modelId: detail?.modelId ?? undefined })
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
          <span className="ml-auto text-sm font-medium text-slate-500">{filteredLeads.length} companies</span>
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
          <ul className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
            {filteredLeads.map((lead) => (
              <li key={lead.id} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="break-words text-base font-semibold text-neutral-900">{lead.name}</h2>
                    <p className="mt-1 text-xs text-neutral-500">{[lead.industry, lead.location, lead.teamSize ? `~${lead.teamSize} people` : ""].filter(Boolean).join(" · ") || "Company details unverified"}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {lead.score !== null && <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-neutral-800">{lead.score}/100</span>}
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusStyle(lead.status)}`}>{statusNames[lead.status]}</span>
                  </div>
                </div>
                {lead.website && <a className="mt-2 truncate text-xs text-neutral-500 underline decoration-neutral-300 underline-offset-4" href={lead.website} target="_blank" rel="noreferrer">{companyHost(lead.website)}</a>}
                {lead.description && <p className="mt-3 line-clamp-2 text-xs leading-5 text-neutral-600">{lead.description}</p>}
                {lead.fitReason && <p className="mt-2 line-clamp-2 text-xs leading-5 text-neutral-600"><span className="font-semibold text-neutral-700">Why it fits: </span>{lead.fitReason}</p>}
                <CompanyEvidence evidence={lead.evidence} />
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3">
                  <select
                    aria-label={`Status for ${lead.name}`}
                    className="h-9 max-w-36 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-400 disabled:opacity-60"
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
                    className="inline-flex min-h-9 items-center rounded-lg bg-neutral-900 px-3.5 text-xs font-semibold text-white hover:bg-neutral-700"
                  >
                    Find people &amp; email →
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selectedLeadId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-neutral-950/30 backdrop-blur-sm" onMouseDown={closeDetail}>
          <aside
            className="flex h-full w-full max-w-3xl flex-col overflow-y-auto bg-[#f7f8fb] shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
            aria-label="Company outreach"
          >
            <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur sm:px-7">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">COMPANY OUTREACH</p>
                  <h2 className="mt-1 truncate font-display text-2xl font-semibold tracking-[-.04em]">{detail?.lead.name ?? "Loading company..."}</h2>
                  {detail?.lead.website && <a className="mt-0.5 block truncate text-xs text-neutral-500 underline decoration-neutral-300 underline-offset-4" href={detail.lead.website} target="_blank" rel="noreferrer">{companyHost(detail.lead.website)}</a>}
                </div>
                <button type="button" onClick={closeDetail} className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-lg text-neutral-500 hover:bg-slate-50" aria-label="Close company">×</button>
              </div>
            </header>

            <div className="grid gap-5 px-5 py-5 sm:px-7">
              {detailLoading ? (
                <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm" role="status">
                  <span className="mx-auto grid size-10 place-items-center rounded-xl bg-indigo-50"><span className="size-5 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700" /></span>
                  <p className="mt-3 text-sm font-semibold text-slate-800">Loading company and outreach</p>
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
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2.5 py-1 text-[10px] font-medium ${statusStyle(detail.lead.status)}`}>{statusNames[detail.lead.status]}</span>
                      {detail.lead.score !== null && <span className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-neutral-700">{detail.lead.score}/100 fit</span>}
                      {detail.lead.industry && <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-neutral-600">{detail.lead.industry}</span>}
                      {detail.lead.location && <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-neutral-600">{detail.lead.location}</span>}
                      {detail.lead.teamSize && <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-neutral-600">~{detail.lead.teamSize} people</span>}
                    </div>
                    {detail.lead.description && <p className="mt-3 text-sm leading-6 text-neutral-600">{detail.lead.description}</p>}
                    {detail.lead.fitReason && <p className="mt-2 text-sm leading-6 text-neutral-600"><span className="font-semibold text-neutral-800">Why it fits: </span>{detail.lead.fitReason}</p>}
                    <CompanyEvidence evidence={detail.lead.evidence} />
                    {topOutreachContact && (
                      <p className="mt-3 text-sm leading-5 text-neutral-600">{outreachTargetLine(topOutreachContact, detail.lead.name, detail.lead.location)}</p>
                    )}
                    {detail.prompt && <p className="mt-3 rounded-lg bg-[#f7f6f3] px-3 py-2 text-[11px] leading-5 text-neutral-500"><span className="font-semibold text-neutral-600">Your search intent: </span>{detail.prompt}</p>}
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
                    {detail.contactOutConfigured && contactOutNotice && (
                      <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-5 text-emerald-900" role="status">{contactOutNotice}</p>
                    )}
                    {discoverNotice && <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-5 text-emerald-900" role="status">{discoverNotice}</p>}
                    {detailError && detail && <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-5 text-rose-900" role="alert">{detailError}</p>}

                    {detail.contacts.length === 0 ? (
                      <p className="mt-4 rounded-lg border border-dashed border-slate-300 bg-[#fdfdfc] px-4 py-6 text-center text-xs leading-5 text-neutral-500">
                        No people found yet. Select “Find decision makers” to search public team pages and LinkedIn profiles.
                      </p>
                    ) : (
                      <ul className="mt-4 grid gap-2">
                        {detail.contacts.map((contact) => (
                          <li key={contact.id} className={`rounded-xl border p-3 transition ${selectedContactId === contact.id ? "border-neutral-800 bg-neutral-50" : "border-slate-200 bg-white hover:border-slate-300"}`}>
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <button type="button" onClick={() => selectContact(contact)} className="min-w-0 flex-1 text-left">
                                <span className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold text-neutral-900">{contact.fullName}</span>
                                  {contact.emailVerified && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-800">Verified</span>}
                                  {contact.confidence !== null && <span className="text-[10px] text-neutral-400">{contact.confidence}% confidence</span>}
                                </span>
                                <span className="mt-0.5 block text-xs text-neutral-600">{contact.position || "Senior team member"}</span>
                                <span className="mt-1 block truncate text-xs text-neutral-500">{contact.email || "Email not found yet"}</span>
                              </button>
                              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                {contact.linkedinUrl && <a className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-600 hover:bg-slate-50" href={contact.linkedinUrl} target="_blank" rel="noreferrer">LinkedIn</a>}
                                {!contact.email && (
                                  <button
                                    type="button"
                                    onClick={() => void findEmail(contact)}
                                    disabled={findingEmailId === contact.id}
                                    className="rounded-md bg-neutral-800 px-2 py-1 text-[10px] font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
                                  >
                                    {findingEmailId === contact.id ? "Finding..." : "Find email"}
                                  </button>
                                )}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  {selectedContact && (
                    <section className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">STEP 4</p>
                          <h3 className="mt-1 text-base font-semibold">Email {selectedContact.fullName}</h3>
                          <p className="mt-0.5 text-xs text-neutral-500">{selectedContact.position || "Senior team member"}{selectedContact.email ? ` · ${selectedContact.email}` : ""}</p>
                        </div>
                        {draft && !drafting && (
                          <button type="button" onClick={() => void writeDraft(selectedContact)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-neutral-600 hover:bg-slate-50">Rewrite</button>
                        )}
                      </div>

                      <div className="mt-4 rounded-xl border border-slate-200 bg-[#fdfdfc] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-500">Person profile</p>
                          <button
                            type="button"
                            onClick={() => void writeDraft(selectedContact)}
                            disabled={drafting}
                            className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-neutral-900 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {drafting ? <span className="size-3 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : null}
                            {drafting ? "Writing..." : "AI write personalized message"}
                          </button>
                        </div>
                        <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Location</p>
                            <p className="mt-0.5 text-sm text-neutral-800">{detail.lead.location ?? "Location not provided"}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Role</p>
                            <p className="mt-0.5 text-sm text-neutral-800">{selectedContact.position || "Senior team member"}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Company</p>
                            <p className="mt-0.5 text-sm text-neutral-800">{contactOutSource?.company ?? detail.lead.name}</p>
                          </div>
                          {selectedContact.email ? (
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Email</p>
                              <p className="mt-0.5 break-all text-sm text-neutral-800">{selectedContact.email}</p>
                              <p className="mt-0.5 text-[11px] text-neutral-500">
                                Source: {selectedContact.emailSource === "manual" ? "Manual entry" : sourceLabel(selectedContact.emailSource)}
                                {selectedContact.emailVerified ? " · verified" : ""}
                              </p>
                            </div>
                          ) : null}
                          {selectedContact.phoneNumber ? (
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Phone</p>
                              <p className="mt-0.5 text-sm text-neutral-800">{selectedContact.phoneNumber}</p>
                            </div>
                          ) : null}
                          {selectedContact.linkedinUrl ? (
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">LinkedIn</p>
                              <a className="mt-0.5 block truncate text-sm text-neutral-800 underline decoration-neutral-300" href={selectedContact.linkedinUrl} target="_blank" rel="noreferrer">{selectedContact.linkedinUrl}</a>
                            </div>
                          ) : null}
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Source</p>
                            <p className="mt-0.5 text-sm text-neutral-800">{sourceLabel(selectedContact.sourceProvider)}{selectedContact.confidence !== null ? ` · ${selectedContact.confidence}% confidence` : ""}</p>
                          </div>
                        </div>
                        {(contactSourceData?.evidenceUrl || contactSourceData?.reason) ? (
                          <p className="mt-3 text-[11px] leading-5 text-neutral-500">
                            {contactSourceData?.evidenceUrl ? <a className="underline decoration-neutral-300" href={contactSourceData.evidenceUrl} target="_blank" rel="noreferrer">{contactSourceData.evidenceUrl}</a> : null}
                            {contactSourceData?.reason ? <span>{contactSourceData.reason}</span> : null}
                          </p>
                        ) : null}
                      </div>

                      {!selectedContact.email ? (
                        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
                          <p className="font-semibold">No email found for this person yet.</p>
                          <p className="mt-1">Look it up with ContactOut, or paste the email you found on LinkedIn or Apollo.</p>
                          {!detail.contactOutConfigured && <p className="mt-1">Add your ContactOut API key in Settings to look up emails automatically.</p>}
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void findEmail(selectedContact)}
                              disabled={findingEmailId === selectedContact.id}
                              className="inline-flex min-h-9 items-center rounded-lg bg-neutral-900 px-3 text-xs font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
                            >
                              {findingEmailId === selectedContact.id ? "Looking up..." : "Look up with ContactOut"}
                            </button>
                            <form
                              className="flex min-w-52 flex-1 items-center gap-2"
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
                                className="h-9 min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 text-xs outline-none focus:border-amber-500 focus:ring-4 focus:ring-amber-100"
                                autoComplete="off"
                              />
                              <button
                                type="submit"
                                disabled={savingManualEmail || !manualEmail.trim()}
                                className="inline-flex min-h-9 items-center rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                              >
                                {savingManualEmail ? "Saving..." : "Save email"}
                              </button>
                            </form>
                          </div>
                          {composerError && <p className="mt-2 font-medium text-rose-800" role="alert">{composerError}</p>}
                        </div>
                      ) : !detail.emailAccount ? (
                        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                          <p className="text-sm font-semibold text-amber-950">Connect Gmail to send</p>
                          <p className="mt-1 text-xs leading-5 text-amber-900">AppleMail sends from your own Gmail account and schedules the follow-up automatically. You will come straight back to this person.</p>
                          <div className="mt-3">
                            <GmailConnectButton returnTo={`/companies?lead=${encodeURIComponent(detail.lead.id)}&contact=${encodeURIComponent(selectedContact.id)}`} />
                          </div>
                        </div>
                      ) : null}

                      {drafting ? (
                        <div className="mt-4 flex items-center gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4" role="status">
                          <span className="size-5 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700" />
                          <div>
                            <p className="text-sm font-semibold text-neutral-900">Writing a personalized email</p>
                            <p className="text-xs text-neutral-500">Using your resume, this company, the person's role, and your search intent.</p>
                          </div>
                        </div>
                      ) : draft ? (
                        <div className="mt-4 grid gap-3">
                          <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Subject
                            <input className="h-10 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10" value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} maxLength={200} />
                          </label>
                          <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Email body
                            <textarea className="min-h-52 rounded-lg border border-slate-200 p-3 text-sm leading-6 outline-none focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10" value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} maxLength={10000} />
                          </label>
                          <details className="rounded-lg border border-slate-200 bg-[#fdfdfc] p-3">
                            <summary className="cursor-pointer text-[11px] font-semibold text-neutral-700">Automatic follow-up (4 days)</summary>
                            <div className="mt-3 grid gap-2">
                              <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Follow-up subject
                                <input className="h-9 rounded-lg border border-slate-200 px-3 text-xs" value={draft.followUpSubject} onChange={(event) => setDraft({ ...draft, followUpSubject: event.target.value })} maxLength={200} />
                              </label>
                              <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Follow-up body
                                <textarea className="min-h-20 rounded-lg border border-slate-200 p-3 text-xs leading-5" value={draft.followUpBody} onChange={(event) => setDraft({ ...draft, followUpBody: event.target.value })} maxLength={4000} />
                              </label>
                              <p className="text-[10px] leading-5 text-neutral-500">The follow-up is sent only if there is no reply in the Gmail thread.</p>
                            </div>
                          </details>
                          <p className="rounded-lg border border-slate-200 bg-[#fdfdfc] px-3 py-2 text-[11px] leading-5 text-neutral-500">This email is generated from your resume, the company research context, and ContactOut profile data. Review and edit before sending — a follow-up is scheduled automatically in 4 days if there is no reply.</p>
                          {composerError && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900" role="alert">{composerError}</p>}
                          {sendNotice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-900" role="status">{sendNotice}</p>}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[10px] text-neutral-500">From {detail.emailAccount?.email ?? "your Gmail"}{detail.emailAccount?.needsRefresh ? " · token will refresh automatically" : ""}</p>
                            <button
                              type="button"
                              onClick={() => void sendEmail()}
                              disabled={sending || !selectedContact.email || !detail.emailAccount || !draft.subject.trim() || !draft.body.trim()}
                              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-neutral-900 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {sending && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                              {sending ? "Sending..." : "Send email & schedule follow-up"}
                            </button>
                          </div>
                        </div>
                      ) : selectedContact.email ? (
                        <div className="mt-4 rounded-lg border border-slate-200 bg-[#fdfdfc] px-4 py-5 text-center">
                          {composerError ? <p className="text-xs text-rose-800">{composerError}</p> : <p className="text-xs text-neutral-500">The email draft is not ready yet.</p>}
                          <button
                            type="button"
                            onClick={() => void writeDraft(selectedContact)}
                            className="mt-3 inline-flex min-h-9 items-center rounded-lg bg-neutral-900 px-3 text-xs font-semibold text-white hover:bg-neutral-700"
                          >
                            Write the email
                          </button>
                        </div>
                      ) : null}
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
          </aside>
        </div>
      )}
    </main>
  );
}
