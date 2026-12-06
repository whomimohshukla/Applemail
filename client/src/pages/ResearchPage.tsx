import { useEffect, useMemo, useRef, useState } from "react";
import { request, uploadFile } from "../lib/api.js";
import type { ResearchFilters, ResearchModel, ResearchRun, ResearchRunSummary, ResumeProfile, ResumeRecord } from "../types/research.js";
import { SiteHeader } from "../components/SiteHeader.js";
import type { User } from "../types/user.js";

type ModelReadiness = {
  models: ResearchModel[];
  aiConfigured: boolean;
  searchConfigured: boolean;
};

const defaultModel = "google/gemini-2.5-flash";
type ResearchStep = "resume" | "search" | "results";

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
  const [completedRun, setCompletedRun] = useState<ResearchRun | null>(null);
  const [openingRunId, setOpeningRunId] = useState("");
  const [error, setError] = useState("");
  const [activeStep, setActiveStep] = useState<ResearchStep>("resume");
  const [resumeError, setResumeError] = useState("");
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferencesMessage, setPreferencesMessage] = useState("");
  const [reviewingCriteria, setReviewingCriteria] = useState(false);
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

  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setResumeError("");
    if (!/\.(pdf|docx)$/i.test(file.name)) {
      setResumeError("Choose a PDF or DOCX resume.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setResumeError("Resume files must be 8 MB or smaller.");
      return;
    }
    if (!models?.aiConfigured) {
      setResumeError("Resume analysis is not configured. Add an OpenAI or Gemini API key to server/.env first.");
      return;
    }
    setUploading(true);
    try {
      const result = await uploadFile<{ resume: ResumeRecord }>("/research/resume", file, selectedModel);
      setResume(result.resume);
      setProfileDraft(result.resume.profile);
      setPrompt(result.resume.suggestedPrompt);
      setResumeError("");
      jumpToStep("search");
    } catch (uploadError) {
      setResumeError(uploadError instanceof Error ? uploadError.message : "Could not analyze this resume.");
    } finally {
      setUploading(false);
    }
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
    jumpToStep("results");
    try {
      const result = await request<{ run: ResearchRun }>("/research/run", {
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
    <main className="workspace-ui min-h-screen bg-[#f7f8fb] text-neutral-900">
      <SiteHeader signedIn />
      <div className="mx-auto w-full max-w-7xl px-6 py-8 max-sm:px-4 max-sm:py-5">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="font-mono text-[10px] font-medium tracking-[.15em] text-neutral-500">COMPANY DISCOVERY</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-.055em] sm:text-4xl">Find your next opportunity</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-500">Add your experience, describe who you want to meet, then review sourced company matches.</p>
          </div>
          <button type="button" onClick={onOpenCompanies} className="inline-flex min-h-11 items-center rounded-xl border border-neutral-200 bg-white px-4 text-sm font-semibold text-neutral-700 shadow-sm transition hover:border-neutral-300 hover:bg-neutral-50 hover:shadow-md">
            Saved companies{runs.length > 0 ? ` · ${runs.reduce((total, run) => total + run.companyCount, 0)} recent matches` : ""}
          </button>
        </div>

        <nav className="mt-7 grid grid-cols-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="Research steps">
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
                  activeStep === step ? "bg-indigo-50/70" : "hover:bg-slate-50"
                }`}
              >
                <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                  isDone ? "bg-emerald-100 text-emerald-800" : activeStep === step ? "bg-neutral-800 text-white" : "bg-neutral-100 text-neutral-500"
                }`}>{isDone ? "✓" : number}</span>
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
            <section id="resume-step" ref={resumeStepRef} className="scroll-mt-24 rounded-2xl border border-sky-100 border-l-4 border-l-sky-400 bg-white p-5 shadow-[0_8px_30px_-24px_rgba(15,23,42,.35)] sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-sm font-bold ${resume ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800"}`}>{resume ? "✓" : "1"}</span>
                  <div>
                    <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">STEP 1</p>
                    <h2 className="mt-1 text-base font-semibold">Start with your resume</h2>
                    <p className="mt-1 text-xs leading-5 text-neutral-500">We use your skills and experience to explain why each company may fit.</p>
                  </div>
                </div>
                {resume && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-medium text-emerald-800">Profile ready</span>}
              </div>
              {loadingPage ? (
                <div className="mt-5 flex items-center gap-3 rounded-lg bg-neutral-50 p-4" role="status">
                  <span className="size-4 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-700" />
                  <p className="text-xs text-neutral-600">Loading your saved resume and workspace...</p>
                </div>
              ) : (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-dashed border-neutral-300 bg-[#fdfdfc] p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-neutral-100 text-neutral-600" aria-hidden="true">CV</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-neutral-800">{resume ? resume.fileName : "No resume added yet"}</p>
                      <p className="mt-1 text-xs leading-5 text-neutral-500">{resume ? `${resume.profile.headline || resume.profile.fullName || user.name}${resume.profile.skills.length ? ` · ${resume.profile.skills.slice(0, 4).join(", ")}` : ""}` : "Upload a PDF or DOCX resume, up to 8 MB."}</p>
                    </div>
                  </div>
                  <label className={`inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border px-4 text-xs font-medium transition ${
                    uploading || !models?.aiConfigured ? "cursor-not-allowed border-neutral-200 bg-neutral-100 text-neutral-400" : "border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50"
                  }`}>
                    {uploading && <span className="size-4 animate-spin rounded-full border-2 border-sky-200 border-t-sky-700" />}
                    {uploading ? "Reading resume..." : resume ? "Replace resume" : "Choose resume"}
                    <input className="sr-only" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void handleUpload(event)} disabled={uploading || !models?.aiConfigured} />
                  </label>
                </div>
              )}
              {resume && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-[10px] font-medium uppercase tracking-wide text-neutral-400">Skills found</span>
                  {resume.profile.skills.slice(0, 8).map((skill) => <span className="rounded-md bg-[#f3f2ef] px-2 py-1 text-[10px] text-neutral-600" key={skill}>{skill}</span>)}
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
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={() => { setProfileDraft(resume.profile); setEditingProfile(false); }} className="min-h-9 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-neutral-600">Cancel</button>
                        <button type="submit" disabled={savingProfile} className="min-h-9 rounded-lg bg-neutral-800 px-3 text-xs font-medium text-white disabled:opacity-50">{savingProfile ? "Saving profile..." : "Save profile"}</button>
                      </div>
                    </form>
                  )}
                  {profileMessage && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 border-l-4 border-l-emerald-500 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-950" role="status">
                      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white" aria-hidden="true">✓</span>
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

            <section id="search-step" ref={searchStepRef} className="scroll-mt-24 rounded-2xl border border-violet-100 border-l-4 border-l-violet-400 bg-white p-5 shadow-[0_8px_30px_-24px_rgba(15,23,42,.35)] sm:p-6">
              <div className="mb-5 flex items-start gap-3">
                <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-sm font-bold ${resume ? "bg-violet-100 text-violet-800" : "bg-neutral-100 text-neutral-500"}`}>2</span>
                <div>
                  <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">STEP 2</p>
                  <h2 className="mt-1 text-base font-semibold">Describe the companies you want to find</h2>
                  <p className="mt-1 text-xs leading-5 text-neutral-500">The suggested brief is personalized from your resume. Edit it anytime.</p>
                </div>
              </div>
              <form onSubmit={(event) => void startResearch(event)}>
            <div className="mb-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">RESEARCH BRIEF</p>
                <span className="text-[11px] text-neutral-400">What kinds of companies are you looking for?</span>
              </div>
              <label className="sr-only" htmlFor="research-prompt">Research prompt</label>
              <textarea id="research-prompt" className="mt-3 min-h-32 w-full resize-y rounded-lg border border-neutral-200 bg-[#fdfdfc] p-4 text-sm leading-6 outline-none transition focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10" value={prompt} onChange={(event) => setPrompt(event.target.value)} minLength={10} maxLength={3000} placeholder="Find small, remote-friendly climate technology companies where my product and engineering experience could be valuable..." required />
              <p className="mt-1 text-right text-[10px] text-neutral-400">{prompt.length}/3000</p>
            </div>

            <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
              <label className="grid gap-1.5 text-xs font-medium text-neutral-600">
                AI model
                <select className="h-10 rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-800 outline-none focus:border-neutral-500 disabled:bg-neutral-50" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value)} disabled={modelOptions.length === 0}>
                  {modelOptions.length === 0 && <option value="">No configured models</option>}
                  {modelOptions.map((model) => <option key={model.id} value={model.id}>{model.label} · {model.provider}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-neutral-600">
                Maximum team size <span className="font-normal text-neutral-400">optional; unknown sizes are included unless set</span>
                <input className="h-10 rounded-lg border border-neutral-200 px-3 text-sm text-neutral-800 outline-none focus:border-neutral-500" type="number" min="1" max="100000" value={maxTeamSize} onChange={(event) => setMaxTeamSize(event.target.value)} placeholder="No maximum" />
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-neutral-600">
                Industries <span className="font-normal text-neutral-400">comma-separated, optional</span>
                <input className="h-10 rounded-lg border border-neutral-200 px-3 text-sm text-neutral-800 outline-none focus:border-neutral-500" value={industries} onChange={(event) => setIndustries(event.target.value)} placeholder="Climate tech, healthcare" />
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-neutral-600">
                Locations <span className="font-normal text-neutral-400">comma-separated, optional</span>
                <input className="h-10 rounded-lg border border-neutral-200 px-3 text-sm text-neutral-800 outline-none focus:border-neutral-500" value={locations} onChange={(event) => setLocations(event.target.value)} placeholder="United States, Canada" />
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-neutral-600">
                Number of companies
                <select className="h-10 rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-800 outline-none focus:border-neutral-500" value={resultLimit} onChange={(event) => setResultLimit(event.target.value)}>
                  {[10, 15, 20].map((limit) => <option key={limit} value={limit}>{limit} companies</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 self-end pb-3 text-xs font-medium text-neutral-700">
                <input className="size-4 accent-neutral-800" type="checkbox" checked={remoteFriendly} onChange={(event) => setRemoteFriendly(event.target.checked)} />
                Only show verified remote-friendly teams
              </label>
            </div>
            {reviewingCriteria && (
              <section className="mt-5 rounded-lg border border-neutral-200 bg-[#f7f6f3] p-4" aria-label="Review search criteria">
                <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">REVIEW BEFORE SEARCH</p>
                <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-neutral-700">{prompt}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {splitList(industries).map((value) => <span key={`industry-${value}`} className="rounded-md bg-white px-2 py-1 text-[10px] text-neutral-600">{value}</span>)}
                  {splitList(locations).map((value) => <span key={`location-${value}`} className="rounded-md bg-white px-2 py-1 text-[10px] text-neutral-600">{value}</span>)}
                  {maxTeamSize && <span className="rounded-md bg-white px-2 py-1 text-[10px] text-neutral-600">Up to {maxTeamSize} people</span>}
                  {remoteFriendly && <span className="rounded-md bg-white px-2 py-1 text-[10px] text-neutral-600">Verified remote-friendly</span>}
                  {!splitList(industries).length && !splitList(locations).length && !maxTeamSize && !remoteFriendly && <span className="text-[10px] text-neutral-500">No structured filters — matching the written brief</span>}
                </div>
                <p className="mt-3 text-[10px] leading-5 text-neutral-500">Check that your prompt and filters look right. The structured filters are enforced; your prompt guides the relevance ranking.</p>
              </section>
            )}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-5">
              <p className="max-w-lg text-[11px] leading-5 text-neutral-500">Searches use public sources and include citations. Company details and fit scores are estimates; review the sources before acting.</p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void saveResearchPreferences()} disabled={loadingPage || researching || savingPreferences} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 text-sm font-semibold text-neutral-700 shadow-sm transition hover:border-neutral-300 hover:bg-neutral-50 hover:shadow disabled:opacity-50">
                  {savingPreferences && <span className="size-4 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700" />}
                  {savingPreferences ? "Saving defaults..." : "Save as my defaults"}
                </button>
                <button className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-neutral-900 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-45" disabled={loadingPage || researching || !resume || !prompt.trim() || !models?.aiConfigured || !models.searchConfigured}>
                {researching && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                {researching ? "Researching companies..." : reviewingCriteria ? "Confirm and find companies" : "Review search"}
                </button>
              </div>
            </div>
            {preferencesMessage && (
              <div className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 border-l-4 border-l-emerald-500 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 shadow-sm" role="status">
                <span className="flex items-start gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-xs font-bold text-white" aria-hidden="true">✓</span>{preferencesMessage}</span>
                <button type="button" onClick={() => setPreferencesMessage("")} className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100" aria-label="Dismiss saved preferences message">Dismiss</button>
              </div>
            )}
              </form>
            </section>

            <section id="results-step" ref={resultsStepRef} className="scroll-mt-24 rounded-2xl border border-teal-100 border-l-4 border-l-teal-400 bg-white p-5 shadow-[0_8px_30px_-24px_rgba(15,23,42,.35)] sm:p-6" aria-live={researching ? "polite" : undefined} aria-busy={researching}>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold ${completedRun?.status === "COMPLETED" ? "bg-emerald-100 text-emerald-800" : "bg-neutral-100 text-neutral-500"}`}>3</span>
                  <div>
                    <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">STEP 3</p>
                    <h2 className="mt-1 text-base font-semibold">Your company matches</h2>
                    <p className="mt-1 text-xs leading-5 text-neutral-500">Results and source links appear here, and matches are saved automatically.</p>
                  </div>
                </div>
                {completedRun?.status === "COMPLETED" && completedRun.companies.length > 0 && (
                  <button type="button" onClick={onOpenCompanies} className="inline-flex min-h-10 items-center rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 hover:shadow-md">Open saved companies</button>
                )}
              </div>

              {researching ? (
                <div className="mt-5" role="status">
                  <div className="mb-4 flex items-center gap-3 rounded-xl border border-teal-100 bg-teal-50/70 p-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-teal-100 text-teal-800">
                      <span className="size-5 animate-spin rounded-full border-[2.5px] border-teal-200 border-t-teal-800" />
                    </span>
                    <div>
                      <p className="text-base font-semibold text-neutral-900">Finding and checking company matches</p>
                      <p className="mt-0.5 text-sm text-neutral-600">Searching public sources and verifying evidence. This may take a little while.</p>
                    </div>
                  </div>
                  <div className="workspace-progress mb-4 h-1.5 rounded-full" aria-hidden="true" />
                  <ul className="grid gap-3" aria-label="Company result placeholders">
                    {[0, 1, 2].map((item) => (
                      <li key={item} className="animate-pulse rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                        <div className="h-4 w-1/3 rounded bg-slate-200" />
                        <div className="mt-3 h-3 w-5/6 rounded bg-slate-200" />
                        <div className="mt-2 h-3 w-2/3 rounded bg-slate-200" />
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
                  <div className="mt-5 rounded-lg border border-dashed border-neutral-300 bg-[#fdfdfc] px-5 py-8 text-center">
                    <span className="mx-auto grid size-10 place-items-center rounded-full bg-neutral-100 text-neutral-600" aria-hidden="true">⌕</span>
                    <p className="mt-3 text-sm font-semibold text-neutral-800">No matches found this time</p>
                    <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-neutral-500">Try widening your location or industry criteria, or clear the team-size limit. Your search brief and filters are saved in Recent searches.</p>
                  </div>
                ) : (
                  <div className="mt-5">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <p className="text-xs font-medium text-neutral-600">{completedRun.companies.length} evidence-backed {completedRun.companies.length === 1 ? "match" : "matches"} found</p>
                      <p className="text-[10px] text-neutral-400">Review sources before reaching out</p>
                    </div>
                    {completedRun.companies.length < Math.max(10, completedRun.filters.resultLimit) && (
                      <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900" role="status">
                        We found {completedRun.companies.length} verified matches, below your target of {Math.max(10, completedRun.filters.resultLimit)}. We won’t invent companies to fill the list. Broaden the industry or location filters and search again.
                      </p>
                    )}
                    <ul className="grid gap-3">
                      {completedRun.companies.map((company, index) => {
                        const accents = [
                          "border-sky-200 bg-sky-50/40",
                          "border-violet-200 bg-violet-50/40",
                          "border-amber-200 bg-amber-50/40",
                          "border-emerald-200 bg-emerald-50/40"
                        ];
                        return (
                        <li key={company.id} className={`rounded-2xl border p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${accents[index % accents.length]}`}>
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="text-sm font-semibold text-neutral-900">{company.name}</h3>
                              <p className="mt-1 text-xs text-neutral-500">{[company.industry, company.location, company.teamSize ? `~${company.teamSize} people` : ""].filter(Boolean).join(" · ") || "Company details are still being verified"}</p>
                            </div>
                            <span className="shrink-0 rounded-lg border border-white/80 bg-white/80 px-3 py-1.5 text-xs font-bold text-neutral-800 shadow-sm">{company.score}<span className="font-medium text-neutral-500"> / 100 fit</span></span>
                          </div>
                          <p className="mt-3 text-xs leading-5 text-neutral-600">{company.description}</p>
                          <p className="mt-2 text-xs leading-5 text-neutral-600"><span className="font-semibold text-neutral-700">Why it may fit: </span>{company.fitReason}</p>
                          <p className="mt-2 text-xs leading-5 text-neutral-600"><span className="font-semibold text-neutral-700">Hiring signal: </span>{hiringSignal(company.evidence)}</p>
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3">
                            {company.website && <a className="text-[11px] font-medium text-neutral-700 underline decoration-neutral-300 underline-offset-4" href={company.website} target="_blank" rel="noreferrer">Company website</a>}
                            {company.evidence.map((source) => (
                              <a key={source.url} className="max-w-full truncate rounded-md bg-[#f3f2ef] px-2 py-1 text-[10px] font-medium text-neutral-600 hover:bg-neutral-200" href={source.url} target="_blank" rel="noreferrer">{source.title || "Source"}</a>
                            ))}
                            {company.leadId && (
                              <button
                                type="button"
                                onClick={() => onOpenCompany(company.leadId!)}
                                className="ml-auto inline-flex min-h-8 items-center rounded-lg bg-neutral-900 px-3 text-[11px] font-semibold text-white hover:bg-neutral-700"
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
                <div className="mt-5 rounded-lg border border-dashed border-neutral-300 bg-[#fdfdfc] px-5 py-8 text-center">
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
              <section className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 to-white p-5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Your profile</h2>
                  <button type="button" onClick={() => jumpToStep("resume")} className="text-[10px] font-medium text-neutral-500 underline underline-offset-2 hover:text-neutral-800">Change resume</button>
                </div>
                <p className="mt-2 text-xs font-medium text-neutral-700">{resume.profile.headline || resume.profile.fullName || user.name}</p>
                <p className="mt-1 text-[11px] leading-5 text-neutral-500">{resume.profile.yearsExperience !== null ? `${resume.profile.yearsExperience} years experience` : "Experience duration not specified"}{resume.profile.location ? ` · ${resume.profile.location}` : ""}</p>
                {resume.profile.summary && <p className="mt-3 line-clamp-4 text-xs leading-5 text-neutral-500">{resume.profile.summary}</p>}
              </section>
            )}

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Recent searches</h2>
                <span className="text-[10px] text-neutral-400">{runs.length} saved</span>
              </div>
              {loadingPage ? (
                <div className="mt-4 space-y-2" role="status">
                  {[0, 1, 2].map((item) => <div key={item} className="animate-pulse rounded-lg bg-neutral-50 p-3"><div className="h-3 w-4/5 rounded bg-neutral-100" /><div className="mt-2 h-2.5 w-2/5 rounded bg-neutral-100" /></div>)}
                  <p className="text-[10px] text-neutral-400">Loading your previous searches...</p>
                </div>
              ) : runs.length === 0 ? (
                <p className="mt-3 rounded-lg bg-[#f7f6f3] p-3 text-xs leading-5 text-neutral-500">Your searches will be saved here so you can reopen them later.</p>
              ) : (
                <ul className="mt-3 grid max-h-[28rem] min-w-0 grid-cols-1 gap-1.5 overflow-y-auto">
                  {runs.map((run) => (
                    <li key={run.id}>
                      <button
                        type="button"
                        onClick={() => void openRun(run)}
                        aria-current={completedRun?.id === run.id ? "page" : undefined}
                        disabled={openingRunId === run.id}
                        className={`w-full min-w-0 rounded-lg px-3 py-2.5 text-left text-xs transition hover:bg-neutral-50 disabled:opacity-60 ${
                          completedRun?.id === run.id ? "bg-neutral-100" : ""
                        }`}
                      >
                        <span className="block truncate font-medium text-neutral-700">{run.prompt}</span>
                        <span className="mt-1 flex items-center justify-between gap-2 text-neutral-500">
                          <span className="truncate">
                            {openingRunId === run.id ? "Opening..." : run.status === "FAILED" ? "Failed" : run.status === "PENDING" ? "In progress" : `${run.companyCount} matches`}
                          </span>
                          <span className="shrink-0">{formatDate(run.createdAt)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
