import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Expand,
  FileText,
  Mail,
  MapPin,
  Paperclip,
  Send,
  Sparkles,
  User
} from "lucide-react";
import { createCampaign, generateCampaignTemplate } from "../lib/campaigns-api";
import { getContacts, setPrimaryEmail, type Contact } from "../lib/contacts-api";
import { emailsOf } from "../lib/contact-emails.js";
import { getEmailAccount } from "../lib/integrations-api";
import { request } from "../lib/api.js";
import { toast } from "../lib/feedback.js";
import GmailConnectButton from "../components/GmailConnectButton";
import { Glyph } from "../components/Glyph.js";
import { CompanyLogo } from "../components/CompanyLogo.js";
import { GmailIcon } from "../components/Icons.js";
import { PromptEditor } from "../components/PromptEditor.js";
import type { ResumeRecord } from "../types/research.js";
import type { User as AppUser } from "../types/user.js";

type LeadIntel = {
  name: string;
  website: string | null;
  description: string | null;
  industry: string | null;
  location: string | null;
  fitReason: string | null;
};

const templateVariables = [
  "{{firstName}}",
  "{{lastName}}",
  "{{fullName}}",
  "{{position}}",
  "{{companyName}}",
  "{{companyIndustry}}",
  "{{companyLocation}}",
  "{{myName}}",
  "{{myHeadline}}",
  "{{mySkills}}",
  "{{myExperience}}"
];

