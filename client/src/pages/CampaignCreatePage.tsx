import { useEffect, useMemo, useRef, useState } from "react";
import {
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
import { createCampaign } from "../lib/campaigns-api";
import { getContacts, type Contact } from "../lib/contacts-api";
import { getEmailAccount } from "../lib/integrations-api";
import { request } from "../lib/api.js";
import GmailConnectButton from "../components/GmailConnectButton";
import { SiteHeader } from "../components/SiteHeader";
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
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set(preselectedContactIds));
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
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

  const selectedContacts = useMemo(
    () => contacts.filter((contact) => selectedContactIds.has(contact.id)),
    [contacts, selectedContactIds]
  );
  const primary = selectedContacts[0] ?? null;
  const companyName = primary?.companyLead?.name ?? "";
  const companyWebsite = primary?.companyLead?.website ?? null;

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
      user?.id ?? "",
      resume?.updatedAt ?? "",
      leadIntel?.description ? "intel" : "no-intel",
      gmailAddress
    ].join("|");
    if (autoKey.current === key) return;

    const company = companyName || "your team";
    const person = firstName || "there";
    const industryClause = industry ? ` in ${industry.toLowerCase()}` : "";
    const descriptionClause = description
      ? ` ${description.replace(/\s+/g, " ").replace(/\.$/, "")}.`
      : ` I've been following ${company}${industryClause} and really like the direction you're taking.`;
    const proofClause = years
      ? `With ${years}+ years building products${skills ? ` with ${skills}` : ""}, I focus on shipping work that has measurable impact.`
      : skills
        ? `My background is in ${skills}, and I focus on shipping work that has measurable impact.`
        : `I focus on shipping work that has measurable impact.`;

    const nextSubject = `${person}, quick question about ${company}`;
    const nextBody = [
      `Hi {{firstName}},`,
      "",
      `I'm ${myName || "{{myName}}"}, and I wanted to reach out directly about building at ${company}.${descriptionClause}`,
      "",
      `${proofClause} ${company} looks like a strong match for the kind of work I do, and I'd love to be considered for relevant roles on your team.`,
      "",
      "Would you be open to a short conversation this week, or could you point me to the right person? I've attached my resume for context.",
      "",
      "Best,",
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

  async function handleCreate() {
    setError("");
    if (!name.trim()) return setError("Give this campaign a name so you can find it later.");
    if (!subject.trim()) return setError("Add an email subject.");
    if (!templateBody.trim()) return setError("Write the email body.");
    if (selectedContactIds.size === 0) return setError("Select at least one person to email.");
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
        contactIds: Array.from(selectedContactIds)
      });
      navigate(`/campaigns/${result.campaign.id}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create the campaign.");
    } finally {
      setCreating(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#faf9f7]">
        <SiteHeader signedIn />
        <div className="mx-auto grid max-w-6xl gap-4 px-4 py-10 sm:px-6">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-neutral-200" />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="h-96 animate-pulse rounded-2xl border border-neutral-200 bg-white" />
            <div className="h-96 animate-pulse rounded-2xl border border-neutral-200 bg-white" />
          </div>
        </div>
      </div>
    );
  }

  const checklist = [
    { label: "Campaign name", done: Boolean(name.trim()) },
    { label: "Recipients selected", done: selectedContactIds.size > 0 },
    { label: "Subject line", done: Boolean(subject.trim()) },
    { label: "Email body", done: Boolean(templateBody.trim()) },
    { label: "Gmail connected", done: gmailConnected }
  ];
  const readyCount = checklist.filter((item) => item.done).length;

  return (
    <div className="min-h-screen bg-[#faf9f7]">
      <SiteHeader signedIn />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Campaign builder</p>
            <h1 className="page-title mt-1">Create a campaign</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-neutral-600">
              We pre-fill the subject and body from the company, the selected person, and your own profile. Edit anything before creating.
            </p>
          </div>
          <button type="button" onClick={() => navigate("/campaigns")} className="btn-secondary btn-sm">
            Back to campaigns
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
        {error && <div className="alert alert-danger mt-5" role="alert">{error}</div>}

        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="grid gap-5">
            <section className="card-dark p-5" data-reveal>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">01 · Setup</p>
                  <h2 className="mt-1 text-base font-semibold text-neutral-900">Name &amp; recipients</h2>
                </div>
                <span className="pill pill-sage">{selectedContactIds.size} selected</span>
              </div>

              <label className="mt-4 grid gap-1.5 text-[11px] font-medium text-neutral-600">
                Campaign name
                <input
                  className="field"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={`${companyName || "Company"} outreach`}
                  maxLength={160}
                />
              </label>

              <div className="mt-4 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">People</p>
                {primary && (
                  <button
                    type="button"
                    onClick={() => setSelectedContactIds(new Set(contacts.map((contact) => contact.id)))}
                    className="text-[11px] font-medium text-[#4f5f3c] hover:underline"
                  >
                    Select all
                  </button>
                )}
              </div>

              {contacts.length === 0 ? (
                <div className="empty-state mt-3 p-6 text-center text-xs text-neutral-500">
                  No contacts yet. <a className="font-semibold underline" href="/contacts">Find people first</a>.
                </div>
              ) : (
                <ul className="mt-2 grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1">
                  {contacts.map((contact) => {
                    const checked = selectedContactIds.has(contact.id);
                    return (
                      <li key={contact.id}>
                        <button
                          type="button"
                          onClick={() => toggleContact(contact.id)}
                          className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                            checked ? "border-[#b9c9a1] bg-[#f5f8ee]" : "border-neutral-200 bg-white hover:border-neutral-300"
                          }`}
                        >
                          <span className={`grid size-5 shrink-0 place-items-center rounded-md border ${checked ? "border-[#5f7247] bg-[#5f7247] text-white" : "border-neutral-300 bg-white"}`}>
                            {checked && <Glyph icon={Check} size={12} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-neutral-900">{contact.fullName}</span>
                            <span className="block truncate text-[11px] text-neutral-500">
                              {contact.position || "Team member"}{contact.companyLead?.name ? ` · ${contact.companyLead.name}` : ""}
                            </span>
                          </span>
                          {contact.email ? (
                            <span className="hidden max-w-[140px] shrink-0 truncate text-[10px] font-medium text-neutral-500 sm:block">{contact.email}</span>
                          ) : (
                            <span className="shrink-0 rounded-full bg-[#fdf6e3] px-2 py-0.5 text-[10px] font-semibold text-[#7a6423]">No email</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="card-dark p-5" data-reveal>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">02 · Message</p>
                  <h2 className="mt-1 text-base font-semibold text-neutral-900">Subject &amp; body</h2>
                  <p className="mt-1 text-xs leading-5 text-neutral-500">
                    Written for {primary ? `${primary.fullName}${companyName ? ` at ${companyName}` : ""}` : "your first selected person"}, from {myName || "your profile"}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVariables((value) => !value)}
                  className="btn-ghost btn-xs"
                >
                  <Glyph icon={ChevronDown} size={13} /> Variables
                </button>
              </div>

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
                  className="field"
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
                  <h2 className="mt-1 text-base font-semibold text-neutral-900">Sending rhythm &amp; follow-up</h2>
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
                    className="field"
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
                      className="field"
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
                    placeholder={"Hi {{firstName}},\n\nJust following up on my previous note — happy to share more context.\n\nBest,\n{{myName}}"}
                    maxLength={4000}
                  />
                </div>
              )}
            </section>
          </div>

          <aside className="grid gap-4 lg:sticky lg:top-24">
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
                      <p className="truncate text-[10px] text-neutral-500">{primary.email || "No email yet"}</p>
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
                {creating ? <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Glyph icon={Send} size={14} />}
                {creating ? "Creating…" : "Create campaign"}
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
        subtitle="Sent automatically only if there is no reply. Keep it short and reference your first note."
        value={followUpTemplate}
        maxLength={4000}
        saveLabel="Use this follow-up"
        placeholder={"Hi {{firstName}},\n\nJust following up on my previous note — happy to share more context.\n\nBest,\n{{myName}}"}
      />
    </div>
  );
}
