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
  ChevronLeft,
  ChevronRight,
  Copy,
  Expand,
  ExternalLink,
  Eye,
  FileText,
  Link2,
  Mail,
  MapPin,
  Paperclip,
  PenLine,
  Phone,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  Wand2,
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

/** Step 4 composer wizard: 1 recipient → 2 draft/polish → 3 review & send. */
type ComposerStep = 1 | 2 | 3;
type PolishTone = "warm" | "professional" | "concise" | "direct";
type PolishLength = "keep" | "shorter" | "much-shorter";

const polishToneOptions: { id: PolishTone; label: string; caption: string }[] = [
  { id: "warm", label: "Warm", caption: "Friendly & human" },
  { id: "professional", label: "Professional", caption: "Measured, credible" },
  { id: "concise", label: "Concise", caption: "Short & respectful" },
  { id: "direct", label: "Founder-direct", caption: "Plainspoken, clear ask" }
];
const polishLengthOptions: { id: PolishLength; label: string }[] = [
  { id: "keep", label: "Keep length" },
  { id: "shorter", label: "Shorter · −25%" },
  { id: "much-shorter", label: "Much shorter · −40%" }
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseManualEmails(raw: string): { valid: string[]; invalid: string[] } {
  const tokens = [...new Set(raw.split(/[\s,;]+/).map((value) => value.trim().toLowerCase()).filter(Boolean))];
  return {
    valid: tokens.filter((value) => EMAIL_PATTERN.test(value)),
    invalid: tokens.filter((value) => !EMAIL_PATTERN.test(value))
  };
}

function wordCount(text: string) {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}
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
  const [manualEmailError, setManualEmailError] = useState("");
  const [savingManualEmail, setSavingManualEmail] = useState(false);
  // Step 4 wizard + polish state
  const [composerStep, setComposerStep] = useState<ComposerStep>(1);
  const [draftView, setDraftView] = useState<"edit" | "preview">("edit");
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [polishTone, setPolishTone] = useState<PolishTone>("warm");
  const [polishLength, setPolishLength] = useState<PolishLength>("keep");
  const [polishing, setPolishing] = useState(false);
  const [polishError, setPolishError] = useState("");
  const [polishSnapshot, setPolishSnapshot] = useState<EmailDraft | null>(null);
  const [polishNotice, setPolishNotice] = useState("");
  const [draftStage, setDraftStage] = useState(0);
  const [polishStage, setPolishStage] = useState(0);
  const [findingStage, setFindingStage] = useState(0);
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
    setManualEmailError("");
    setComposerStep(1);
    setPolishSnapshot(null);
    setPolishError("");
    setPolishNotice("");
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

  // Staged loading labels: cycle narrative steps while a request is in
  // flight so a long AI/lookup call never looks frozen.
  useEffect(() => {
    if (!drafting) { setDraftStage(0); return; }
    const timer = window.setInterval(() => setDraftStage((s) => Math.min(3, s + 1)), 1100);
    return () => window.clearInterval(timer);
  }, [drafting]);

  useEffect(() => {
    if (!polishing) { setPolishStage(0); return; }
    const timer = window.setInterval(() => setPolishStage((s) => Math.min(2, s + 1)), 1200);
    return () => window.clearInterval(timer);
  }, [polishing]);

  useEffect(() => {
    if (!findingEmailId) { setFindingStage(0); return; }
    const timer = window.setInterval(() => setFindingStage((s) => Math.min(2, s + 1)), 1400);
    return () => window.clearInterval(timer);
  }, [findingEmailId]);

  function scrollToComposer() {
    requestAnimationFrame(() => {
      document.getElementById("outreach-composer")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function scrollToPeople() {
    requestAnimationFrame(() => {
      document.getElementById("people-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function closeDetail() {
    activeLeadRef.current = null;
    setSelectedLeadId(null);
    setDetail(null);
    setDetailError("");
    setSelectedContactId(null);
    setDraft(null);
    setManualEmail("");
    setManualEmailError("");
    setComposerStep(1);
    setPolishSnapshot(null);
    setPolishError("");
    setPolishNotice("");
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

  // --- Composer wizard derived state -------------------------------------
  const composerIndex = detail && selectedContact ? detail.contacts.findIndex((c) => c.id === selectedContact.id) : -1;
  const composerHasEmail = Boolean(selectedContact?.email);
  const composerHasDraft = Boolean(draft && draft.subject.trim() && draft.body.trim());
  const manualParsed = parseManualEmails(manualEmail);
  const draftWords = draft ? wordCount(draft.body) : 0;
  const draftStepsDone: boolean[] = [
    composerHasEmail,
    composerHasDraft,
    false // step 3 completes on send (contact is cleared then)
  ];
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
    setComposerStep(2);
    setDraftView("edit");
    setComposerError("");
    setPolishError("");
    setPolishNotice("");
    setPolishSnapshot(null);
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

  function selectContact(contact: OutreachContact, options: { scroll?: boolean } = {}) {
    draftRequest.current += 1;
    setSelectedContactId(contact.id);
    setDraft(null);
    setDrafting(false);
    setComposerError("");
    setSendNotice("");
    setManualEmail("");
    setManualEmailError("");
    setPolishSnapshot(null);
    setPolishError("");
    setPolishNotice("");
    setFollowUpOpen(false);
    setDraftView("edit");
    setComposerStep(contact.email ? 2 : 1);
    if (contact.email) void writeDraft(contact);
    if (options.scroll) scrollToComposer();
  }

  /** Step navigation with guards: never land on a step whose input is missing. */
  function goToStep(step: ComposerStep) {
    if (step === 2 && !composerHasEmail) { setComposerStep(1); return; }
    if (step === 3 && !composerHasDraft) { setComposerStep(composerHasEmail ? 2 : 1); return; }
    setComposerStep(step);
  }

  function canGoToStep(step: ComposerStep) {
    if (step === 1) return true;
    if (step === 2) return composerHasEmail;
    return composerHasDraft;
  }

  function selectSiblingContact(direction: 1 | -1) {
    if (!detail || composerIndex < 0) return;
    const next = detail.contacts[composerIndex + direction];
    if (next) selectContact(next);
  }

  async function polishDraft() {
    if (!selectedLeadId || !selectedContact || !draft) return;
    if (!draft.subject.trim() || !draft.body.trim()) {
      setPolishError("Write or generate a draft first, then polish it.");
      return;
    }
    const snapshot = draft;
    setPolishing(true);
    setPolishError("");
    setPolishNotice("");
    try {
      const result = await request<{ draft: { subject: string; body: string; followUpSubject: string; followUpBody: string } }>(
        `/research/leads/${encodeURIComponent(selectedLeadId)}/contacts/${encodeURIComponent(selectedContact.id)}/polish`,
        {
          method: "POST",
          body: JSON.stringify({
            subject: draft.subject,
            body: draft.body,
            followUpSubject: draft.followUpSubject,
            followUpBody: draft.followUpBody,
            tone: polishTone,
            length: polishLength,
            modelId: detail?.modelId ?? undefined
          })
        }
      );
      setPolishSnapshot(snapshot);
      setDraft((current) => current ? {
        ...current,
        subject: result.draft.subject,
        body: result.draft.body,
        followUpSubject: result.draft.followUpSubject,
        followUpBody: result.draft.followUpBody
      } : current);
      setPolishNotice(`Polished in a ${polishToneOptions.find((o) => o.id === polishTone)?.label.toLowerCase() ?? "warm"} tone. Your previous version is one click away if you prefer it.`);
    } catch (polishErr) {
      setPolishError(polishErr instanceof Error ? polishErr.message : "Could not polish this email. Your draft is unchanged — try again.");
    } finally {
      setPolishing(false);
    }
  }

  function undoPolish() {
    if (!polishSnapshot) return;
    setDraft(polishSnapshot);
    setPolishSnapshot(null);
    setPolishNotice("Restored your pre-polish version.");
    window.setTimeout(() => setPolishNotice(""), 4000);
  }

  async function findEmail(
    contact: OutreachContact,
    options: { emails?: string[]; primary?: string } = {}
  ) {
    if (!selectedLeadId) return;
    // Invalidate any draft that belonged to a different person.
    draftRequest.current += 1;
    setDraft(null);
    setDrafting(false);
    setSendNotice("");
    setFindingEmailId(contact.id);
    setSelectedContactId(contact.id);
    scrollToComposer();
    setComposerStep(1);
    setPolishSnapshot(null);
    setPolishError("");
    setPolishNotice("");
    setComposerError("");
    setDiscoverNotice("");
    try {
      const result = await request<{ contact: OutreachContact; detail: CompanyDetail }>(
        `/research/leads/${encodeURIComponent(selectedLeadId)}/contacts/${encodeURIComponent(contact.id)}/email`,
        {
          method: "POST",
          body: JSON.stringify({
            ...(options.emails?.length ? { emails: options.emails } : {}),
            ...(options.primary ? { primary: options.primary } : {})
          })
        }
      );
      setDetail(result.detail);
      setDiscoverNotice(
        options.emails?.length
          ? `${options.emails.length} email${options.emails.length === 1 ? "" : "s"} saved for ${result.contact.fullName}.`
          : options.primary
            ? `${result.contact.fullName} will be emailed at ${options.primary}.`
            : `Email found for ${result.contact.fullName}.`
      );
      setSelectedContactId(result.contact.id);
      setDraft(null);
      setManualEmail("");
      setManualEmailError("");
      if (result.contact.email) void writeDraft(result.contact); else setComposerStep(1);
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
    const { valid, invalid } = parseManualEmails(manualEmail);
    if (invalid.length > 0) {
      setManualEmailError(`"${invalid[0]}" doesn't look like an email address. Use the format name@company.com${invalid.length > 1 ? ` (${invalid.length} addresses to fix)` : ""}.`);
      return;
    }
    if (valid.length === 0) {
      setManualEmailError("Paste an email address first — for example pritam@conveyd.co.uk. You can add several, separated by commas.");
      return;
    }
    setManualEmailError("");
    setComposerError("");
    setSavingManualEmail(true);
    await findEmail(selectedContact, { emails: valid });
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
      setComposerStep(1);
      setPolishSnapshot(null);
      setPolishNotice("");
      setPolishError("");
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

                  <section id="people-section" className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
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
                                    onClick={() => selectContact(contact, { scroll: true })}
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
                    <section id="outreach-composer" className="scroll-mt-24 overflow-hidden rounded-3xl border border-neutral-200 bg-white shadow-[0_24px_60px_-40px_rgba(26,24,19,.45)]">
                      {/* Header */}
                      <header className="border-b border-neutral-200 bg-[#fbfaf6] px-5 py-4 sm:px-6">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">STEP 4 · OUTREACH COMPOSER</p>
                            <h3 className="mt-1 truncate text-lg font-semibold tracking-[-.02em] text-neutral-900">Email {selectedContact.fullName}</h3>
                            <p className="mt-0.5 text-xs text-neutral-500">Personalized from your resume, this company, and {selectedContact.firstName}'s role.</p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPersonViewId(selectedContact.id)}
                              className="btn-secondary btn-xs"
                            >
                              <Glyph icon={User} size={13} /> Profile
                            </button>
                            <span className="inline-flex items-center gap-1" aria-label={`Person ${composerIndex + 1} of ${detail.contacts.length}`}>
                              <button
                                type="button"
                                onClick={() => selectSiblingContact(-1)}
                                disabled={composerIndex <= 0}
                                className="icon-btn !size-8 disabled:cursor-not-allowed disabled:opacity-40"
                                aria-label="Previous person"
                                title="Previous person"
                              >
                                <Glyph icon={ChevronLeft} size={15} />
                              </button>
                              <span className="min-w-12 text-center text-[11px] font-semibold tabular-nums text-neutral-500">{composerIndex + 1} of {detail.contacts.length}</span>
                              <button
                                type="button"
                                onClick={() => selectSiblingContact(1)}
                                disabled={composerIndex < 0 || composerIndex >= detail.contacts.length - 1}
                                className="icon-btn !size-8 disabled:cursor-not-allowed disabled:opacity-40"
                                aria-label="Next person"
                                title="Next person"
                              >
                                <Glyph icon={ChevronRight} size={15} />
                              </button>
                            </span>
                          </div>
                        </div>

                        {/* Stepper: Recipient → Draft → Review & send */}
                        <ol className="mt-4 grid grid-cols-3 items-start" aria-label="Outreach steps">
                          {([
                            { step: 1 as ComposerStep, label: "Recipient", caption: composerHasEmail ? selectedContact.email ?? "" : "Find or add email" },
                            { step: 2 as ComposerStep, label: "Draft & polish", caption: drafting ? "Writing…" : composerHasDraft ? `${draftWords} words` : "AI writes for you" },
                            { step: 3 as ComposerStep, label: "Review & send", caption: detail.emailAccount ? "Follow-up in 4 days" : "Connect Gmail to send" }
                          ]).map((item, index) => {
                            const isCurrent = composerStep === item.step;
                            const isDone = draftStepsDone[index];
                            const reachable = canGoToStep(item.step);
                            return (
                              <li key={item.step} className="relative flex flex-col items-center text-center">
                                {index > 0 && (
                                  <span aria-hidden="true" className={`absolute right-1/2 top-[15px] h-0.5 w-full -translate-y-1/2 ${draftStepsDone[index - 1] || isCurrent ? "bg-[#a4b885]" : "bg-neutral-200"}`} />
                                )}
                                <button
                                  type="button"
                                  onClick={() => goToStep(item.step)}
                                  disabled={!reachable || drafting || polishing}
                                  aria-current={isCurrent ? "step" : undefined}
                                  aria-label={`Step ${item.step}: ${item.label}${isDone ? " (completed)" : ""}`}
                                  className={`relative z-10 grid size-[31px] place-items-center rounded-full text-xs font-bold transition disabled:cursor-not-allowed ${
                                    isDone && !isCurrent
                                      ? "bg-[#5f7247] text-white shadow-sm"
                                      : isCurrent
                                        ? "bg-neutral-900 text-white shadow-md ring-4 ring-[#f4976c]/30"
                                        : reachable
                                          ? "border border-neutral-300 bg-white text-neutral-600 hover:border-[#a4b885] hover:text-[#4f5f3c]"
                                          : "border border-neutral-200 bg-[#f1efe8] text-neutral-400"
                                  }`}
                                >
                                  {isDone && !isCurrent ? <Glyph icon={Check} size={14} strokeWidth={3} /> : item.step}
                                </button>
                                <span className={`mt-1.5 text-[11px] font-semibold leading-tight ${isCurrent ? "text-neutral-900" : "text-neutral-500"}`}>{item.label}</span>
                                <span className="mt-0.5 max-w-full truncate px-1 text-[10px] leading-tight text-neutral-400">{item.caption}</span>
                              </li>
                            );
                          })}
                        </ol>
                      </header>

                      <div className="grid lg:grid-cols-[268px_minmax(0,1fr)]">
                        {/* Sidebar: who + where */}
                        <aside className="border-b border-neutral-200 bg-[#fbfaf6] p-4 lg:border-b-0 lg:border-r">
                          <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm">
                            <div className="flex items-start gap-3">
                              <ContactAvatar contact={selectedContact} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-neutral-900">{selectedContact.fullName}</p>
                                <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-neutral-600">{selectedContact.position || "Senior team member"}</p>
                                <span className="mt-1.5 inline-flex flex-wrap items-center gap-1">
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#f1f3ea] px-2 py-0.5 text-[9px] font-semibold text-[#4f5f3c]">
                                    {sourceLabel(selectedContact.sourceProvider)}
                                    {selectedContact.confidence !== null ? ` · ${selectedContact.confidence}%` : ""}
                                  </span>
                                  {selectedContact.emailVerified && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[#eaf0e0] px-1.5 py-0.5 text-[9px] font-semibold text-[#4f5f3c]">
                                      <Glyph icon={ShieldCheck} size={9} /> Verified
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>

                            <dl className="mt-3 grid gap-2 border-t border-neutral-100 pt-3 text-[11px]">
                              <div className="flex items-start gap-2">
                                <dt className="mt-0.5 text-neutral-400"><Glyph icon={Mail} size={13} /></dt>
                                <dd className="min-w-0 flex-1">
                                  {composerHasEmail || (selectedContact.emails?.length ?? 0) > 0 ? (
                                    <ul className="grid gap-1">
                                      {[...new Set([selectedContact.email, ...(selectedContact.emails ?? [])].filter((value): value is string => Boolean(value)))].map((email) => (
                                        <li key={email} className="flex items-center gap-1.5">
                                          <span className="min-w-0 flex-1 truncate font-medium text-neutral-800">{email}</span>
                                          {email === selectedContact.email && <span className="shrink-0 rounded-full bg-[#eef1e6] px-1.5 py-0.5 text-[9px] font-semibold text-[#4f5f3c]">Sending to</span>}
                                          <button type="button" onClick={() => void copyValue(`email:${email}`, email)} className="shrink-0 text-neutral-400 hover:text-neutral-700" aria-label={`Copy ${email}`}>
                                            <Glyph icon={copiedField === `email:${email}` ? Check : Copy} size={12} />
                                          </button>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : findingEmailId === selectedContact.id ? (
                                    <span className="inline-flex items-center gap-1.5 font-medium text-[#4f5f3c]">
                                      <span className="size-3 animate-spin rounded-full border-2 border-[#a4b885] border-t-transparent" />
                                      {["Searching ContactOut…", "Verifying the address…", "Almost there…"][findingStage]}
                                    </span>
                                  ) : (
                                    <span className="text-neutral-400">No work email yet</span>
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
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Company</p>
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

                        {/* Main column: step content + forward/back footer */}
                        <div className="flex min-w-0 flex-col p-4 sm:p-5">
                          {composerError && (
                            <div className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-[#e7b7a4] bg-[#fdeee6] px-3.5 py-2.5 text-xs font-medium text-[#8a3d24]" role="alert">
                              <p>{composerError}</p>
                              <button type="button" onClick={() => setComposerError("")} className="shrink-0 rounded px-1.5 py-0.5 font-semibold hover:bg-white/60" aria-label="Dismiss error">Dismiss</button>
                            </div>
                          )}

                          {composerStep === 1 && (
                            <div className="grid flex-1 content-start gap-3" aria-label="Step 1: recipient email">
                              {composerHasEmail ? (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#cdd8bd] bg-[#f2f6ea] px-4 py-3.5">
                                  <div className="flex min-w-0 items-center gap-3">
                                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#5f7247] text-white"><Glyph icon={Check} size={16} strokeWidth={3} /></span>
                                    <div className="min-w-0">
                                      <p className="text-sm font-semibold text-[#33411f]">Ready to email {selectedContact.firstName}</p>
                                      <p className="truncate text-xs text-[#55613f]">Sending to <span className="font-semibold">{selectedContact.email}</span>{selectedContact.emailVerified ? " · verified" : ""}</p>
                                    </div>
                                  </div>
                                  <button type="button" onClick={() => (draft ? goToStep(2) : void writeDraft(selectedContact))} disabled={drafting} className="btn-primary btn-sm shrink-0">
                                    <Glyph icon={Sparkles} size={14} /> {drafting ? "Writing…" : draft ? "Continue to draft" : "Write the email"}
                                  </button>
                                </div>
                              ) : (
                                <div>
                                  <h4 className="text-sm font-semibold text-neutral-900">Find {selectedContact.firstName}'s work email</h4>
                                  <p className="mt-0.5 text-xs leading-5 text-neutral-500">Two ways in — look it up automatically, or paste an address you found on LinkedIn. Either way we draft the email immediately after.</p>
                                </div>
                              )}

                              <div className="grid gap-3 md:grid-cols-2">
                                {/* Option A: ContactOut lookup */}
                                <div className={`relative rounded-2xl border p-4 ${findingEmailId === selectedContact.id ? "border-[#a4b885] bg-[#f7f9f2]" : "border-neutral-200 bg-white"}`}>
                                  <span className="grid size-10 place-items-center rounded-xl bg-[#eef1e6] text-[#4f5f3c]"><Glyph icon={Search} size={18} /></span>
                                  <p className="mt-3 text-sm font-semibold text-neutral-900">Look up with ContactOut</p>
                                  <p className="mt-1 text-xs leading-5 text-neutral-500">We search verified work profiles for {selectedContact.fullName} at {detail.lead.name} and save the address for you.</p>
                                  {findingEmailId === selectedContact.id ? (
                                    <div className="mt-3" role="status" aria-live="polite">
                                      <div className="workspace-progress h-1.5 rounded-full" aria-hidden="true" />
                                      <p className="mt-2 text-xs font-medium text-[#4f5f3c]">{["Searching ContactOut profiles…", "Verifying the work email…", "Preparing your draft…"][findingStage]}</p>
                                    </div>
                                  ) : detail.contactOutConfigured ? (
                                    <button type="button" onClick={() => void findEmail(selectedContact)} disabled={savingManualEmail} className="btn-primary btn-sm mt-3">
                                      <Glyph icon={Search} size={14} /> Look up email
                                    </button>
                                  ) : (
                                    <div className="mt-3">
                                      <button type="button" onClick={scrollToPeople} className="btn-primary btn-sm">
                                        Add my ContactOut key
                                      </button>
                                      <p className="mt-2 text-[11px] leading-4 text-neutral-500">Paste your key in the people section above <span className="text-neutral-400">(Step 3)</span> to enable lookups — no need to leave this company.</p>
                                    </div>
                                  )}
                                  {detail.contactOutConfigured && detail.contactOutSandbox && (
                                    <p className="mt-2 text-[11px] leading-4 text-amber-800">Demo/sandbox key connected — lookups return sample data.</p>
                                  )}
                                </div>

                                {/* Option B: paste an email */}
                                <form
                                  className="rounded-2xl border border-neutral-200 bg-white p-4"
                                  onSubmit={(event) => { event.preventDefault(); void saveManualEmail(); }}
                                  noValidate
                                >
                                  <span className="grid size-10 place-items-center rounded-xl bg-[#fdf3e7] text-[#b74b22]"><Glyph icon={Mail} size={18} /></span>
                                  <p className="mt-3 text-sm font-semibold text-neutral-900">{composerHasEmail ? "Use a different email" : "Paste an email you found"}</p>
                                  <p className="mt-1 text-xs leading-5 text-neutral-500">From LinkedIn or elsewhere. Add several, separated by commas — the first becomes the sending address.</p>
                                  <label className="mt-3 block text-[11px] font-semibold text-neutral-600" htmlFor="composer-manual-email">
                                    Email address{composerHasEmail ? " (replaces current)" : ""}
                                  </label>
                                  <input
                                    id="composer-manual-email"
                                    type="text"
                                    inputMode="email"
                                    autoComplete="off"
                                    spellCheck={false}
                                    value={manualEmail}
                                    onChange={(event) => { setManualEmail(event.target.value); if (manualEmailError) setManualEmailError(""); }}
                                    placeholder="pritam@conveyd.co.uk"
                                    aria-invalid={Boolean(manualEmailError)}
                                    aria-describedby={manualEmailError ? "composer-manual-email-error" : "composer-manual-email-hint"}
                                    className={`field-input mt-1.5 !h-11 ${manualEmailError ? "!border-[#d97a52] !ring-4 !ring-[#f4976c]/20" : ""}`}
                                  />
                                  <p id="composer-manual-email-hint" className="mt-1 text-[10px] text-neutral-400">We save it to this contact and draft straight away.</p>
                                  {manualParsed.valid.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-1.5" aria-live="polite">
                                      {manualParsed.valid.map((email) => (
                                        <span key={email} className="inline-flex items-center gap-1 rounded-full bg-[#eaf0e0] px-2 py-0.5 text-[10px] font-semibold text-[#41502f]">
                                          <Glyph icon={Check} size={10} strokeWidth={3} /> {email}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {manualParsed.invalid.length > 0 && !manualEmailError && (
                                    <p className="mt-2 text-[11px] font-medium text-[#b54a24]" aria-live="polite">Check: “{manualParsed.invalid[0]}” isn't a complete email yet{manualParsed.invalid.length > 1 ? ` (+${manualParsed.invalid.length - 1} more)` : ""}.</p>
                                  )}
                                  {manualEmailError && (
                                    <p id="composer-manual-email-error" className="mt-2 rounded-lg bg-[#fdeee6] px-2.5 py-1.5 text-[11px] font-medium text-[#8a3d24]" role="alert">{manualEmailError}</p>
                                  )}
                                  <button type="submit" disabled={savingManualEmail || findingEmailId === selectedContact.id || manualParsed.valid.length === 0} className="btn-primary btn-sm mt-3">
                                    {savingManualEmail ? <><span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Saving & drafting…</> : composerHasEmail ? "Replace email" : "Save email & draft"}
                                  </button>
                                </form>
                              </div>

                              {/* Readiness checklist */}
                              <div className="rounded-2xl border border-neutral-200 bg-[#fbfaf6] p-4">
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Before you can send</p>
                                <ul className="mt-2.5 grid gap-2 sm:grid-cols-3">
                                  {[
                                    { done: composerHasEmail, label: "Work email found" },
                                    { done: Boolean(detail.resumeFileName), label: "Resume on file" },
                                    { done: Boolean(detail.emailAccount), label: "Gmail connected" }
                                  ].map((item) => (
                                    <li key={item.label} className="flex items-center gap-2 text-xs font-medium text-neutral-700">
                                      <span className={`grid size-5 shrink-0 place-items-center rounded-full ${item.done ? "bg-[#5f7247] text-white" : "border border-neutral-300 bg-white text-transparent"}`}>
                                        <Glyph icon={Check} size={11} strokeWidth={3} />
                                      </span>
                                      {item.label}
                                    </li>
                                  ))}
                                </ul>
                                {!detail.emailAccount && (
                                  <p className="mt-2.5 text-[11px] leading-4 text-neutral-500">You can draft now and connect Gmail on the review step — sending unlocks automatically.</p>
                                )}
                              </div>
                            </div>
                          )}

                          {composerStep === 2 && (
                            <div className="grid flex-1 content-start gap-3" aria-label="Step 2: draft and polish">
                              {drafting ? (
                                <div className="surface-shimmer rounded-2xl border border-[#dbe3d0] bg-[#f7f9f2] p-5" role="status" aria-live="polite">
                                  <div className="flex items-center gap-3">
                                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#5f7247] text-white">
                                      <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                                    </span>
                                    <div>
                                      <p className="text-sm font-semibold text-neutral-900">Writing a personalized email for {selectedContact.firstName}</p>
                                      <p className="text-xs text-neutral-500">This usually takes 10–20 seconds. Your resume does the talking.</p>
                                    </div>
                                  </div>
                                  <ol className="mt-4 grid gap-2">
                                    {[
                                      "Reading your resume",
                                      `Researching ${detail.lead.name}`,
                                      `Writing for ${selectedContact.firstName}'s role`,
                                      "Adding your follow-up"
                                    ].map((label, index) => (
                                      <li key={label} className={`flex items-center gap-2.5 text-xs font-medium transition ${index < draftStage ? "text-[#41502f]" : index === draftStage ? "text-neutral-900" : "text-neutral-400"}`}>
                                        <span className={`grid size-5 shrink-0 place-items-center rounded-full ${index < draftStage ? "bg-[#5f7247] text-white" : index === draftStage ? "border-2 border-[#a4b885] border-t-transparent animate-spin" : "border border-neutral-300"}`}>
                                          {index < draftStage && <Glyph icon={Check} size={11} strokeWidth={3} />}
                                        </span>
                                        {label}
                                      </li>
                                    ))}
                                  </ol>
                                  <div className="mt-4 grid gap-2" aria-hidden="true">
                                    <div className="h-9 animate-pulse rounded-lg bg-white" />
                                    <div className="h-3 w-11/12 animate-pulse rounded bg-white" />
                                    <div className="h-3 w-full animate-pulse rounded bg-white" />
                                    <div className="h-3 w-9/12 animate-pulse rounded bg-white" />
                                    <div className="h-3 w-10/12 animate-pulse rounded bg-white" />
                                  </div>
                                </div>
                              ) : !composerHasEmail ? (
                                <div className="rounded-2xl border border-dashed border-neutral-300 bg-[#fdfdfc] px-5 py-10 text-center">
                                  <p className="text-sm font-semibold text-neutral-800">An email address comes first</p>
                                  <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-neutral-500">We draft as soon as {selectedContact.firstName} has a work email — so nothing is ever written for the wrong person.</p>
                                  <button type="button" onClick={() => setComposerStep(1)} className="btn-primary btn-sm mt-4">
                                    <Glyph icon={ArrowLeft} size={14} /> Back to Recipient
                                  </button>
                                </div>
                              ) : !draft ? (
                                <div className="rounded-2xl border border-dashed border-neutral-300 bg-[#fdfdfc] px-5 py-10 text-center">
                                  <p className="text-sm font-semibold text-neutral-800">No draft yet for {selectedContact.firstName}</p>
                                  <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-neutral-500">Personalized from your resume, {detail.lead.name}'s research, and this role — never a generic template.</p>
                                  <button type="button" onClick={() => void writeDraft(selectedContact)} className="btn-primary btn-sm mt-4">
                                    <Glyph icon={Sparkles} size={14} /> Write the email
                                  </button>
                                </div>
                              ) : (
                                <>
                                  {/* Toolbar */}
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="inline-flex rounded-full border border-neutral-200 bg-[#f1efe8] p-1" role="tablist" aria-label="Editor view">
                                      {([
                                        { id: "edit" as const, label: "Edit", icon: PenLine },
                                        { id: "preview" as const, label: "Preview", icon: Eye }
                                      ]).map((tab) => (
                                        <button
                                          key={tab.id}
                                          type="button"
                                          role="tab"
                                          aria-selected={draftView === tab.id}
                                          onClick={() => setDraftView(tab.id)}
                                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${draftView === tab.id ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-500 hover:text-neutral-800"}`}
                                        >
                                          <Glyph icon={tab.icon} size={12} /> {tab.label}
                                        </button>
                                      ))}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button type="button" onClick={() => void writeDraft(selectedContact)} disabled={drafting || polishing} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-medium text-neutral-600 transition hover:border-[#a4b885] hover:bg-[#f5f8ee] hover:text-[#4f5f3c] disabled:opacity-50">
                                        <Glyph icon={RotateCcw} size={11} /> Rewrite
                                      </button>
                                      <button type="button" onClick={() => setComposerEditor("body")} disabled={polishing} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-medium text-neutral-700 transition hover:border-[#a4b885] hover:bg-[#f5f8ee] hover:text-[#4f5f3c] disabled:opacity-50">
                                        <Glyph icon={Expand} size={11} /> Full screen
                                      </button>
                                      <button type="button" onClick={() => void copyValue("body", draft.body)} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-medium text-neutral-600 hover:bg-neutral-50">
                                        <Glyph icon={copiedField === "body" ? Check : Copy} size={11} /> {copiedField === "body" ? "Copied" : "Copy"}
                                      </button>
                                    </div>
                                  </div>

                                  {polishNotice && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#cdd8bd] bg-[#eaf0e0] px-3.5 py-2.5 text-xs text-[#33411f]" role="status">
                                      <p className="inline-flex items-center gap-1.5"><Glyph icon={Wand2} size={13} /> {polishNotice}</p>
                                      {polishSnapshot && (
                                        <button type="button" onClick={undoPolish} className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-2 py-1 text-[11px] font-semibold text-[#41502f] shadow-sm transition hover:bg-[#f7f9f2]">
                                          <Glyph icon={RotateCcw} size={11} /> Undo polish
                                        </button>
                                      )}
                                    </div>
                                  )}
                                  {polishError && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e7b7a4] bg-[#fdeee6] px-3.5 py-2.5 text-xs font-medium text-[#8a3d24]" role="alert">
                                      <p>{polishError}</p>
                                      <button type="button" onClick={() => void polishDraft()} disabled={polishing} className="shrink-0 rounded-md bg-white px-2 py-1 text-[11px] font-semibold text-[#8a3d24] shadow-sm hover:bg-[#fff7f2] disabled:opacity-50">Try again</button>
                                    </div>
                                  )}

                                  {/* Editor / preview with polish overlay */}
                                  <div className="relative grid gap-3">
                                    {draftView === "preview" ? (
                                      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm" aria-label="Email preview">
                                        <div className="grid gap-1 border-b border-neutral-100 bg-[#fbfaf6] px-4 py-3 text-xs">
                                          <p className="flex gap-2"><span className="w-12 shrink-0 font-semibold text-neutral-400">From</span><span className="min-w-0 truncate font-medium text-neutral-800">{detail.emailAccount?.email ?? "your Gmail (connect on review step)"}</span></p>
                                          <p className="flex gap-2"><span className="w-12 shrink-0 font-semibold text-neutral-400">To</span><span className="min-w-0 truncate font-medium text-neutral-800">{selectedContact.email}</span></p>
                                          <p className="flex gap-2"><span className="w-12 shrink-0 font-semibold text-neutral-400">Subject</span><span className="min-w-0 truncate font-semibold text-neutral-900">{draft.subject || "—"}</span></p>
                                        </div>
                                        <p className="max-h-96 overflow-y-auto whitespace-pre-wrap px-4 py-3.5 text-sm leading-6 text-neutral-800">{draft.body}</p>
                                        <p className="flex flex-wrap items-center gap-1.5 border-t border-neutral-100 bg-[#fbfaf6] px-4 py-2 text-[10px] text-neutral-500">
                                          <Glyph icon={Paperclip} size={11} /> Resume + cover letter attached automatically
                                        </p>
                                      </div>
                                    ) : (
                                      <div className="grid gap-3">
                                        <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm transition focus-within:border-[#a4b885] focus-within:ring-4 focus-within:ring-[#a4b885]/15">
                                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-2">
                                            <label htmlFor="composer-subject" className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Subject</label>
                                            <span className={`text-[10px] tabular-nums ${draft.subject.length > 170 ? "font-semibold text-[#b54a24]" : "text-neutral-400"}`}>{draft.subject.length}/200</span>
                                          </div>
                                          <input
                                            id="composer-subject"
                                            className="w-full border-0 bg-transparent px-4 py-2.5 text-sm font-medium text-neutral-900 outline-none placeholder:text-neutral-400"
                                            value={draft.subject}
                                            onChange={(event) => setDraft({ ...draft, subject: event.target.value })}
                                            maxLength={200}
                                            placeholder="Subject line"
                                            disabled={polishing}
                                          />
                                        </div>
                                        <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm transition focus-within:border-[#a4b885] focus-within:ring-4 focus-within:ring-[#a4b885]/15">
                                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-2">
                                            <label htmlFor="composer-body" className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Message</label>
                                            <span className="text-[10px] tabular-nums text-neutral-400">{draftWords} words · {draft.body.length.toLocaleString()}/10,000</span>
                                          </div>
                                          <textarea
                                            id="composer-body"
                                            className="min-h-56 w-full resize-y border-0 bg-transparent px-4 py-3 text-sm leading-6 text-neutral-800 outline-none [field-sizing:content]"
                                            value={draft.body}
                                            onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                                            maxLength={10000}
                                            placeholder="Write your message"
                                            disabled={polishing}
                                          />
                                        </div>
                                      </div>
                                    )}

                                    {polishing && (
                                      <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl bg-white/80 p-6 text-center backdrop-blur-[2px]" role="status" aria-live="polite">
                                        <span className="grid size-12 place-items-center rounded-2xl bg-[#5f7247] text-white shadow-lg">
                                          <Glyph icon={Wand2} size={20} />
                                        </span>
                                        <div className="w-full max-w-xs">
                                          <div className="workspace-progress h-1.5 rounded-full" aria-hidden="true" />
                                        </div>
                                        <p className="text-sm font-semibold text-neutral-900">
                                          {["Reading your draft…", "Polishing tone & flow…", polishLength === "keep" ? "Keeping every detail…" : "Tightening the length…"][polishStage]}
                                        </p>
                                        <p className="max-w-xs text-xs leading-5 text-neutral-500">Your facts, links and sign-off stay exactly as they are — only the wording improves.</p>
                                        <span className="inline-flex items-center gap-1" aria-hidden="true">
                                          {[0, 1, 2].map((dot) => (
                                            <span key={dot} className="size-1.5 animate-bounce rounded-full bg-[#5f7247]" style={{ animationDelay: `${dot * 150}ms` }} />
                                          ))}
                                        </span>
                                      </div>
                                    )}
                                  </div>

                                  {/* Polish panel */}
                                  <div id="polish-panel" className="scroll-mt-24 rounded-2xl border border-[#dbe3d0] bg-[#f7f9f2] p-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-900">
                                        <span className="grid size-7 place-items-center rounded-lg bg-[#5f7247] text-white"><Glyph icon={Wand2} size={14} /></span>
                                        Polish this email
                                      </p>
                                      <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-semibold text-[#55613f] ring-1 ring-[#dbe3d0]">Undo anytime</span>
                                    </div>
                                    <p className="mt-1.5 text-xs leading-5 text-neutral-500">Same facts, links and sign-off — just better wording. Pick a tone and length, then polish.</p>
                                    <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">Tone</p>
                                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Polish tone">
                                      {polishToneOptions.map((option) => (
                                        <button
                                          key={option.id}
                                          type="button"
                                          role="radio"
                                          aria-checked={polishTone === option.id}
                                          onClick={() => setPolishTone(option.id)}
                                          disabled={polishing}
                                          className={`rounded-xl border px-3 py-1.5 text-left transition disabled:opacity-50 ${polishTone === option.id ? "border-[#5f7247] bg-[#5f7247] text-white shadow-sm" : "border-neutral-200 bg-white text-neutral-700 hover:border-[#a4b885] hover:bg-[#f5f8ee]"}`}
                                        >
                                          <span className="block text-xs font-semibold leading-tight">{option.label}</span>
                                          <span className={`block text-[9px] leading-tight ${polishTone === option.id ? "text-white/75" : "text-neutral-400"}`}>{option.caption}</span>
                                        </button>
                                      ))}
                                    </div>
                                    <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">Length</p>
                                    <div className="mt-1.5 inline-flex flex-wrap rounded-full border border-neutral-200 bg-white p-1" role="radiogroup" aria-label="Polish length">
                                      {polishLengthOptions.map((option) => (
                                        <button
                                          key={option.id}
                                          type="button"
                                          role="radio"
                                          aria-checked={polishLength === option.id}
                                          onClick={() => setPolishLength(option.id)}
                                          disabled={polishing}
                                          className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${polishLength === option.id ? "bg-neutral-900 text-white shadow-sm" : "text-neutral-500 hover:text-neutral-900"}`}
                                        >
                                          {option.label}
                                        </button>
                                      ))}
                                    </div>
                                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                                      <button type="button" onClick={() => void polishDraft()} disabled={polishing || drafting || !draft.subject.trim() || !draft.body.trim()} className="btn-primary btn-sm">
                                        {polishing ? <><span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Polishing…</> : <><Glyph icon={Wand2} size={14} /> Polish email</>}
                                      </button>
                                      <span className="text-[11px] text-neutral-400">{draftWords} words now{polishLength !== "keep" ? ` · aiming ${polishLength === "shorter" ? "−25%" : "−40%"}` : ""}</span>
                                    </div>
                                  </div>

                                  <p className="rounded-lg bg-[#f4f6ee] px-3 py-2 text-[11px] leading-5 text-[#55613f]">
                                    Drafted from your resume and live company research. Edit anything above — polishing never changes your facts, links or sign-off.
                                  </p>
                                </>
                              )}
                            </div>
                          )}

                          {composerStep === 3 && (
                            <div className="grid flex-1 content-start gap-3" aria-label="Step 3: review and send">
                              {!detail.emailAccount ? (
                                <div className="rounded-2xl border border-[#e9d9a6] bg-[#fdf6e3] p-4">
                                  <p className="text-sm font-semibold text-[#6b5618]">Connect Gmail to send</p>
                                  <p className="mt-1 text-xs leading-5 text-[#7a6423]">ApplyEmail sends from your own Gmail and schedules the follow-up automatically. You'll come straight back to {selectedContact.firstName}.</p>
                                  <div className="mt-3">
                                    <GmailConnectButton returnTo={`/companies?lead=${encodeURIComponent(detail.lead.id)}&contact=${encodeURIComponent(selectedContact.id)}`} />
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#cdd8bd] bg-[#f2f6ea] px-4 py-3 text-xs text-[#33411f]">
                                  <p className="inline-flex items-center gap-1.5"><GmailIcon className="size-4" /> Sending from <span className="font-semibold">{detail.emailAccount.email}</span></p>
                                  {detail.emailAccount.needsRefresh && <span className="text-[#55613f]">token refreshes automatically</span>}
                                </div>
                              )}

                              {draft ? (
                                <>
                                  <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
                                    <div className="grid gap-1 border-b border-neutral-100 bg-[#fbfaf6] px-4 py-3 text-xs">
                                      <p className="flex gap-2"><span className="w-14 shrink-0 font-semibold text-neutral-400">To</span><span className="min-w-0 truncate font-medium text-neutral-800">{selectedContact.fullName} · {selectedContact.email ?? "—"}</span></p>
                                      <p className="flex gap-2"><span className="w-14 shrink-0 font-semibold text-neutral-400">Subject</span><span className="min-w-0 truncate font-semibold text-neutral-900">{draft.subject || "—"}</span></p>
                                      <p className="flex gap-2"><span className="w-14 shrink-0 font-semibold text-neutral-400">Attach</span><span className="inline-flex items-center gap-1 text-neutral-600"><Glyph icon={Paperclip} size={11} /> Resume + cover letter</span></p>
                                    </div>
                                    <p className="max-h-64 overflow-y-auto whitespace-pre-wrap px-4 py-3.5 text-sm leading-6 text-neutral-800">{draft.body}</p>
                                  </div>

                                  <div className="rounded-2xl border border-neutral-200 bg-[#fbfaf6]">
                                    <button
                                      type="button"
                                      onClick={() => setFollowUpOpen((open) => !open)}
                                      aria-expanded={followUpOpen}
                                      className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
                                    >
                                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-800">
                                        <Glyph icon={PenLine} size={13} /> Automatic follow-up · 4 days
                                        <span className="font-normal text-neutral-400">— only if no reply</span>
                                      </span>
                                      <span className={`text-neutral-400 transition-transform ${followUpOpen ? "rotate-180" : ""}`}><Glyph icon={ChevronDown} size={14} /></span>
                                    </button>
                                    {followUpOpen && (
                                      <div className="grid gap-2.5 border-t border-neutral-200 px-4 py-3">
                                        <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Follow-up subject
                                          <input className="field-input !h-10" value={draft.followUpSubject} onChange={(event) => setDraft({ ...draft, followUpSubject: event.target.value })} maxLength={200} />
                                        </label>
                                        <div className="grid gap-1">
                                          <div className="flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-medium text-neutral-600">Follow-up body</span>
                                            <button type="button" onClick={() => setComposerEditor("followUp")} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-medium text-neutral-600 transition hover:border-[#a4b885] hover:bg-[#f5f8ee] hover:text-[#4f5f3c]">
                                              <Glyph icon={Expand} size={11} /> Full screen
                                            </button>
                                          </div>
                                          <textarea className="min-h-24 rounded-lg border border-neutral-200 bg-white p-3 text-xs leading-5 outline-none transition focus:border-[#a4b885] focus:ring-4 focus:ring-[#a4b885]/15" value={draft.followUpBody} onChange={(event) => setDraft({ ...draft, followUpBody: event.target.value })} maxLength={4000} />
                                        </div>
                                        <p className="text-[10px] leading-4 text-neutral-500">Sent only if there is no reply in the Gmail thread. Edit it now, or polish it from the Draft step.</p>
                                      </div>
                                    )}
                                  </div>

                                  <div className="rounded-2xl border border-neutral-200 bg-white p-4">
                                    <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Ready to send?</p>
                                    <ul className="mt-2 grid gap-1.5 text-xs text-neutral-700 sm:grid-cols-2">
                                      {[
                                        { done: composerHasEmail, label: `Recipient email${selectedContact.email ? ` (${selectedContact.email})` : ""}` },
                                        { done: Boolean(draft.subject.trim()), label: "Subject added" },
                                        { done: Boolean(draft.body.trim()), label: `Message written (${draftWords} words)` },
                                        { done: Boolean(detail.emailAccount), label: "Gmail connected" }
                                      ].map((item) => (
                                        <li key={item.label} className="flex items-center gap-2">
                                          <span className={`grid size-5 shrink-0 place-items-center rounded-full ${item.done ? "bg-[#5f7247] text-white" : "border border-neutral-300 text-transparent"}`}>
                                            <Glyph icon={Check} size={11} strokeWidth={3} />
                                          </span>
                                          <span className="min-w-0 truncate">{item.label}</span>
                                        </li>
                                      ))}
                                    </ul>
                                    <button
                                      type="button"
                                      onClick={() => { goToStep(2); requestAnimationFrame(() => document.getElementById("polish-panel")?.scrollIntoView({ behavior: "smooth", block: "center" })); }}
                                      className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#4f5f3c] underline decoration-[#c3d1ab] underline-offset-4 hover:text-[#33411f]"
                                    >
                                      <Glyph icon={Wand2} size={13} /> Polish once more before sending
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <div className="rounded-2xl border border-dashed border-neutral-300 bg-[#fdfdfc] px-5 py-8 text-center">
                                  <p className="text-xs text-neutral-500">Write the draft first, then come back here to review and send.</p>
                                  <button type="button" onClick={() => setComposerStep(2)} className="btn-primary btn-sm mt-3">
                                    <Glyph icon={ArrowLeft} size={13} /> Back to Draft
                                  </button>
                                </div>
                              )}
                              {sendNotice && <p className="rounded-xl border border-[#cdd8bd] bg-[#eaf0e0] px-3.5 py-2.5 text-xs leading-5 text-[#41502f]" role="status">{sendNotice}</p>}
                            </div>
                          )}

                          {/* Forward / back footer */}
                          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-3.5">
                            <button
                              type="button"
                              onClick={() => composerStep === 1 ? scrollToPeople() : goToStep((composerStep - 1) as ComposerStep)}
                              disabled={drafting || polishing || sending}
                              className="btn-ghost btn-sm disabled:opacity-50"
                            >
                              <Glyph icon={ArrowLeft} size={14} />
                              {composerStep === 1 ? "People list" : composerStep === 2 ? "Back · Recipient" : "Back · Draft"}
                            </button>
                            <p className="hidden text-[11px] font-medium text-neutral-400 md:block" aria-live="polite">
                              Step {composerStep} of 3
                              {composerStep === 1 && (composerHasEmail ? " · email ready" : " · add an email to continue")}
                              {composerStep === 2 && (composerHasDraft ? " · polish, then continue" : " · finish the draft to continue")}
                              {composerStep === 3 && (detail.emailAccount ? " · ready when you are" : " · connect Gmail to send")}
                            </p>
                            {composerStep === 1 && (
                              <button
                                type="button"
                                onClick={() => (draft ? goToStep(2) : void writeDraft(selectedContact))}
                                disabled={!composerHasEmail || drafting || findingEmailId === selectedContact.id}
                                className="btn-primary btn-sm"
                              >
                                {drafting ? <><span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> Writing…</> : draft ? "Continue to draft" : "Write email & continue"} <Glyph icon={ArrowRight} size={14} />
                              </button>
                            )}
                            {composerStep === 2 && (
                              <button
                                type="button"
                                onClick={() => goToStep(3)}
                                disabled={!composerHasDraft || drafting || polishing}
                                className="btn-primary btn-sm"
                              >
                                Continue to review <Glyph icon={ArrowRight} size={14} />
                              </button>
                            )}
                            {composerStep === 3 && (
                              <button
                                type="button"
                                onClick={() => void sendEmail()}
                                disabled={sending || !composerHasEmail || !detail.emailAccount || !draft?.subject.trim() || !draft?.body.trim()}
                                className="btn-primary btn-sm"
                              >
                                {sending ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Glyph icon={Send} size={14} />}
                                {sending ? "Sending…" : "Send email"}
                              </button>
                            )}
                          </div>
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
                scrollToComposer();
              }}
              onWrite={() => {
                setPersonViewId(null);
                selectContact(personView, { scroll: true });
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
