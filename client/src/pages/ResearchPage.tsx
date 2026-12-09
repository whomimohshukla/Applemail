import { useEffect, useMemo, useRef, useState } from "react";
import { request, uploadFile } from "../lib/api.js";
import type { ResearchFilters, ResearchModel, ResearchRun, ResearchRunSummary, ResumeProfile, ResumeRecord } from "../types/research.js";
import { SiteHeader } from "../components/SiteHeader.js";
import { Glyph } from "../components/Glyph.js";
import { ArrowRight, Check, Expand, MapPin, SlidersHorizontal } from "lucide-react";
import { ResumePickerModal } from "../components/ResumePickerModal.js";
import { PromptEditor } from "../components/PromptEditor.js";
import { FlowShowcase } from "../components/FlowShowcase.js";
import { FullscreenModal } from "../components/FullscreenModal.js";
import { CompanyLogo } from "../components/CompanyLogo.js";
import { YCombinatorIcon, LinkedInIcon } from "../components/Icons.js";
import type { CompanyEnrichment } from "../types/research.js";
import type { User } from "../types/user.js";

type ModelReadiness = {
  models: ResearchModel[];
  aiConfigured: boolean;
  searchConfigured: boolean;
};

const defaultModel = "google/gemini-2.5-flash";
type ResearchStep = "resume" | "search" | "results";

const briefPresets = [
  {
    label: "Remote SaaS",
    text: "Find remote-friendly B2B SaaS startups where a full-stack engineer can own product features end to end and work directly with product and design."
  },
  {
    label: "Climate tech",
    text: "Find early-stage climate and energy software companies where my full-stack TypeScript, React and Node.js experience can make a practical impact."
  },
  {
    label: "AI products",
    text: "Find product companies building practical AI applications where I can contribute across backend systems, frontend product work and third-party integrations."
  },
  {
    label: "Fintech",
    text: "Find growing fintech companies where my TypeScript, React, Node.js, PostgreSQL and AWS experience fits their product and platform work."
  }
];