function hostOf(website?: string | null) {
  if (!website) return "";
  try {
    return new URL(website.startsWith("http") ? website : `https://${website}`).hostname.replace(/^www\./, "");
  } catch {
    return website;
  }
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function CampaignCreatePage({
  navigate,
  locationState
}: {
  navigate: (path: string) => void;
  locationState?: { contactIds?: string[] };
}) {
  const preselectedContactIds = locationState?.contactIds ?? [];

  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [templateBody, setTemplateBody] = useState("");
  const [includeResume, setIncludeResume] = useState(true);
  const [delayBetweenEmails, setDelayBetweenEmails] = useState(300);
  const [followUpEnabled, setFollowUpEnabled] = useState(false);
  const [followUpDays, setFollowUpDays] = useState(7);
  const [followUpTemplate, setFollowUpTemplate] = useState("");

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set(preselectedContactIds));
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [primarySavingId, setPrimarySavingId] = useState("");
  const [generating, setGenerating] = useState(false);
  const [generationNote, setGenerationNote] = useState("");
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailAddress, setGmailAddress] = useState("");
  const [user, setUser] = useState<AppUser | null>(null);
  const [resume, setResume] = useState<ResumeRecord | null>(null);
  const [leadIntel, setLeadIntel] = useState<LeadIntel | null>(null);
  const [error, setError] = useState("");
  const [showVariables, setShowVariables] = useState(true);
  const [fullScreenField, setFullScreenField] = useState<null | "body" | "followUp">(null);

  const subjectRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const autoKey = useRef("");
  const autoValues = useRef({ subject: "", body: "" });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [contactsResult, emailResult, meResult, resumeResult] = await Promise.allSettled([
        getContacts(),
        getEmailAccount(),
        request<{ user: AppUser }>("/auth/me"),
        request<{ resume: ResumeRecord | null }>("/research/resume")
      ]);
      if (cancelled) return;
      if (contactsResult.status === "fulfilled") setContacts(contactsResult.value.contacts);
      if (emailResult.status === "fulfilled") {
        setGmailConnected(emailResult.value.connected);
        setGmailAddress(emailResult.value.account?.email ?? "");
      }
      if (meResult.status === "fulfilled") setUser(meResult.value.user);
      if (resumeResult.status === "fulfilled") setResume(resumeResult.value.resume);
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  // One campaign targets one company. Group the saved contacts by company so
  // the builder can never mix companies into a single send.
  const companies = useMemo(() => {
    const map = new Map<string, { id: string; name: string; website: string | null; contacts: Contact[] }>();
    for (const contact of contacts) {
      const lead = contact.companyLead;
      if (!lead) continue;
      const entry = map.get(lead.id) ?? {
        id: lead.id,
        name: lead.name,
        website: lead.website ?? null,
        contacts: []
      };
      entry.contacts.push(contact);
      map.set(lead.id, entry);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [contacts]);

  const selectedCompany = companies.find((company) => company.id === selectedCompanyId) ?? null;

  useEffect(() => {
    if (selectedCompanyId || companies.length === 0) return;
    const preselected = contacts.find(
      (contact) => selectedContactIds.has(contact.id) && contact.companyLeadId
    );
    setSelectedCompanyId(preselected?.companyLeadId ?? companies[0]!.id);
  }, [companies, contacts, selectedCompanyId, selectedContactIds]);

  const companyContacts = useMemo(
    () => selectedCompany?.contacts ?? [],
    [selectedCompany]
  );

  const selectedContacts = useMemo(
    () => contacts.filter(
      (contact) =>
        selectedContactIds.has(contact.id) &&
        Boolean(selectedCompanyId) &&
        contact.companyLeadId === selectedCompanyId
    ),
    [contacts, selectedContactIds, selectedCompanyId]
  );
  const primary = selectedContacts[0] ?? null;
  const companyName = selectedCompany?.name ?? "";
  const companyWebsite = selectedCompany?.website ?? null;

  function chooseCompany(companyId: string) {
    setSelectedCompanyId(companyId);
    setSelectedContactIds((current) => {
      const next = new Set<string>();
      for (const contact of contacts) {
        if (contact.companyLeadId === companyId && current.has(contact.id)) next.add(contact.id);
      }
      return next;
    });
    setGenerationNote("");
  }

  useEffect(() => {
    let cancelled = false;
    const leadId = primary?.companyLeadId;
    if (!leadId) {
      setLeadIntel(null);
      return;
    }
    setLeadIntel(null);
    request<{ lead: LeadIntel }>(`/research/leads/${encodeURIComponent(leadId)}`)
      .then((result) => {
        if (!cancelled) setLeadIntel(result.lead);
      })
      .catch(() => {
        if (!cancelled) setLeadIntel(null);
      });
    return () => {
      cancelled = true;
    };
  }, [primary?.companyLeadId]);

  function toggleContact(contactId: string) {
    setSelectedContactIds((current) => {
      const next = new Set(current);
      if (next.has(contactId)) next.delete(contactId);
      else next.add(contactId);
      return next;
    });
  }

  const profile = resume?.profile ?? null;
  const myName = user?.name?.trim() || profile?.fullName?.trim() || "";
  const firstName = primary?.firstName?.trim() || primary?.fullName?.trim().split(/\s+/)[0] || "";
  const industry = leadIntel?.industry || "";
  const description = leadIntel?.description || "";
  const location = leadIntel?.location || "";
  const role = primary?.position?.trim() || "";
  const skills = profile?.skills?.slice(0, 4).join(", ") || "";
  const years = profile?.yearsExperience ?? null;

  // Auto-compose subject + body from the company, the selected employee, and
  // the signed-in user. Re-runs only while the user has not edited by hand.
  useEffect(() => {
    if (!primary) return;
    const key = [
      primary.id,
      selectedCompanyId,
      user?.id ?? "",
      resume?.updatedAt ?? "",
      leadIntel?.description ?? "",
      leadIntel?.industry ?? "",
      gmailAddress
    ].join("|");
    if (autoKey.current === key) return;

    const company = companyName || "your team";
    const person = firstName || "";
    // Turn the researched description into one plain sentence. Descriptions
    // arrive in several shapes ("A cloud-based platform…", "Builds AI-powered
    // software…"), so adapt the grammar instead of pasting a fragment.
    const descriptionText = description.replace(/\s+/g, " ").trim().replace(/[.]+$/, "");
    const descriptionSentence = (() => {
      if (!descriptionText) return "";
      const lower = descriptionText.charAt(0).toLowerCase() + descriptionText.slice(1);
      if (/^(a|an|the)\s/i.test(descriptionText)) return `It's ${lower}.`;
      if (/^(builds|provides|helps|creates|offers|designs|develops|makes|delivers|enables|powers|operates|runs|connects|automates|speciali[sz]es)\b/i.test(descriptionText)) {
        return `${company} ${lower}.`;
      }
      return `${company}: ${descriptionText}.`;
    })();
    const proof = profile?.achievements?.[0]?.replace(/\s+/g, " ").trim().replace(/[.]+$/, "") ?? "";
    const proofLead = proof && !/^[A-Z]{2,}/.test(proof.split(" ")[0] ?? "")
      ? proof.charAt(0).toLowerCase() + proof.slice(1)
      : proof;
    const proofClause = proof
      ? `A recent example: ${proofLead}.`
      : years
        ? `I've spent ${years}+ years building products${skills ? ` with ${skills}` : ""}, mostly taking features from first sketch through production.`
        : skills
          ? `I work mostly with ${skills}, and I like taking a feature from first sketch through production.`
          : "I like taking a feature from first sketch through production and staying close to how it performs for users.";
    const askClause = "Would you be open to a short conversation about where the team is heading, or could you point me to the right person?";

    const nextSubject = person ? `${person}, a note on ${company}` : `A note on engineering at ${company}`;
    const nextBody = [
      `Hi {{firstName}},`,
      "",
      `I'm ${myName || "{{myName}}"}, writing about engineering work at ${company}.${descriptionSentence ? ` ${descriptionSentence}` : ""}`,
      "",
      proofClause,
      "",
      `${askClause} I've attached my resume in case it's useful.`,
      "",
      "Best regards,",
      myName || "{{myName}}"
    ].join("\n");

    const previous = autoValues.current;
    setSubject((current) => (!current.trim() || current === previous.subject ? nextSubject : current));
    setTemplateBody((current) => (!current.trim() || current === previous.body ? nextBody : current));
    if (!name.trim() && company) {
      setName((current) => current.trim() ? current : `${company}${primary.position ? ` · ${primary.position}` : ""} outreach`);
    }
    autoKey.current = key;
    autoValues.current = { subject: nextSubject, body: nextBody };
  }, [primary, user?.id, resume?.updatedAt, leadIntel, gmailAddress, companyName, firstName, role, industry, description, skills, years, myName, name]);

  const previewValues: Record<string, string> = {
    firstName,
    lastName: primary?.lastName ?? "",
    fullName: primary?.fullName ?? "",
    position: role,
    email: primary?.email ?? "",
    companyName: companyName || "the company",
    companyWebsite: hostOf(companyWebsite),
    companyIndustry: industry,
    companyLocation: location,
    companyDescription: description,
    myName: myName || "Your name",
    myHeadline: profile?.headline ?? "",
    mySkills: skills,
    myExperience: years !== null ? String(years) : ""
  };

  function resolve(template: string) {
    return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
      const value = previewValues[key];
      return value && value.trim() ? value : `{{${key}}}`;
    });
  }

  function insertVariable(token: string, target: "subject" | "body") {
    const element = target === "subject" ? subjectRef.current : bodyRef.current;
    const value = target === "subject" ? subject : templateBody;
    const setter = target === "subject" ? setSubject : setTemplateBody;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${token}${value.slice(end)}`;
    setter(next);
    window.requestAnimationFrame(() => {
      element?.focus();
      const cursor = start + token.length;
      element?.setSelectionRange(cursor, cursor);
    });
  }

  async function generateWithAi() {
    setError("");
    setGenerationNote("");
    if (!selectedCompanyId) {
      setError("Choose the company for this campaign first.");
      return;
    }
    if (!primary) {
      setError("Select at least one person at this company so we know who the email is for.");
      return;
    }

    setGenerating(true);
    try {
      const result = await generateCampaignTemplate({
        leadId: selectedCompanyId,
        contactId: primary.id
      });
      setSubject(result.draft.subject);
      setTemplateBody(result.draft.body);
      if (result.draft.followUpBody?.trim()) {
        setFollowUpTemplate(result.draft.followUpBody);
        setFollowUpEnabled(true);
      }
      autoKey.current = "";
      setGenerationNote(
        `Written for ${result.companyName}, with ${primary.fullName.split(/\s+/)[0]}'s greeting and name turned into variables. Every selected person gets their own copy, and you can edit each one after creating the campaign.`
      );
      toast.success("Campaign email written and aligned to the company.");
    } catch (generateError) {
      const message = generateError instanceof Error ? generateError.message : "Could not write the campaign email.";
      setError(message);
      toast.error(message);
    } finally {
      setGenerating(false);
    }
  }

  async function changeSendingEmail(contact: Contact, email: string) {
    if (email === contact.email || primarySavingId) return;
    setPrimarySavingId(contact.id);
    try {
      const { contact: updated } = await setPrimaryEmail(contact.id, email);
      setContacts((current) => current.map((item) => item.id === updated.id ? { ...item, ...updated } : item));
      toast.success(`Sending to ${contact.fullName} now uses ${email}.`);
    } catch (changeError) {
      const message = changeError instanceof Error ? changeError.message : "Could not change the sending email.";
      setError(message);
      toast.error(message);
    } finally {
      setPrimarySavingId("");
    }
  }

  async function handleCreate() {
    setError("");
    if (!selectedCompanyId) return setError("Choose the company this campaign is for.");
    if (!name.trim()) return setError("Give this campaign a name so you can find it later.");
    if (!subject.trim()) return setError("Add an email subject.");
    if (!templateBody.trim()) return setError("Write the email body.");
    if (selectedContacts.length === 0) return setError("Select at least one person at this company to email.");
    const missingEmail = selectedContacts.find((contact) => !contact.email);
    if (missingEmail) {
      return setError(`${missingEmail.fullName} has no email yet. Find an email for them, or remove them from this campaign.`);
    }
    if (!gmailConnected) return setError("Connect Gmail before creating the campaign.");

    setCreating(true);
    try {
      const result = await createCampaign({
        name: name.trim(),
        subject: subject.trim(),
        templateBody,
        includeResume,
        delayBetweenEmails,
        followUpEnabled,
        followUpDays,
        followUpTemplate: followUpEnabled ? followUpTemplate : undefined,
        contactIds: selectedContacts.map((contact) => contact.id)
      });
      toast.success("Campaign created.");
      navigate(`/campaigns/${result.campaign.id}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create the campaign.");
      toast.error(createError instanceof Error ? createError.message : "Could not create the campaign.");
    } finally {
      setCreating(false);
    }
  }

  if (loading) {
    return (
      <main className="workspace-ui app-aurora min-h-screen pb-24 text-neutral-900 sm:pb-0">
        <div className="mx-auto grid max-w-6xl gap-4 px-4 py-10 sm:px-6">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-neutral-200" />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="h-96 animate-pulse rounded-2xl border border-neutral-200 bg-white" />
            <div className="h-96 animate-pulse rounded-2xl border border-neutral-200 bg-white" />
          </div>
        </div>
      </main>
    );
  }

  const checklist = [
    { label: "Campaign name", done: Boolean(name.trim()) },
    { label: "Recipients selected", done: selectedContacts.length > 0 },
    { label: "Subject line", done: Boolean(subject.trim()) },
    { label: "Email body", done: Boolean(templateBody.trim()) },
    { label: "Gmail connected", done: gmailConnected }
  ];
  const readyCount = checklist.filter((item) => item.done).length;

  return (
    <main className="workspace-ui app-aurora min-h-screen pb-24 text-neutral-900 sm:pb-0">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Campaign builder</p>
            <h1 className="page-title mt-1">Create a campaign</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-600">
              Pick one company, choose the people to contact, then let ApplyEmail write a company-aligned email from your resume. Every recipient gets an editable copy before anything sends.
            </p>
          </div>
          <button type="button" onClick={() => navigate("/campaigns")} className="btn-secondary btn-sm max-sm:w-full max-sm:justify-center">
            <Glyph icon={ArrowLeft} size={14} /> Back to campaigns
          </button>
        </div>

        {!loading && !gmailConnected && (
          <div className="alert alert-warning mt-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">Gmail is not connected</p>
              <p className="mt-0.5 text-xs">Connect your own Gmail to send and schedule follow-ups.</p>
            </div>
            <GmailConnectButton />
          </div>
        )}
        {error && <div className="alert alert-error mt-5" role="alert">{error}</div>}

        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="grid gap-5">
            <section className="card-dark p-5" data-reveal>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">01 · Setup</p>
                  <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-neutral-900">Name &amp; recipients</h2>
                </div>
                <span className="pill pill-sage">{selectedContacts.length} selected</span>
              </div>

              <label className="mt-4 grid gap-1.5 text-[11px] font-medium text-neutral-600">
                Campaign name
                <input
                  className="field-input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={`${companyName || "Company"} outreach`}
                  maxLength={160}
                />
              </label>

              <div className="mt-4 grid gap-2">
                <label htmlFor="campaign-company" className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                  Company
                </label>
                {companies.length === 0 ? (
                  <div className="empty-state p-4 text-center text-xs text-neutral-500">
                    No companies with contacts yet. <a className="font-semibold underline" href="/companies">Find a company</a> first.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-3">
                      <select
                        id="campaign-company"
                        className="field-input max-w-sm"
                        value={selectedCompanyId}
                        onChange={(event) => chooseCompany(event.target.value)}
                      >
                        {companies.map((company) => (
                          <option key={company.id} value={company.id}>
                            {company.name} · {company.contacts.length} {company.contacts.length === 1 ? "person" : "people"}
                          </option>
                        ))}
                      </select>
                      {selectedCompany && (
                        <span className="inline-flex min-w-0 items-center gap-2 rounded-xl border border-neutral-200 bg-[#fbfaf6] px-3 py-2">
                          <CompanyLogo name={selectedCompany.name} website={selectedCompany.website} size="xs" />
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-semibold text-neutral-800">{selectedCompany.name}</span>
                            <span className="block truncate text-[10px] text-neutral-500">
                              {selectedCompany.contacts.length} saved {selectedCompany.contacts.length === 1 ? "person" : "people"}
                            </span>
                          </span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] leading-5 text-neutral-500">
                      One campaign targets one company, so every email can be written around that company instead of a generic template.
                    </p>
                  </>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">People to email</p>
                <div className="flex items-center gap-3">
                  {companyContacts.some((contact) => !contact.email) && (
                    <span className="hidden text-[10px] text-neutral-400 sm:inline">People without an email can be selected after you find one</span>
                  )}
                  {companyContacts.some((contact) => contact.email) && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedContactIds(
                          new Set(companyContacts.filter((contact) => contact.email).map((contact) => contact.id))
                        )
                      }
                      className="text-[11px] font-medium text-[#4f5f3c] hover:underline"
                    >
                      Select everyone with an email
                    </button>
                  )}
                </div>
              </div>

              {companyContacts.length === 0 ? (
                <div className="empty-state mt-3 p-6 text-center text-xs text-neutral-500">
                  No people saved for this company yet. <a className="font-semibold underline" href="/companies">Find people first</a>.
                </div>
              ) : (
                <ul className="mt-2 grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1">
                  {companyContacts.map((contact) => {
                    const checked = selectedContactIds.has(contact.id);
                    const hasEmail = Boolean(contact.email);
                    const contactEmails = emailsOf(contact);
                    return (
                      <li
                        key={contact.id}
                        className={`flex items-center gap-2 rounded-xl border p-2 transition ${
                          !hasEmail
                            ? "cursor-not-allowed border-neutral-200 bg-neutral-50/70 opacity-70"
                            : checked
                              ? "border-[#b9c9a1] bg-[#f5f8ee]"
                              : "border-neutral-200 bg-white hover:border-neutral-300"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleContact(contact.id)}
                          aria-pressed={checked}
                          disabled={!hasEmail}
                          title={hasEmail ? undefined : "No email on file — find one from the company page before adding this person."}
                          className="flex min-w-0 flex-1 items-center gap-3 p-1 text-left"
                        >
                          <span className={`grid size-5 shrink-0 place-items-center rounded-md border ${checked ? "border-[#5f7247] bg-[#5f7247] text-white" : "border-neutral-300 bg-white"}`}>
                            {checked && <Glyph icon={Check} size={12} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-neutral-900">{contact.fullName}</span>
                            <span className="block truncate text-[11px] text-neutral-500">
                              {contact.position || "Team member"}
                            </span>
                          </span>
                        </button>
                        {contactEmails.length > 1 ? (
                          <select
                            value={contact.email ?? ""}
                            disabled={primarySavingId === contact.id}
                            onChange={(event) => void changeSendingEmail(contact, event.target.value)}
                            aria-label={`Sending email for ${contact.fullName}`}
                            className="max-w-40 shrink-0 rounded-lg border border-[#d7e0c8] bg-white px-2 py-1 text-[10px] font-medium text-[#41502f] outline-none focus:border-[#a4b885] disabled:opacity-50"
                          >
                            {contactEmails.map((email) => (
                              <option key={email} value={email}>{email}</option>
                            ))}
                          </select>
                        ) : hasEmail ? (
                          <span className="hidden max-w-[160px] shrink-0 truncate text-[10px] font-medium text-neutral-500 sm:block">{contact.email}</span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-[#fdf6e3] px-2 py-0.5 text-[10px] font-semibold text-[#7a6423]">No email</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {companyContacts.length > 0 && !companyContacts.some((contact) => contact.email) && (
                <div className="mt-3 rounded-xl border border-[#fbe8a6] bg-[#fffeef] px-3 py-2.5 text-[11px] leading-5 text-[#7d571f]">
                  None of these people have a work email yet. Open the company to find emails first, then come back to build the campaign.
                  <button
                    type="button"
                    onClick={() => navigate(`/companies?lead=${encodeURIComponent(selectedCompanyId)}`)}
                    className="ml-1 font-semibold underline underline-offset-2"
                  >
                    Find emails
                  </button>
                </div>
              )}
            </section>

            <section className="card-dark p-5" data-reveal>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">02 · Message</p>
                  <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-neutral-900">Subject &amp; body</h2>
                  <p className="mt-1 text-xs leading-5 text-neutral-500">
                    Written for {primary ? `${primary.fullName}${companyName ? ` at ${companyName}` : ""}` : "your first selected person"}, from {myName || "your profile"}.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void generateWithAi()}
                    disabled={generating || !primary || !selectedCompanyId}
                    className="btn-primary btn-xs disabled:opacity-50"
                  >
                    <Glyph icon={Sparkles} size={13} />
                    {generating ? "Writing for the company…" : "Write the best email"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowVariables((value) => !value)}
                    className="btn-ghost btn-xs"
                  >
                    <Glyph icon={ChevronDown} size={13} /> Variables
                  </button>
                </div>
              </div>

              {generationNote && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#dbe4c4] bg-[#f5f8ee] px-3 py-2 text-[11px] leading-5 text-[#43522f]">
                  <Glyph icon={Sparkles} size={13} className="mt-0.5 shrink-0" />
                  <span>{generationNote}</span>
                </div>
              )}

              {showVariables && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {templateVariables.map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => insertVariable(token, "body")}
                      className="rounded-md border border-neutral-200 bg-white px-2 py-1 font-mono text-[10px] text-neutral-600 transition hover:border-[#b9c9a1] hover:bg-[#f5f8ee]"
                    >
                      {token}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => insertVariable("{{firstName}}", "subject")}
                    className="rounded-md border border-neutral-200 bg-white px-2 py-1 font-mono text-[10px] text-neutral-600 transition hover:border-[#b9c9a1] hover:bg-[#f5f8ee]"
                  >
                    + subject
                  </button>
                </div>
              )}

              <label className="mt-4 grid gap-1.5 text-[11px] font-medium text-neutral-600">
                Subject
                <input
                  ref={subjectRef}
                  className="field-input"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  placeholder="Quick question about {{companyName}}"
                  maxLength={200}
                />
              </label>

              <div className="mt-3 grid gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-neutral-600">Body</span>
                  <button
                    type="button"
                    onClick={() => setFullScreenField("body")}
                    className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-medium text-neutral-600 transition hover:border-[#a4b885] hover:bg-[#f5f8ee] hover:text-[#4f5f3c]"
                  >
                    <Glyph icon={Expand} size={11} /> Full screen
                  </button>
                </div>
                <textarea
                  ref={bodyRef}
                  aria-label="Email body"
                  className="min-h-64 w-full resize-y rounded-xl border border-neutral-200 bg-white p-3.5 text-sm leading-6 text-neutral-800 outline-none transition [field-sizing:content] focus:border-[#a4b885] focus:ring-4 focus:ring-[#a4b885]/15"
                  value={templateBody}
                  onChange={(event) => setTemplateBody(event.target.value)}
                  placeholder="Hi {{firstName}}, …"
                  maxLength={12000}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[10px] text-neutral-400">
                <span>Variables are filled per recipient when the campaign sends.</span>
                <span className="tabular-nums">{templateBody.length}/12,000</span>
              </div>

              <div className="mt-4 grid gap-2 rounded-xl border border-neutral-200 bg-[#fbfaf6] p-3">
                <label className="flex items-center justify-between gap-3 text-xs font-medium text-neutral-700">
                  <span className="inline-flex items-center gap-2"><Glyph icon={Paperclip} size={13} /> Attach my resume</span>
                  <input type="checkbox" checked={includeResume} onChange={(event) => setIncludeResume(event.target.checked)} className="size-4 accent-[#5f7247]" />
                </label>
                <p className="text-[10px] leading-4 text-neutral-500">
                  {resume?.fileName ? `Will attach ${resume.fileName}.` : "Upload a resume in Research to attach the original file."}
                </p>
              </div>
            </section>

            <section className="card-dark p-5" data-reveal>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">03 · Delivery</p>
                  <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-neutral-900">Sending rhythm &amp; follow-up</h2>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-neutral-700">
                  Follow-ups
                  <input type="checkbox" checked={followUpEnabled} onChange={(event) => setFollowUpEnabled(event.target.checked)} className="size-4 accent-[#5f7247]" />
                </label>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-[11px] font-medium text-neutral-600">
                  Delay between emails (seconds)
                  <input
                    type="number"
                    className="field-input"
                    value={delayBetweenEmails}
                    onChange={(event) => setDelayBetweenEmails(Number(event.target.value))}
                    min={60}
                    max={3600}
                  />
                  <span className="text-[10px] font-normal text-neutral-400">300 seconds (5 minutes) avoids spam flags.</span>
                </label>
                {followUpEnabled && (
                  <label className="grid gap-1.5 text-[11px] font-medium text-neutral-600">
                    Follow-up after (days)
                    <input
                      type="number"
                      className="field-input"
                      value={followUpDays}
                      onChange={(event) => setFollowUpDays(Number(event.target.value))}
                      min={1}
                      max={30}
                    />
                  </label>
                )}
              </div>

              {followUpEnabled && (
                <div className="mt-3 grid gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="follow-up-template" className="text-[11px] font-medium text-neutral-600">Follow-up template</label>
                    <button
                      type="button"
                      onClick={() => setFullScreenField("followUp")}
                      className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] font-medium text-neutral-600 transition hover:border-[#a4b885] hover:bg-[#f5f8ee] hover:text-[#4f5f3c]"
                    >
                      <Glyph icon={Expand} size={11} /> Full screen
                    </button>
                  </div>
                  <textarea
                    id="follow-up-template"
                    className="min-h-24 w-full rounded-xl border border-neutral-200 bg-white p-3 text-xs leading-5 outline-none focus:border-[#a4b885] focus:ring-4 focus:ring-[#a4b885]/15"
                    value={followUpTemplate}
                    onChange={(event) => setFollowUpTemplate(event.target.value)}
                    placeholder={"Hi {{firstName}},\n\nJust checking you saw my note — no rush at all. Is there anything else I can do on my end?\n\nBest,\n{{myName}}"}
                    maxLength={4000}
                  />
                </div>
              )}
            </section>
          </div>

          <aside className="grid gap-4 lg:sticky lg:top-6">
            <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm" data-reveal>
              <div className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-[#fbfaf6] px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-neutral-500">Live preview</p>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf0e0] px-2 py-0.5 text-[10px] font-semibold text-[#4f5f3c]">
                  <Glyph icon={Sparkles} size={11} /> Auto-filled
                </span>
              </div>

              <div className="p-4">
                {primary ? (
                  <div className="flex items-center gap-2.5 border-b border-neutral-100 pb-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#eef1e6] text-[11px] font-bold text-[#4f5f3c]">{initialsOf(primary.fullName)}</span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-neutral-900">{primary.fullName}</p>
                      <p className="truncate text-[10px] text-neutral-500">{emailsOf(primary).join(' · ') || "No email yet"}</p>
                    </div>
                  </div>
                ) : (
                  <p className="border-b border-neutral-100 pb-3 text-[11px] text-neutral-500">Select a person to preview the email.</p>
                )}

                <div className="mt-3 grid gap-1 text-[11px] text-neutral-500">
                  <p className="flex items-center gap-1 truncate"><GmailIcon className="size-3 shrink-0" /><span className="font-semibold text-neutral-700">From:</span> {gmailAddress || "your Gmail"}</p>
                  <p className="truncate"><span className="font-semibold text-neutral-700">To:</span> {primary?.email || primary?.fullName || "recipient"}</p>
                </div>

                <p className="mt-3 text-sm font-semibold leading-5 text-neutral-900">
                  {resolve(subject) || "Your subject line appears here"}
                </p>
                <div className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-neutral-100 bg-[#fdfdfc] p-3 text-xs leading-5 text-neutral-700">
                  {resolve(templateBody) || "Your message appears here as you type."}
                </div>

                {primary && companyName && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-neutral-200 bg-[#fbfaf6] p-2.5">
                    <CompanyLogo name={companyName} website={companyWebsite} size="xs" />
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold text-neutral-800">{companyName}</p>
                      <p className="truncate text-[10px] text-neutral-500">{[industry, location || hostOf(companyWebsite)].filter(Boolean).join(" · ") || "Company"}</p>
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="card-dark p-4" data-reveal>
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-neutral-500">Ready to send</p>
                <span className="text-[11px] font-bold text-neutral-800">{readyCount}/{checklist.length}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-200">
                <div className="h-full rounded-full bg-[#7f9a5f] transition-all" style={{ width: `${(readyCount / checklist.length) * 100}%` }} />
              </div>
              <ul className="mt-3 grid gap-1.5">
                {checklist.map((item) => (
                  <li key={item.label} className="flex items-center gap-2 text-[11px]">
                    <span className={`grid size-4 shrink-0 place-items-center rounded-full ${item.done ? "bg-[#5f7247] text-white" : "border border-neutral-300 bg-white text-transparent"}`}>
                      <Glyph icon={Check} size={10} />
                    </span>
                    <span className={item.done ? "text-neutral-700" : "text-neutral-400"}>{item.label}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => void handleCreate()}
                disabled={creating || !gmailConnected}
                className="btn-primary btn-md mt-4 w-full"
              >
                <Glyph icon={Send} size={14} />
                Create campaign
              </button>
              <p className="mt-2 text-center text-[10px] leading-4 text-neutral-500">
                You review and start sending from the campaign page.
              </p>
            </section>
          </aside>
        </div>
      </div>

      <PromptEditor
        open={fullScreenField === "body"}
        onClose={() => setFullScreenField(null)}
        onSave={(value) => {
          setTemplateBody(value);
          setFullScreenField(null);
        }}
        title="Write your campaign email"
        eyebrow="EMAIL BODY"
        subtitle="This is the message every recipient receives. Template variables are filled in per person when the campaign sends."
        value={templateBody}
        maxLength={12000}
        saveLabel="Use this email"
        placeholder="Hi {{firstName}}, …"
      />

      <PromptEditor
        open={fullScreenField === "followUp"}
        onClose={() => setFullScreenField(null)}
        onSave={(value) => {
          setFollowUpTemplate(value);
          setFullScreenField(null);
        }}
        title="Write your follow-up"
        eyebrow="FOLLOW-UP"
        subtitle="Sent automatically only if there is no reply. Keep it to 2–3 short sentences: a gentle check-in, then an offer to help or ask for an update."
        value={followUpTemplate}
        maxLength={4000}
        saveLabel="Use this follow-up"
        placeholder={"Hi {{firstName}},\n\nJust checking you saw my note — no rush at all. Is there anything else I can do on my end?\n\nBest,\n{{myName}}"}
      />
    </main>
  );
}