function splitList(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function splitLines(value: string) {
  return value.split("\n").map((item) => item.trim()).filter(Boolean);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function hiringSignal(evidence: ResearchRun["companies"][number]["evidence"]) {
  const text = evidence.map((source) => `${source.title} ${source.content}`).join(" ");
  const hasJobSource = evidence.some((source) =>
    /(?:wellfound\.com\/jobs|jobs\.ashbyhq\.com|boards\.greenhouse\.io|jobs\.lever\.co|\/careers?(?:\/|$))/i.test(source.url)
  );
  if (hasJobSource || /\b(apply now|apply for|job opening|open role|open position|currently hiring|we're hiring|we are hiring|vacancy|careers at)\b/i.test(text)) {
    return "Hiring or job-listing signal found — verify it is still active";
  }
  if (/\b(no open roles|no current openings|no vacancies|not currently hiring)\b/i.test(text)) {
    return "A source says there are no open roles";
  }
  return "No public job listing verified — direct contact may still be worthwhile";
}

export function ResearchPage({
  user,
  onOpenCompanies,
  onOpenCompany
}: {
  user: User;
  onOpenCompanies: () => void;
  onOpenCompany: (leadId: string) => void;
}) {
  const [resume, setResume] = useState<ResumeRecord | null>(null);
  const [profileDraft, setProfileDraft] = useState<ResumeProfile | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [models, setModels] = useState<ModelReadiness | null>(null);
  const [runs, setRuns] = useState<ResearchRunSummary[]>([]);
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [prompt, setPrompt] = useState("");
  const [maxTeamSize, setMaxTeamSize] = useState("");
  const [industries, setIndustries] = useState("");
  const [locations, setLocations] = useState("");
  const [remoteFriendly, setRemoteFriendly] = useState(false);
  const [resultLimit, setResultLimit] = useState("10");
  const [loadingPage, setLoadingPage] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [researching, setResearching] = useState(false);
  const [researchStage, setResearchStage] = useState(0);
  const [providersUsed, setProvidersUsed] = useState<string[]>([]);
  const researchStageTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [completedRun, setCompletedRun] = useState<ResearchRun | null>(null);
  const [openingRunId, setOpeningRunId] = useState("");
  const [error, setError] = useState("");
  const [activeStep, setActiveStep] = useState<ResearchStep>("resume");
  const [resumeError, setResumeError] = useState("");
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferencesMessage, setPreferencesMessage] = useState("");
  const [reviewingCriteria, setReviewingCriteria] = useState(false);
  const [resumeModalOpen, setResumeModalOpen] = useState(false);
  const [promptEditorOpen, setPromptEditorOpen] = useState(false);
  const [flowOpen, setFlowOpen] = useState(false);
  const [flowStep, setFlowStep] = useState(0);
  const [resultsOpen, setResultsOpen] = useState(false);
  const resumeStepRef = useRef<HTMLElement>(null);
  const searchStepRef = useRef<HTMLElement>(null);
  const resultsStepRef = useRef<HTMLElement>(null);

  const modelOptions = useMemo(() => models?.models ?? [], [models]);

  function jumpToStep(step: ResearchStep) {
    setActiveStep(step);
    const target = {
      resume: resumeStepRef.current,
      search: searchStepRef.current,
      results: resultsStepRef.current
    }[step];
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      request<{ resume: ResumeRecord | null }>("/research/resume"),
      request<{ runs: ResearchRunSummary[] }>("/research/runs"),
      request<ModelReadiness>("/research/models"),
      request<{ preferences: ResearchFilters }>("/research/preferences")
    ]).then(([resumeResult, runResult, readiness, preferencesResult]) => {
      if (!active) return;
      const failures: string[] = [];
      if (resumeResult.status === "fulfilled") {
        setResume(resumeResult.value.resume);
        setProfileDraft(resumeResult.value.resume?.profile ?? null);
        setPrompt(resumeResult.value.resume?.suggestedPrompt ?? "");
      } else {
        failures.push(resumeResult.reason instanceof Error ? resumeResult.reason.message : "Could not load your resume.");
      }
      if (runResult.status === "fulfilled") {
        setRuns(runResult.value.runs);
      } else {
        failures.push(runResult.reason instanceof Error ? runResult.reason.message : "Could not load recent research chats.");
      }
      if (readiness.status === "fulfilled") {
        setModels(readiness.value);
        setSelectedModel(readiness.value.models.find((model) => model.id === defaultModel)?.id ?? readiness.value.models[0]?.id ?? defaultModel);
      } else {
        failures.push(readiness.reason instanceof Error ? readiness.reason.message : "Could not load AI model configuration.");
      }
      if (preferencesResult.status === "fulfilled") {
        setMaxTeamSize(preferencesResult.value.preferences.maxTeamSize?.toString() ?? "");
        setIndustries(preferencesResult.value.preferences.industries.join(", "));
        setLocations(preferencesResult.value.preferences.locations.join(", "));
        setRemoteFriendly(preferencesResult.value.preferences.remoteFriendly);
        setResultLimit(Math.max(10, preferencesResult.value.preferences.resultLimit).toString());
      } else {
        failures.push(preferencesResult.reason instanceof Error ? preferencesResult.reason.message : "Could not load your saved research preferences.");
      }
      if (failures.length > 0) setError(failures.join(" "));
    }).finally(() => {
      if (active) setLoadingPage(false);
    });
    return () => { active = false; };
  }, []);

  async function handleUploadFile(file: File) {
    setResumeError("");
    if (!/\.(pdf|docx)$/i.test(file.name)) {
      setResumeError("Choose a PDF or DOCX resume.");
      return false;
    }
    if (file.size > 8 * 1024 * 1024) {
      setResumeError("Resume files must be 8 MB or smaller.");
      return false;
    }
    if (!models?.aiConfigured) {
      setResumeError("Resume analysis is not configured. Add an OpenAI or Gemini API key to server/.env first.");
      return false;
    }
    setUploading(true);
    try {
      const result = await uploadFile<{ resume: ResumeRecord }>("/research/resume", file, selectedModel);
      setResume(result.resume);
      setProfileDraft(result.resume.profile);
      setPrompt(result.resume.suggestedPrompt);
      setResumeError("");
      setActiveStep("search");
      return true;
    } catch (uploadError) {
      setResumeError(uploadError instanceof Error ? uploadError.message : "Could not analyze this resume.");
      return false;
    } finally {
      setUploading(false);
    }
  }

  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    await handleUploadFile(file);
  }

  function updateProfileDraft<K extends keyof ResumeProfile>(key: K, value: ResumeProfile[K]) {
    setProfileDraft((current) => current ? { ...current, [key]: value } : current);
  }

  async function saveResumeProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileDraft) return;
    const refreshSuggestedPrompt = !resume || prompt === resume.suggestedPrompt;
    setSavingProfile(true);
    setResumeError("");
    setProfileMessage("");
    try {
      const result = await request<{ resume: ResumeRecord }>("/research/resume/profile", {
        method: "PATCH",
        body: JSON.stringify(profileDraft)
      });
      setResume(result.resume);
      setProfileDraft(result.resume.profile);
      if (refreshSuggestedPrompt) setPrompt(result.resume.suggestedPrompt);
      setEditingProfile(false);
      setProfileMessage(refreshSuggestedPrompt
        ? "Resume profile saved and your suggested brief was refreshed."
        : "Resume profile saved. Your edited search brief was kept.");
    } catch (saveError) {
      setResumeError(saveError instanceof Error ? saveError.message : "Could not save your resume profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveResearchPreferences() {
    setSavingPreferences(true);
    setPreferencesMessage("");
    setError("");
    const preferences: ResearchFilters = {
      maxTeamSize: maxTeamSize.trim() ? Number(maxTeamSize) : null,
      industries: splitList(industries),
      locations: splitList(locations),
      remoteFriendly,
      resultLimit: Number(resultLimit)
    };
    try {
      const result = await request<{ preferences: ResearchFilters }>("/research/preferences", {
        method: "PUT",
        body: JSON.stringify(preferences)
      });
      setMaxTeamSize(result.preferences.maxTeamSize?.toString() ?? "");
      setIndustries(result.preferences.industries.join(", "));
      setLocations(result.preferences.locations.join(", "));
      setRemoteFriendly(result.preferences.remoteFriendly);
      setResultLimit(result.preferences.resultLimit.toString());
      setPreferencesMessage("Search preferences saved for your next search.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save your search preferences.");
    } finally {
      setSavingPreferences(false);
    }
  }

  async function startResearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reviewingCriteria) {
      setReviewingCriteria(true);
      jumpToStep("search");
      return;
    }
    setError("");
    setResumeError("");
    setReviewingCriteria(false);
    setCompletedRun(null);
    setResearching(true);
    setResearchStage(0);
    setProvidersUsed([]);
    jumpToStep("results");
    if (researchStageTimer.current) clearInterval(researchStageTimer.current);
    researchStageTimer.current = setInterval(() => {
      setResearchStage((stage) => (stage >= 4 ? stage : stage + 1));
    }, 5500);
    try {
      const result = await request<{ run: ResearchRun; providersUsed?: string[] }>("/research/run", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          modelId: selectedModel,
          filters: {
            maxTeamSize: maxTeamSize.trim() ? Number(maxTeamSize) : null,
            industries: splitList(industries),
            locations: splitList(locations),
            remoteFriendly,
            resultLimit: Number(resultLimit)
          }
        })
      });
      setProvidersUsed(result.providersUsed ?? []);
      setCompletedRun(result.run);
      setRuns((current) => [{
        id: result.run.id,
        prompt: result.run.prompt,
        filters: result.run.filters,
        modelId: result.run.modelId,
        status: result.run.status,
        error: result.run.error,
        createdAt: result.run.createdAt,
        companyCount: result.run.companies.length
      }, ...current.filter((run) => run.id !== result.run.id)].slice(0, 20));
    } catch (researchError) {
      const message = researchError instanceof Error ? researchError.message : "Company research could not be completed.";
      try {
        const history = await request<{ runs: ResearchRunSummary[] }>("/research/runs");
        setRuns(history.runs);
      } catch (historyError) {
        const historyMessage = historyError instanceof Error ? historyError.message : "Recent research history could not be refreshed.";
        setError(`${message} ${historyMessage}`);
        return;
      }
      setError(message);
    } finally {
      if (researchStageTimer.current) {
        clearInterval(researchStageTimer.current);
        researchStageTimer.current = null;
      }
      setResearching(false);
    }
  }

  async function openRun(run: ResearchRunSummary) {
    setPrompt(run.prompt);
    setSelectedModel(models?.models.some((model) => model.id === run.modelId)
      ? run.modelId
      : models?.models[0]?.id ?? run.modelId);
    setMaxTeamSize(run.filters.maxTeamSize?.toString() ?? "");
    setIndustries(run.filters.industries.join(", "));
    setLocations(run.filters.locations.join(", "));
    setRemoteFriendly(run.filters.remoteFriendly);
    setResultLimit(Math.max(10, run.filters.resultLimit).toString());
    setOpeningRunId(run.id);
    if (run.status === "COMPLETED") {
      try {
        const result = await request<{ run: ResearchRun }>(`/research/runs/${encodeURIComponent(run.id)}`);
        setCompletedRun(result.run);
      } catch (openError) {
        setError(openError instanceof Error ? openError.message : "Could not open this research chat.");
        setOpeningRunId("");
        return;
      }
    } else {
      setCompletedRun({ ...run, companies: [] });
    }
    setError("");
    setOpeningRunId("");
    jumpToStep("results");
  }

  return (
    <main className="workspace-ui app-aurora min-h-screen text-neutral-900">
      <SiteHeader signedIn />
      <div className="mx-auto w-full max-w-7xl px-6 py-8 max-sm:px-4 max-sm:py-5">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="eyebrow">Company discovery</p>
            <h1 className="page-title">Find your next <span className="gradient-text">opportunity</span></h1>
            <p className="page-subtitle">Add your experience, describe who you want to meet, then review sourced company matches.</p>
          </div>
          <button type="button" onClick={onOpenCompanies} className="btn-ghost !min-h-11 !text-sm">
            Saved companies{runs.length > 0 ? ` · ${runs.reduce((total, run) => total + run.companyCount, 0)} recent matches` : ""}
          </button>
        </div>

        <nav className="glass-card mt-7 grid grid-cols-3 overflow-hidden !rounded-2xl" aria-label="Research steps">
          {([
            ["resume", "01", "Add your resume", resume ? "Profile ready" : "Start here"],
            ["search", "02", "Set your search", prompt ? "Brief your search" : "Describe your goals"],
            ["results", "03", "Review matches", completedRun ? `${completedRun.companies.length} results` : "Sources included"]
          ] as const).map(([step, number, title, caption]) => {
            const isDone = step === "resume" ? Boolean(resume) : step === "search" ? Boolean(completedRun) : completedRun?.status === "COMPLETED";
            return (
              <button
                type="button"
                key={step}
                onClick={() => jumpToStep(step)}
                aria-current={activeStep === step ? "step" : undefined}
                className={`group flex min-w-0 items-center gap-3 border-r border-slate-100 px-4 py-4 text-left last:border-r-0 max-sm:gap-2 max-sm:px-2.5 ${
                  activeStep === step ? "bg-teal-50" : "hover:bg-slate-50/70"
                }`}
              >
                <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                  isDone ? "bg-[#eef2e4] text-[#4f5f3c]" : activeStep === step ? "bg-[#5f7247] text-white shadow-sm shadow-[#a4b885]/30" : "bg-neutral-100 text-neutral-500"
                }`}>{isDone ? <Glyph icon={Check} size={13} strokeWidth={3} /> : number}</span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-neutral-800 sm:text-sm">{title}</span>
                  <span className="mt-0.5 hidden truncate text-[11px] text-neutral-500 sm:block">{caption}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="grid min-w-0 gap-5">
            <section id="resume-step" ref={resumeStepRef} className="scroll-mt-24 card-dark border-dark animate-in p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold ${resume ? "bg-[#5f7247] text-white" : "bg-[#7f9a5f] text-white"}`}>{resume ? <Glyph icon={Check} size={18} strokeWidth={2.6} /> : "1"}</span>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#6d7f52]">Step 1</p>
                    <h2 className="mt-1 text-lg font-semibold tracking-tight text-neutral-900">Start with your resume</h2>
                    <p className="mt-1 max-w-xl text-sm leading-6 text-neutral-500">We use your skills and experience to explain why each company may fit.</p>
                  </div>
                </div>
                {resume && <span className="rounded-full bg-[#f6f8ef] px-2.5 py-1 text-[10px] font-medium text-emerald-800">Profile ready</span>}
              </div>
              {loadingPage ? (
                <div className="mt-5 flex items-center gap-3 rounded-lg bg-neutral-50 p-4" role="status">
                  <span className="size-4 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-700" />
                  <p className="text-xs text-neutral-600">Loading your saved resume and workspace...</p>
                </div>
              ) : (
                <div className="mt-5">
                  <button
                    type="button"
                    onClick={() => setResumeModalOpen(true)}
                    className="group flex w-full flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-[#ddd9cd] bg-white/80 p-4 text-left transition hover:border-[#a4b885] hover:bg-[#f6f8ef]/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={`grid size-11 shrink-0 place-items-center rounded-xl text-[11px] font-bold text-white shadow-sm ${resume ? "bg-[#5f7247]" : "bg-[#d9d5c9]"}`} aria-hidden="true">CV</span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-neutral-800">{resume ? resume.fileName : "No resume added yet"}</p>
                        <p className="mt-1 truncate text-xs leading-5 text-neutral-500">{resume ? `${resume.profile.headline || resume.profile.fullName || user.name}${resume.profile.skills.length ? ` · ${resume.profile.skills.slice(0, 4).join(", ")}` : ""}` : "Click to choose a PDF or DOCX resume, up to 8 MB."}</p>
                      </div>
                    </div>
                    <span className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-neutral-700 transition group-hover:border-[#a4b885] group-hover:text-[#4f5f3c]">
                      {uploading && <span className="size-4 animate-spin rounded-full border-2 border-[#d9e0cc] border-t-[#5f7247]" />}
                      {uploading ? "Analyzing…" : resume ? "Choose resume" : "Upload resume"}
                    </span>
                  </button>
                  {resume && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-neutral-500">Resume looks good? Continue to describe your ideal companies.</p>
                      <button
                        type="button"
                        onClick={() => { setFlowStep(0); setFlowOpen(true); }}
                        className="btn-primary !min-h-9 !rounded-lg !px-3.5 !text-xs"
                      >
                        Continue to search
                        <Glyph icon={ArrowRight} size={14} />
                      </button>
                    </div>
                  )}
                </div>
              )}
              {resume && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-[10px] font-medium uppercase tracking-wide text-neutral-400">Skills found</span>
                  {resume.profile.skills.slice(0, 8).map((skill) => <span className="rounded-md bg-[#f2f0e9] px-2 py-1 text-[10px] text-neutral-600" key={skill}>{skill}</span>)}
                  {resume.profile.skills.length > 8 && <span className="text-[10px] text-neutral-400">+{resume.profile.skills.length - 8} more</span>}
                </div>
              )}
              {resume && profileDraft && (
                <div className="mt-4 border-t border-neutral-100 pt-4">
                  {!editingProfile ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs leading-5 text-neutral-500">
                        {resume.profile.summary || "Review your extracted experience before using it for company matching."}
                      </p>
                      <button type="button" onClick={() => { setProfileMessage(""); setEditingProfile(true); }} className="shrink-0 rounded-lg border border-neutral-200 px-3 py-2 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50">Review or edit profile</button>
                    </div>
                  ) : (
                    <form className="grid gap-3" onSubmit={(event) => void saveResumeProfile(event)}>
                      <p className="text-xs font-semibold text-neutral-700">Review and correct extracted details</p>
                      <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                        <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Full name
                          <input className="h-9 rounded-lg border border-neutral-200 px-3 text-xs" value={profileDraft.fullName} onChange={(event) => updateProfileDraft("fullName", event.target.value)} maxLength={120} />
                        </label>
                        <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Headline
                          <input className="h-9 rounded-lg border border-neutral-200 px-3 text-xs" value={profileDraft.headline} onChange={(event) => updateProfileDraft("headline", event.target.value)} maxLength={200} />
                        </label>
                        <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Location
                          <input className="h-9 rounded-lg border border-neutral-200 px-3 text-xs" value={profileDraft.location} onChange={(event) => updateProfileDraft("location", event.target.value)} maxLength={160} />
                        </label>
                        <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Years of experience
                          <input className="h-9 rounded-lg border border-neutral-200 px-3 text-xs" type="number" min="0" max="80" value={profileDraft.yearsExperience ?? ""} onChange={(event) => updateProfileDraft("yearsExperience", event.target.value ? Number(event.target.value) : null)} />
                        </label>
                      </div>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Professional summary
                        <textarea className="min-h-20 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.summary} onChange={(event) => updateProfileDraft("summary", event.target.value)} maxLength={1200} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Skills <span className="font-normal text-neutral-400">comma-separated</span>
                        <textarea className="min-h-16 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.skills.join(", ")} onChange={(event) => updateProfileDraft("skills", splitList(event.target.value))} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Roles <span className="font-normal text-neutral-400">comma-separated</span>
                        <textarea className="min-h-16 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.roles.join(", ")} onChange={(event) => updateProfileDraft("roles", splitList(event.target.value))} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Industries <span className="font-normal text-neutral-400">comma-separated</span>
                        <textarea className="min-h-16 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.industries.join(", ")} onChange={(event) => updateProfileDraft("industries", splitList(event.target.value))} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Achievements <span className="font-normal text-neutral-400">one per line</span>
                        <textarea className="min-h-20 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.achievements.join("\n")} onChange={(event) => updateProfileDraft("achievements", splitLines(event.target.value))} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Projects <span className="font-normal text-neutral-400">one per line</span>
                        <textarea className="min-h-20 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.projects.join("\n")} onChange={(event) => updateProfileDraft("projects", splitLines(event.target.value))} />
                      </label>
                      <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                        {([
                          ["portfolio", "Portfolio"],
                          ["github", "GitHub"],
                          ["linkedin", "LinkedIn"],
                          ["website", "Website"]
                        ] as const).map(([key, label]) => {
                          const links = profileDraft.links ?? { portfolio: "", github: "", linkedin: "", website: "" };
                          return (
                            <label key={key} className="grid gap-1 text-[11px] font-medium text-neutral-600">{label} <span className="font-normal text-neutral-400">used in emails</span>
                              <input
                                className="h-9 rounded-lg border border-neutral-200 px-3 text-xs"
                                value={links[key]}
                                onChange={(event) => updateProfileDraft("links", { ...links, [key]: event.target.value })}
                                placeholder={`https://...`}
                                maxLength={300}
                              />
                            </label>
                          );
                        })}
                      </div>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={() => { setProfileDraft(resume.profile); setEditingProfile(false); }} className="min-h-9 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-neutral-600">Cancel</button>
                        <button type="submit" disabled={savingProfile} className="min-h-9 rounded-lg bg-neutral-800 px-3 text-xs font-medium text-white disabled:opacity-50">{savingProfile ? "Saving profile..." : "Save profile"}</button>
                      </div>
                    </form>
                  )}
                  {profileMessage && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#d9e0cc] border-l-4 border-l-emerald-500 bg-[#f6f8ef] px-3 py-2.5 text-sm text-[#2f3a22]" role="status">
                      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#5f7247] text-white" aria-hidden="true"><Glyph icon={Check} size={11} strokeWidth={3} /></span>
                      <span>{profileMessage}</span>
                    </div>
                  )}
                </div>
              )}
              {resumeError && <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-800" role="alert">{resumeError}</p>}
              <p className="mt-3 text-[10px] leading-5 text-neutral-400">Your resume is analyzed by your selected AI provider. Company searches use a compact profile; your full resume is not sent to web search.</p>
            </section>

            {models && (!models.aiConfigured || !models.searchConfigured) && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">
                {!models.aiConfigured && <>Configure <code>OPENAI_API_KEY</code> or <code>GEMINI_API_KEY</code>. </>}
                {!models.searchConfigured && <>Configure <code>TAVILY_API_KEY</code> for live web search. </>}
                Add them to <code>server/.env</code> and restart the API.
              </div>
            )}

            <section id="search-step" ref={searchStepRef} className="scroll-mt-24 card-dark border-dark animate-in delay-2 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold ${resume ? "bg-[#5f7247] text-white" : "bg-neutral-100 text-neutral-500"}`}>2</span>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#6d7f52]">Step 2</p>
                    <h2 className="mt-1 text-lg font-semibold tracking-tight text-neutral-900">Describe the companies you want to find</h2>
                    <p className="mt-1 max-w-xl text-sm leading-6 text-neutral-500">Start from the brief we wrote for you, or pick a focus below. Every word is editable.</p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef2e4] px-3 py-1 text-[11px] font-semibold text-[#4f5f3c] ring-1 ring-inset ring-[#d9e0cc]">
                  <span className="size-1.5 rounded-full bg-[#7f9a5f]" aria-hidden="true" />
                  Always fresh results
                </span>
              </div>
              <form onSubmit={(event) => void startResearch(event)} className="mt-6">
            <div className="rounded-2xl border border-neutral-200 bg-[#fffdf9] p-4 transition focus-within:border-[#8ea06f] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#a4b885]/15 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-neutral-500">Research brief</p>
                <span className="text-[11px] font-medium text-neutral-400">What kinds of companies are you looking for?</span>
              </div>
              <div className="mt-3 flex items-start justify-between gap-3">
                <label className="sr-only" htmlFor="research-prompt">Research prompt</label>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-neutral-500">Describe the company, role fit, stage, or market. The more specific, the better the match.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPromptEditorOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#ddd9cd] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-neutral-700 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-[#a4b885] hover:text-[#4f5f3c] hover:shadow-md"
                >
                  <Glyph icon={Expand} size={13} />
                  Full screen
                </button>
              </div>
              <div
                className="group relative mt-3 cursor-text rounded-2xl border border-[#e3dfd3] bg-white transition duration-300 ease-out hover:border-[#b9c9a1] hover:shadow-[0_18px_40px_-28px_rgba(26,24,19,.35)] focus-within:border-[#8ea06f] focus-within:shadow-[0_0_0_4px_rgba(164,184,133,.16),0_24px_48px_-30px_rgba(26,24,19,.28)]"
                onClick={(event) => {
                  const target = event.target as HTMLElement;
                  if (target.closest("textarea") || target.closest("button")) return;
                  (document.getElementById("research-prompt") as HTMLTextAreaElement | null)?.focus();
                }}
              >
                <textarea
                  id="research-prompt"
                  className="min-h-56 w-full resize-y rounded-2xl border-0 bg-transparent p-4 text-sm leading-7 text-neutral-800 outline-none placeholder:text-neutral-400 sm:p-5"
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  minLength={10}
                  maxLength={3000}
                  placeholder="Find small, remote-friendly climate technology companies where my product and engineering experience could be valuable..."
                  required
                />
                <div className="pointer-events-none absolute bottom-3 right-3 hidden rounded-md bg-[#f7f5ee] px-2 py-1 text-[10px] font-medium text-neutral-400 opacity-0 transition duration-200 group-hover:opacity-100 sm:block">
                  Click “Full screen” for a focused editor
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#ece8dc] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {briefPresets.map((preset) => {
                    const active = prompt === preset.text;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setPrompt(preset.text)}
                        className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset transition duration-200 ease-out hover:-translate-y-0.5 ${
                          active
                            ? "bg-[#5f7247] text-white shadow-sm ring-[#5f7247]"
                            : "bg-white text-neutral-600 ring-[#ddd9cd] hover:bg-[#f8f7f2] hover:text-[#4f5f3c] hover:shadow-sm hover:ring-[#a4b885]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <span className={`text-[10px] font-medium tabular-nums ${prompt.length > 2700 ? "text-[#b54a24]" : "text-neutral-400"}`}>{prompt.length.toLocaleString()}/3,000</span>
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#eef2e4] text-[#5f7247]" aria-hidden="true">
                    <Glyph icon={SlidersHorizontal} size={16} />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-neutral-900">Refine your search</p>
                    <p className="mt-0.5 text-[11px] leading-5 text-neutral-500">Optional — the brief guides relevance, these filters enforce hard limits.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMaxTeamSize("");
                    setIndustries("");
                    setLocations("");
                    setRemoteFriendly(false);
                    setResultLimit("10");
                  }}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-800"
                >
                  Reset filters
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-neutral-600">AI model</span>
                  <select className="h-11 w-full rounded-xl border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-800 outline-none transition focus:border-[#8ea06f] focus:ring-4 focus:ring-[#a4b885]/15 disabled:bg-neutral-50" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value)} disabled={modelOptions.length === 0}>
                    {modelOptions.length === 0 && <option value="">No configured models</option>}
                    {modelOptions.map((model) => <option key={model.id} value={model.id}>{model.label} · {model.provider}</option>)}
                  </select>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-neutral-600">Maximum team size</span>
                  <input className="h-11 w-full rounded-xl border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none transition placeholder:font-normal placeholder:text-neutral-400 focus:border-[#8ea06f] focus:ring-4 focus:ring-[#a4b885]/15" type="number" min="1" max="100000" value={maxTeamSize} onChange={(event) => setMaxTeamSize(event.target.value)} placeholder="No maximum" />
                </label>
                <label className="grid gap-1.5">
                  <span className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-neutral-600">
                    Industries <span className="text-[10px] font-normal text-neutral-400">comma-separated</span>
                  </span>
                  <input className="h-11 w-full rounded-xl border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none transition placeholder:font-normal placeholder:text-neutral-400 focus:border-[#8ea06f] focus:ring-4 focus:ring-[#a4b885]/15" value={industries} onChange={(event) => setIndustries(event.target.value)} placeholder="Climate tech, healthcare" />
                </label>
                <label className="grid gap-1.5">
                  <span className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-neutral-600">
                    Locations <span className="text-[10px] font-normal text-neutral-400">comma-separated</span>
                  </span>
                  <input className="h-11 w-full rounded-xl border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none transition placeholder:font-normal placeholder:text-neutral-400 focus:border-[#8ea06f] focus:ring-4 focus:ring-[#a4b885]/15" value={locations} onChange={(event) => setLocations(event.target.value)} placeholder="United States, Canada" />
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-neutral-600">Number of companies</span>
                  <select className="h-11 w-full rounded-xl border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-800 outline-none transition focus:border-[#8ea06f] focus:ring-4 focus:ring-[#a4b885]/15" value={resultLimit} onChange={(event) => setResultLimit(event.target.value)}>
                    {[10, 15, 20].map((limit) => <option key={limit} value={limit}>{limit} companies</option>)}
                  </select>
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-3 self-end rounded-xl border border-neutral-200 bg-[#fffdf9] px-3.5 py-2.5 transition hover:border-neutral-300 max-sm:col-span-1">
                  <span className="flex flex-col">
                    <span className="text-[11px] font-semibold text-neutral-700">Remote-friendly only</span>
                    <span className="text-[10px] text-neutral-400">Hide teams with no remote evidence</span>
                  </span>
                  <span className="relative inline-flex shrink-0">
                    <input className="peer sr-only" type="checkbox" checked={remoteFriendly} onChange={(event) => setRemoteFriendly(event.target.checked)} />
                    <span className="h-6 w-10 rounded-full bg-neutral-300 transition peer-checked:bg-[#5f7247] peer-focus-visible:ring-4 peer-focus-visible:ring-[#a4b885]/25" aria-hidden="true" />
                    <span className="pointer-events-none absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow-sm transition peer-checked:translate-x-4" aria-hidden="true" />
                  </span>
                </label>
              </div>
            </div>
            {reviewingCriteria && (
              <section className="mt-4 overflow-hidden rounded-2xl border border-[#dbe4c4] bg-[#f6f8ef]/70" aria-label="Review search criteria">
                <div className="flex items-center gap-2 border-b border-[#dbe4c4] bg-white/80 px-4 py-2.5">
                  <span className="grid size-5 place-items-center rounded-full bg-[#5f7247] text-white" aria-hidden="true"><Glyph icon={Check} size={11} strokeWidth={3} /></span>
                  <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#5f7247]">Review before search</p>
                </div>
                <div className="p-4">
                  <p className="whitespace-pre-wrap text-xs leading-5 text-neutral-700">{prompt}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {splitList(industries).map((value) => <span key={`industry-${value}`} className="rounded-full bg-white px-2.5 py-1 text-[10px] font-medium text-[#4f5f3c] ring-1 ring-inset ring-[#d9e0cc]">{value}</span>)}
                    {splitList(locations).map((value) => <span key={`location-${value}`} className="rounded-full bg-white px-2.5 py-1 text-[10px] font-medium text-[#4f5f3c] ring-1 ring-inset ring-[#d9e0cc]">{value}</span>)}
                    {maxTeamSize && <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-medium text-[#4f5f3c] ring-1 ring-inset ring-[#d9e0cc]">Up to {maxTeamSize} people</span>}
                    {remoteFriendly && <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-medium text-[#4f5f3c] ring-1 ring-inset ring-[#d9e0cc]">Verified remote-friendly</span>}
                    {!splitList(industries).length && !splitList(locations).length && !maxTeamSize && !remoteFriendly && <span className="text-[10px] text-neutral-500">No structured filters — matching the written brief</span>}
                  </div>
                  <p className="mt-3 text-[10px] leading-5 text-neutral-500">Structured filters are enforced; your prompt guides the relevance ranking. Confirm when the brief looks right.</p>
                </div>
              </section>
            )}
            <div className="mt-5 flex flex-col gap-4 border-t border-neutral-100 pt-5 lg:flex-row lg:items-center lg:justify-between">
              <p className="max-w-md text-[11px] leading-5 text-neutral-500">Every search skips companies you have already seen, so you always get fresh matches. Sources are cited; fit scores are estimates.</p>
              <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
                <button type="button" onClick={() => void saveResearchPreferences()} disabled={loadingPage || researching || savingPreferences} className="btn-ghost !min-h-11 !px-4 !text-sm disabled:opacity-50">
                  {savingPreferences && <span className="size-4 animate-spin rounded-full border-2 border-[#d9e0cc] border-t-[#5f7247]" />}
                  {savingPreferences ? "Saving defaults..." : "Save as my defaults"}
                </button>
                <button className="btn-primary disabled:cursor-not-allowed" disabled={loadingPage || researching || !resume || !prompt.trim() || !models?.aiConfigured || !models.searchConfigured}>
                {researching && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                {researching ? "Researching companies..." : reviewingCriteria ? "Confirm and find companies" : "Review search"}
                </button>
              </div>
            </div>
            {preferencesMessage && (
              <div className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-[#d9e0cc] border-l-4 border-l-emerald-500 bg-[#f6f8ef] px-4 py-3 text-sm text-[#2f3a22] shadow-sm" role="status">
                <span className="flex items-start gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#5f7247] text-white" aria-hidden="true"><Glyph icon={Check} size={11} strokeWidth={3} /></span>{preferencesMessage}</span>
                <button type="button" onClick={() => setPreferencesMessage("")} className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100" aria-label="Dismiss saved preferences message">Dismiss</button>
              </div>
            )}
              </form>
            </section>

            <section id="results-step" ref={resultsStepRef} className="scroll-mt-24 card-dark border-dark animate-in delay-3 p-5 sm:p-6" aria-live={researching ? "polite" : undefined} aria-busy={researching}>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold ${completedRun?.status === "COMPLETED" ? "bg-[#5f7247] text-white" : "bg-[#ece9e2] text-[#5c574f]"}`}>3</span>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#6d7f52]">Step 3</p>
                    <h2 className="mt-1 text-lg font-semibold tracking-tight text-neutral-900">Your company matches</h2>
                    <p className="mt-1 max-w-xl text-sm leading-6 text-neutral-500">Results and source links appear here, and matches are saved automatically.</p>
                  </div>
                </div>
                {completedRun?.status === "COMPLETED" && completedRun.companies.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setResultsOpen(true)} className="btn-ghost btn-sm">
                      Quick summary
                    </button>
                    <button type="button" onClick={onOpenCompanies} className="btn-primary btn-sm">Open saved companies</button>
                  </div>
                )}
              </div>

              {researching ? (
                <div className="mt-5" role="status" aria-live="polite">
                  <div className="rounded-2xl border border-[#cdd8bd] bg-[#f4f6ee] p-5">
                    <div className="flex items-start gap-3">
                      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#5f7247] text-white shadow-sm">
                        <span className="size-5 animate-spin rounded-full border-[2.5px] border-white/30 border-t-white" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-semibold text-neutral-900">Researching live companies</p>
                        <p className="mt-0.5 text-sm text-neutral-600">Deep search with real-time TinyFish ↔ Steel.dev failover. Usually 20–40 seconds.</p>
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {["TinyFish", "Steel.dev", "Tavily"].map((provider) => (
                            <span key={provider} className="inline-flex items-center gap-1.5 rounded-full border border-[#d9e0cc] bg-white/80 px-2.5 py-1 text-[10px] font-semibold text-[#4f5f3c]">
                              <span className="size-1.5 rounded-full bg-[#7f9a5f]" />
                              {provider}
                            </span>
                          ))}
                          <span className="text-[10px] font-medium text-neutral-500">automatic fallback</span>
                        </div>
                      </div>
                    </div>
                    <ol className="mt-5 grid gap-2">
                      {[
                        "Generating the research prompt from your resume & filters",
                        "Searching live sources across official sites, YC, Wellfound, LinkedIn & job boards",
                        "Switching to the backup provider automatically if one struggles",
                        "Extracting company, funding, founder & hiring details",
                        "Calculating your resume-grounded match score"
                      ].map((label, index) => {
                        const state = index < researchStage ? "done" : index === researchStage ? "active" : "pending";
                        return (
                          <li key={label} className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 transition ${
                            state === "active" ? "border-[#c3d1ab] bg-white shadow-sm" : state === "done" ? "border-[#dbe3d0] bg-white/60" : "border-transparent bg-transparent"
                          }`}>
                            <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
                              state === "done" ? "bg-[#5f7247] text-white" : state === "active" ? "border-2 border-[#7f9a5f] bg-white text-[#5f7247]" : "border border-neutral-300 bg-white text-neutral-400"
                            }`}>
                              {state === "done" ? <Glyph icon={Check} size={12} /> : state === "active" ? <span className="size-2 animate-pulse rounded-full bg-[#7f9a5f]" /> : index + 1}
                            </span>
                            <span className={`text-[13px] leading-5 ${state === "pending" ? "text-neutral-400" : state === "active" ? "font-semibold text-neutral-900" : "text-neutral-600"}`}>{label}</span>
                          </li>
                        );
                      })}
                    </ol>
                    <div className="workspace-progress mt-4 h-1.5 rounded-full" aria-hidden="true" />
                  </div>
                  <ul className="mt-4 grid gap-3" aria-label="Company result placeholders">
                    {[0, 1, 2].map((item) => (
                      <li key={item} className="animate-pulse rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                        <div className="flex items-center gap-3">
                          <div className="size-11 rounded-xl bg-slate-200" />
                          <div className="min-w-0 flex-1">
                            <div className="h-4 w-1/3 rounded bg-slate-200" />
                            <div className="mt-2 h-3 w-2/3 rounded bg-slate-200" />
                          </div>
                          <div className="h-7 w-16 rounded-lg bg-slate-200" />
                        </div>
                        <div className="mt-3 h-3 w-5/6 rounded bg-slate-200" />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : error ? (
                <div className="mt-5 flex items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
                  <p>{error}</p>
                  <button className="shrink-0 text-xs font-medium underline underline-offset-2" onClick={() => setError("")} aria-label="Dismiss error">Dismiss</button>
                </div>
              ) : completedRun?.status === "FAILED" ? (
                <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-950 shadow-sm" role="alert">
                  <p className="text-base font-semibold">This search could not be completed</p>
                  <p className="mt-1 text-sm leading-6">{completedRun.error || "Retry this saved brief when your providers are available."}</p>
                </div>
              ) : completedRun?.status === "PENDING" ? (
                <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950 shadow-sm" role="status">
                  <p className="text-base font-semibold">This search is still in progress</p>
                  <p className="mt-1 text-sm leading-6">It may have stopped before results were saved. Start the search again to retry.</p>
                </div>
              ) : completedRun ? (
                completedRun.companies.length === 0 ? (
                  <div className="mt-5 rounded-lg border border-dashed border-neutral-300 bg-[#fffdf9] px-5 py-8 text-center">
                    <span className="mx-auto grid size-10 place-items-center rounded-full bg-neutral-100 text-neutral-600" aria-hidden="true">⌕</span>
                    <p className="mt-3 text-sm font-semibold text-neutral-800">No matches found this time</p>
                    <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-neutral-500">Try widening your location or industry criteria, or clear the team-size limit. Your search brief and filters are saved in Recent searches.</p>
                  </div>
                ) : (
                  <div className="mt-5">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <p className="text-xs font-medium text-neutral-600">{completedRun.companies.length} evidence-backed {completedRun.companies.length === 1 ? "match" : "matches"} found</p>
                      {providersUsed.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d9e0cc] bg-[#f4f6ee] px-2.5 py-1 text-[10px] font-semibold text-[#4f5f3c]">
                          <span className="size-1.5 rounded-full bg-[#7f9a5f]" />
                          Live search: {providersUsed.join(" → ")}
                        </span>
                      )}
                      <p className="text-[10px] text-neutral-400">Review sources before reaching out</p>
                    </div>
                    {completedRun.companies.length < Math.max(10, completedRun.filters.resultLimit) && (
                      <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900" role="status">
                        We found {completedRun.companies.length} verified matches, below your target of {Math.max(10, completedRun.filters.resultLimit)}. We won’t invent companies to fill the list. Broaden the industry or location filters and search again.
                      </p>
                    )}
                    <ul className="grid gap-3">
                      {completedRun.companies.map((company, index) => {
                        const intel = (company.enrichment ?? null) as CompanyEnrichment | null;
                        const host = (() => {
                          try { return new URL(company.website).hostname.replace(/^www\./, ""); } catch { return company.website; }
                        })();
                        const links = [
                          { label: "Website", url: company.website, tone: "ink" as const },
                          { label: "LinkedIn", url: intel?.linkedinUrl ?? null, tone: "linkedin" as const },
                          { label: "Wellfound", url: intel?.wellfoundUrl ?? null, tone: "sage" as const },
                          { label: intel?.ycBatch ? `YC ${intel.ycBatch}` : "YC", url: intel?.ycUrl ?? null, tone: "orange" as const },
                          { label: "X", url: intel?.twitterUrl ?? null, tone: "ink" as const },
                          { label: "Crunchbase", url: intel?.crunchbaseUrl ?? null, tone: "ink" as const },
                          { label: "Careers", url: intel?.careersUrl ?? null, tone: "ink" as const },
                          ...(intel?.jobBoardUrls ?? []).slice(0, 2).map((url) => ({ label: "Open role", url, tone: "sage" as const }))
                        ].filter((link) => Boolean(link.url));
                        const badgeTone = index % 2 === 0
                          ? "border-l-[#a4b885] bg-[#fbfcf7]"
                          : "border-l-[#f4976c] bg-[#fdfaf7]";
                        return (
                          <li key={company.id} data-reveal style={{ transitionDelay: `${(index % 5) * 55}ms` }} className={`card-dark border-dark overflow-hidden border-l-4 p-5 ${badgeTone}`}>
                            <div className="flex flex-wrap items-start gap-3">
                              <CompanyLogo name={company.name} website={company.website} logoUrl={intel?.logoUrl ?? null} size="md" />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-semibold text-neutral-900">{company.name}</h3>
                                  {intel?.ycBatch && <span className="inline-flex items-center gap-1 rounded-full bg-[#f26625] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white"><YCombinatorIcon className="size-3 rounded-[2px]" /> YC {intel.ycBatch}</span>}
                                  {company.remoteFriendly === true && <span className="rounded-full bg-[#eaf0e0] px-2 py-0.5 text-[9px] font-semibold text-[#4f5f3c]">Remote</span>}
                                  {intel?.fundingStage && <span className="rounded-full border border-[#e9d9a6] bg-[#fdf6e3] px-2 py-0.5 text-[9px] font-semibold text-[#7a6423]">{intel.fundingStage}{intel.fundingTotal ? ` · ${intel.fundingTotal}` : ""}</span>}
                                  {intel?.foundedYear && <span className="rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-[9px] font-semibold text-neutral-600">Founded {intel.foundedYear}</span>}
                                </div>
                                <p className="mt-1 truncate text-xs text-neutral-500">{[company.industry, company.location, company.teamSize ? `~${company.teamSize} people` : "", host].filter(Boolean).join(" · ") || "Company details are still being verified"}</p>
                              </div>
                              <span className="shrink-0 rounded-lg border border-[#dbe3d0] bg-white px-3 py-1.5 text-xs font-bold text-neutral-800 shadow-sm">{company.score}<span className="font-medium text-neutral-500"> / 100 fit</span></span>
                            </div>

                            <p className="mt-3 text-xs leading-5 text-neutral-700">{company.description}</p>
                            <p className="mt-2 text-xs leading-5 text-neutral-600"><span className="font-semibold text-neutral-800">Why it fits: </span>{company.fitReason}</p>

                            {intel?.matchReasons && intel.matchReasons.length > 0 && (
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {intel.matchReasons.slice(0, 4).map((reason) => (
                                  <span key={reason} className="rounded-md bg-[#f2f4ec] px-2 py-1 text-[10px] font-medium text-[#55613f]">{reason}</span>
                                ))}
                              </div>
                            )}

                            {(intel?.technologies?.length ?? 0) > 0 && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span className="text-[9px] font-semibold uppercase tracking-wide text-neutral-400">Stack</span>
                                {intel?.technologies?.slice(0, 6).map((technology) => (
                                  <span key={technology} className="rounded-md border border-neutral-200 bg-white px-1.5 py-0.5 text-[9px] font-medium text-neutral-600">{technology}</span>
                                ))}
                              </div>
                            )}

                            <p className="mt-2.5 text-xs leading-5 text-neutral-600"><span className="font-semibold text-neutral-800">Hiring signal: </span>{intel?.hiringSignals || hiringSignal(company.evidence)}</p>

                            {intel?.founders && intel.founders.length > 0 && (
                              <div className="mt-3 rounded-xl border border-neutral-200 bg-white/70 p-3">
                                <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">FOUNDERS &amp; LEADERSHIP</p>
                                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                                  {intel.founders.slice(0, 4).map((founder) => (
                                    <li key={`${founder.name}-${founder.role}`} className="flex items-center gap-2">
                                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#eef0e8] text-[10px] font-bold text-[#5f7247]">{founder.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>
                                      <span className="min-w-0">
                                        <span className="block truncate text-[11px] font-semibold text-neutral-800">{founder.name}</span>
                                        <span className="block truncate text-[10px] text-neutral-500">{founder.role || "Founder"}</span>
                                      </span>
                                      {founder.linkedinUrl && (
                                        <a className="ml-auto shrink-0 rounded p-0.5 transition hover:opacity-80" href={founder.linkedinUrl} target="_blank" rel="noreferrer" aria-label={`Open ${founder.name} on LinkedIn`} title={`${founder.name} on LinkedIn`}>
                                          <LinkedInIcon />
                                        </a>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-neutral-200/70 pt-3">
                              {links.map((link) => (
                                <a
                                  key={`${link.label}-${link.url}`}
                                  className={`rounded-md px-2 py-1 text-[10px] font-semibold transition hover:brightness-95 ${
                                    link.tone === "linkedin" ? "bg-[#e8f0fa] text-[#0A66C2]" :
                                    link.tone === "orange" ? "bg-[#fdeee6] text-[#b4522f]" :
                                    link.tone === "sage" ? "bg-[#eef1e6] text-[#4f5f3c]" :
                                    "bg-[#f2f0e9] text-neutral-700"
                                  }`}
                                  href={link.url!}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {link.label}
                                </a>
                              ))}
                              {company.evidence.slice(0, 2).map((source) => (
                                <a key={source.url} className="max-w-[180px] truncate rounded-md bg-[#f2f0e9] px-2 py-1 text-[10px] font-medium text-neutral-500 hover:bg-neutral-200" href={source.url} target="_blank" rel="noreferrer">{source.title || "Source"}</a>
                              ))}
                              {company.leadId && (
                                <button
                                  type="button"
                                  onClick={() => onOpenCompany(company.leadId!)}
                                  className="btn-primary btn-xs ml-auto"
                                >
                                  Find people &amp; email
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )
              ) : (
                <div className="mt-5 rounded-lg border border-dashed border-neutral-300 bg-[#fffdf9] px-5 py-8 text-center">
                  <span className="mx-auto grid size-10 place-items-center rounded-full bg-neutral-100 text-neutral-600" aria-hidden="true">⌕</span>
                  <p className="mt-3 text-sm font-semibold text-neutral-800">Your matches will show up here</p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-neutral-500">{loadingPage ? "We’re checking your workspace and previous searches." : resume ? "Review your brief above and select Find matching companies. We’ll show the results and their sources here." : "First upload your resume above. Then describe the companies you want to find and start your search."}</p>
                  {!loadingPage && !resume && <button type="button" onClick={() => jumpToStep("resume")} className="mt-4 inline-flex min-h-9 items-center rounded-lg bg-neutral-800 px-3 text-xs font-medium text-white hover:bg-neutral-700">Add your resume</button>}
                </div>
              )}
            </section>
          </div>

          <aside className="grid min-w-0 gap-5 lg:sticky lg:top-24">
            {resume && (
              <section className="card-glow animate-in overflow-hidden">
                <div className="h-1 w-full bg-[#a4b885]" />
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#5f7247] text-[11px] font-bold text-white shadow-sm shadow-[#a4b885]/30">
                        {(resume.profile.fullName || user.name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="font-mono text-[9px] font-semibold tracking-[.16em] text-slate-400">YOUR PROFILE</p>
                        <h2 className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                          {resume.profile.headline || resume.profile.fullName || user.name}
                        </h2>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResumeModalOpen(true)}
                      className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-[#a4b885] hover:bg-[#f6f8ef] hover:text-[#4f5f3c]"
                    >
                      Change
                    </button>
                  </div>

                  <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Glyph icon={MapPin} size={12} />
                      {resume.profile.location || "Location not specified"}
                    </span>
                    <span className="text-slate-300">•</span>
                    <span>
                      {resume.profile.yearsExperience !== null && resume.profile.yearsExperience > 0
                        ? `${resume.profile.yearsExperience} yrs experience`
                        : "Experience not specified"}
                    </span>
                  </p>

                  {resume.profile.summary && (
                    <p className="mt-3 line-clamp-4 text-[12px] leading-5 text-slate-600">{resume.profile.summary}</p>
                  )}

                  {resume.profile.skills.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {resume.profile.skills.slice(0, 5).map((skill) => (
                        <span key={skill} className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">{skill}</span>
                      ))}
                      {resume.profile.skills.length > 5 && (
                        <span className="px-1 py-0.5 text-[10px] font-medium text-slate-500">+{resume.profile.skills.length - 5}</span>
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}

            <section className="card-glow animate-in delay-2 overflow-hidden">
              <div className="h-1 w-full bg-[#c8d6b0]" />
              <div className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">Recent searches</h2>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{runs.length} saved</span>
                </div>
                {loadingPage ? (
                  <div className="mt-4 space-y-2" role="status">
                    {[0, 1, 2].map((item) => <div key={item} className="animate-pulse rounded-xl border border-slate-100 bg-slate-50 p-3"><div className="h-3 w-4/5 rounded bg-slate-200" /><div className="mt-2 h-2.5 w-2/5 rounded bg-slate-200" /></div>)}
                    <p className="text-[11px] font-medium text-slate-500">Loading your previous searches…</p>
                  </div>
                ) : runs.length === 0 ? (
                  <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center">
                    <p className="text-[11px] leading-5 text-slate-600">Your searches will be saved here so you can reopen them later.</p>
                  </div>
                ) : (
                  <ul className="mt-3 grid max-h-[28rem] min-w-0 grid-cols-1 gap-2 overflow-y-auto pr-0.5">
                    {runs.map((run) => {
                      const isActive = completedRun?.id === run.id;
                      const isOpening = openingRunId === run.id;
                      const matchCount = typeof run.companyCount === "number" ? run.companyCount : 0;
                      const statusMeta = isOpening
                        ? { label: "Opening…", tone: "bg-slate-100 text-slate-600 ring-slate-200" }
                        : run.status === "FAILED"
                          ? { label: "Failed", tone: "bg-rose-50 text-rose-700 ring-rose-200" }
                          : run.status === "PENDING"
                            ? { label: "In progress", tone: "bg-amber-50 text-amber-700 ring-amber-200" }
                            : { label: `${matchCount} ${matchCount === 1 ? "match" : "matches"}`, tone: "bg-[#f6f8ef] text-[#5f7247] ring-[#d9e0cc]" };
                      return (
                        <li key={run.id} className="min-w-0">
                          <button
                            type="button"
                            onClick={() => void openRun(run)}
                            aria-current={isActive ? "page" : undefined}
                            disabled={isOpening}
                            className={`w-full min-w-0 rounded-xl border px-3 py-2.5 text-left transition disabled:opacity-60 ${
                              isActive
                                ? "border-[#b9c9a1] bg-[#f6f8ef] shadow-sm"
                                : "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-[#c8d6b0] hover:bg-[#f6f8ef]/70 hover:shadow-sm"
                            }`}
                          >
                            <span className="line-clamp-2 text-[12px] font-medium leading-5 text-slate-800">{run.prompt || "Untitled search"}</span>
                            <span className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusMeta.tone}`}>
                                <span className={`size-1.5 rounded-full ${run.status === "FAILED" ? "bg-rose-500" : run.status === "PENDING" ? "bg-amber-500" : isOpening ? "bg-slate-400" : "bg-[#7f9a5f]"}`} />
                                {statusMeta.label}
                              </span>
                              <span className="text-[10px] font-medium tabular-nums text-slate-500">{formatDate(run.createdAt)}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </aside>
        </div>
      </div>

      <ResumePickerModal
        open={resumeModalOpen}
        onClose={() => setResumeModalOpen(false)}
        resume={resume}
        uploading={uploading}
        aiConfigured={Boolean(models?.aiConfigured)}
        onUpload={(file) => handleUploadFile(file)}
        onUse={() => {
          setResumeModalOpen(false);
          setActiveStep("search");
          jumpToStep("search");
        }}
      />

      <PromptEditor
        open={promptEditorOpen}
        onClose={() => setPromptEditorOpen(false)}
        onSave={(value) => {
          setPrompt(value);
          setPromptEditorOpen(false);
        }}
        title="Write your research brief"
        subtitle="Describe the companies you want. We’ll use this with your resume and filters to find real, evidence-backed matches."
        value={prompt}
        maxLength={3000}
        saveLabel="Use this brief"
        placeholder="Find small, remote-friendly climate technology companies where my product and engineering experience could be valuable..."
        presets={briefPresets}
      />

      <FlowShowcase
        open={flowOpen}
        onClose={() => setFlowOpen(false)}
        active={flowStep}
        eyebrow="NEXT STEP"
        title="Resume saved — now brief your search"
        subtitle="Tell us the industry, location and team size you want. AI will research the web and rank the strongest matches."
        onContinue={() => {
          setFlowOpen(false);
          jumpToStep("search");
        }}
        continueLabel="Set my search"
      />

      <FullscreenModal
        open={resultsOpen}
        onClose={() => setResultsOpen(false)}
        eyebrow="RESEARCH COMPLETE"
        title={`${completedRun?.companies.length ?? 0} companies worth a closer look`}
        subtitle="Ranked by fit, with sources included. Open a company to meet the decision-makers behind it."
        footer={
          <>
            <p className="text-xs text-slate-500">Top matches shown — open the full list for every result.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setResultsOpen(false)} className="btn-ghost !min-h-10 !text-[13px]">
                Review inline
              </button>
              <button
                type="button"
                onClick={() => { setResultsOpen(false); onOpenCompanies(); }}
                className="btn-primary !min-h-10 !text-[13px]"
              >
                Open all matches
                <Glyph icon={ArrowRight} size={14} />
              </button>
            </div>
          </>
        }
      >
        {(completedRun?.companies.length ?? 0) === 0 ? (
          <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">No companies came back this time. Try widening the filters or rewording your brief.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {completedRun?.companies.slice(0, 6).map((company, index) => (
              <div key={company.id} className={`card-glow animate-in delay-${(index % 5) + 1} flex flex-col p-4`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="grid size-9 place-items-center rounded-xl bg-slate-900 text-xs font-bold text-white">
                    {(company.name[0] ?? "?").toUpperCase()}
                  </span>
                  <span className="rounded-full bg-[#5f7247] px-2.5 py-1 text-[11px] font-bold text-white">
                    {company.score}<span className="font-medium text-white/70"> /100</span>
                  </span>
                </div>
                <h3 className="mt-3 truncate text-sm font-semibold text-slate-900">{company.name}</h3>
                <p className="mt-0.5 truncate text-[11px] text-slate-500">
                  {[company.industry, company.location, company.teamSize ? `~${company.teamSize} people` : ""].filter(Boolean).join(" · ") || "Details still being verified"}
                </p>
                <p className="mt-2 line-clamp-3 flex-1 text-xs leading-5 text-slate-600">{company.fitReason || company.description || "A strong potential fit for your background."}</p>
                <button
                  type="button"
                  onClick={() => { setResultsOpen(false); onOpenCompany(company.leadId ?? ""); }}
                  className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5f7247] transition hover:text-[#3f4d2f]"
                >
                  Meet the decision-makers
                  <Glyph icon={ArrowRight} size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </FullscreenModal>
    </main>
  );
}
