import { useEffect, useMemo, useRef, useState } from "react";
import { request, uploadFile } from "../lib/api.js";
import { toast, RUNS_CHANGED_EVENT } from "../lib/feedback.js";
import type { ResearchFilters, ResearchModel, ResearchRun, ResearchRunSummary, ResumeProfile, ResumeRecord } from "../types/research.js";
import { Glyph } from "../components/Glyph.js";
import { ArrowLeft, ArrowRight, Building2, Check, Database, Expand, Eye, FileText, Fish, Globe, MapPin, RefreshCw, RotateCcw, Search, Server, SlidersHorizontal, Sparkles, Target } from "lucide-react";
import { ResumePickerModal } from "../components/ResumePickerModal.js";
import { PromptEditor } from "../components/PromptEditor.js";
import { FullscreenModal } from "../components/FullscreenModal.js";
import { CompanyLogo } from "../components/CompanyLogo.js";
import { YCombinatorIcon, LinkedInIcon } from "../components/Icons.js";
import type { CompanyEnrichment } from "../types/research.js";
import type { BillingSummary } from "../lib/billing-api.js";
import type { User } from "../types/user.js";

type ModelReadiness = {
  models: ResearchModel[];
  aiConfigured: boolean;
  searchConfigured: boolean;
};

const defaultModel = "google/gemini-2.5-flash";
type ResearchStep = "resume" | "search" | "results";
const researchStepOrder: ResearchStep[] = ["resume", "search", "results"];

/**
 * On-device draft so leaving Research (Companies, Contacts, browser Back…)
 * and returning restores the exact previous state: brief, filters, model,
 * profile edits, the step you were on, and the results you were viewing —
 * the same forward/back behaviour as the outreach composer.
 */
type ResearchDraft = {
  prompt?: string;
  maxTeamSize?: string;
  industries?: string;
  locations?: string;
  remoteFriendly?: boolean;
  resultLimit?: string;
  selectedModel?: string;
  step?: ResearchStep;
  reviewingCriteria?: boolean;
  completedRunId?: string | null;
  profileDraft?: ResumeProfile | null;
  editingProfile?: boolean;
};

function readResearchDraft(key: string): ResearchDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResearchDraft;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

const briefPresets = [
  {
    label: "Remote SaaS",
    text: "Find 10-15 remote-friendly B2B SaaS product companies (Seed to Series B) where a full-stack TypeScript/React/Node engineer can own features end to end and work directly with product and design. Skip agencies, consultancies and outsourcing shops."
  },
  {
    label: "Climate tech",
    text: "Find early-stage climate and energy software product companies building for renewable energy, the grid or decarbonisation, where full-stack TypeScript, React and Node.js experience is directly useful. Skip consultancies and non-software companies."
  },
  {
    label: "AI products",
    text: "Find product companies building practical AI applications where I can contribute across backend systems, frontend product work and third-party model integrations. Prefer small teams shipping a real product; skip AI consultancies and agencies."
  },
  {
    label: "Fintech",
    text: "Find growing fintech product companies where my TypeScript, React, Node.js, PostgreSQL and AWS experience fits their platform work. Prefer real product teams over agencies, staffing firms and consultancies."
  }
];

const researchStepLabels = [
  "Generating the research prompt from your resume & filters",
  "Searching live sources across official sites, YC, Wellfound, LinkedIn & job boards",
  "Switching to the backup provider automatically if one struggles",
  "Extracting company, funding, founder & hiring details",
  "Calculating your resume-grounded match score"
];

/** Lines typed out live under the spinner, one per research stage. */
const researchStreamMessages = [
  "Building your research prompt from your resume and filters…",
  "Searching live sources — official sites, YC, Wellfound, LinkedIn…",
  "Backup provider standing by in case the first search struggles…",
  "Pulling funding, founders, team size and hiring signals…",
  "Scoring every match against your resume…"
];

/** Providers appear only when their stage actually kicks in. */
const researchProviders = [
  { name: "TinyFish", stage: 1, icon: Fish },
  { name: "Steel.dev", stage: 2, icon: Server },
  { name: "Tavily", stage: 3, icon: Globe }
] as const;

const researchStepIcons = [FileText, Search, RefreshCw, Database, Target];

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
  billing,
  onRefreshBilling,
  onUpgrade,
  onOpenCompanies,
  onOpenCompany
}: {
  user: User;
  billing: BillingSummary | null;
  onRefreshBilling: () => void;
  onUpgrade: () => void;
  onOpenCompanies: () => void;
  onOpenCompany: (leadId: string) => void;
}) {
  const draftKey = `applyemail:research-draft:v1:${user.id}`;
  // "New search" deep link: clear the saved draft before it is read so the
  // workspace opens on a genuinely fresh brief instead of the previous chat.
  const startingFresh = new URLSearchParams(window.location.search).get("new") === "1";
  if (startingFresh) window.localStorage.removeItem(draftKey);
  const savedDraftRef = useRef<ResearchDraft | null | undefined>(undefined);
  if (savedDraftRef.current === undefined) savedDraftRef.current = startingFresh ? null : readResearchDraft(draftKey);
  const savedDraft = savedDraftRef.current;
  const hydratedRef = useRef(false);
  const openedRunFromUrl = useRef(false);
  const [resume, setResume] = useState<ResumeRecord | null>(null);
  const [profileDraft, setProfileDraft] = useState<ResumeProfile | null>(null);
  const [editingProfile, setEditingProfile] = useState(savedDraft?.editingProfile ?? false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [models, setModels] = useState<ModelReadiness | null>(null);
  const [runs, setRuns] = useState<ResearchRunSummary[]>([]);
  const [selectedModel, setSelectedModel] = useState(savedDraft?.selectedModel || defaultModel);
  const [prompt, setPrompt] = useState(savedDraft?.prompt ?? "");
  const [maxTeamSize, setMaxTeamSize] = useState(savedDraft?.maxTeamSize ?? "");
  const [industries, setIndustries] = useState(savedDraft?.industries ?? "");
  const [locations, setLocations] = useState(savedDraft?.locations ?? "");
  const [remoteFriendly, setRemoteFriendly] = useState(savedDraft?.remoteFriendly ?? false);
  const [resultLimit, setResultLimit] = useState(savedDraft?.resultLimit ?? "10");
  const [loadingPage, setLoadingPage] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [researching, setResearching] = useState(false);
  const [researchStage, setResearchStage] = useState(0);
  const [streamedText, setStreamedText] = useState("");
  const [providersUsed, setProvidersUsed] = useState<string[]>([]);
  const researchStageTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [completedRun, setCompletedRun] = useState<ResearchRun | null>(null);
  const [openingRunId, setOpeningRunId] = useState("");
  const [error, setError] = useState("");
  const [activeStep, setActiveStep] = useState<ResearchStep>(
    savedDraft?.step && researchStepOrder.includes(savedDraft.step) ? savedDraft.step : "resume"
  );
  const [resumeError, setResumeError] = useState("");
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferencesMessage, setPreferencesMessage] = useState("");
  const [reviewingCriteria, setReviewingCriteria] = useState(Boolean(savedDraft?.reviewingCriteria && savedDraft?.prompt?.trim()));
  const [limitReached, setLimitReached] = useState(false);
  const [resumeModalOpen, setResumeModalOpen] = useState(false);
  const [promptEditorOpen, setPromptEditorOpen] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);
  const resumeStepRef = useRef<HTMLElement>(null);
  const searchStepRef = useRef<HTMLElement>(null);
  const resultsStepRef = useRef<HTMLElement>(null);

  const modelOptions = useMemo(() => models?.models ?? [], [models]);

  const hasResults = Boolean(completedRun);

  function canGoToStep(step: ResearchStep) {
    if (step === "resume") return true;
    if (step === "search") return loadingPage || Boolean(resume);
    return loadingPage || researching || hasResults;
  }

  function jumpToStep(step: ResearchStep) {
    // Same guarded forward/back rules as the outreach composer: never land
    // on a step whose input doesn't exist yet — explain and go to the
    // step that unblocks it instead.
    if (step === "search" && !resume && !loadingPage) {
      toast.info("Add your resume first", { description: "Your resume powers the company matching. Upload it in Step 1, then set your search." });
      setActiveStep("resume");
      resumeStepRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (step === "results" && !completedRun && !researching && !loadingPage) {
      toast.info("No results yet", { description: "Review your brief in Step 2 and run a search — matches will appear here." });
      const fallback: ResearchStep = resume ? "search" : "resume";
      setActiveStep(fallback);
      (fallback === "search" ? searchStepRef.current : resumeStepRef.current)?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setActiveStep(step);
    const target = {
      resume: resumeStepRef.current,
      search: searchStepRef.current,
      results: resultsStepRef.current
    }[step];
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Streaming typewriter: each research stage types its status line live,
  // character by character, then holds with a blinking cursor.
  useEffect(() => {
    if (!researching) {
      setStreamedText("");
      return;
    }
    const full = researchStreamMessages[Math.min(researchStage, researchStreamMessages.length - 1)];
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStreamedText(full);
      return;
    }
    setStreamedText("");
    let index = 0;
    const timer = window.setInterval(() => {
      index += 2;
      setStreamedText(full.slice(0, index));
      if (index >= full.length) window.clearInterval(timer);
    }, 16);
    return () => window.clearInterval(timer);
  }, [researching, researchStage]);

  // Save the working draft whenever anything changes (after the initial
  // server load, so defaults never overwrite a restored draft).
  useEffect(() => {
    if (!hydratedRef.current) return;
    const draft: ResearchDraft = {
      prompt,
      maxTeamSize,
      industries,
      locations,
      remoteFriendly,
      resultLimit,
      selectedModel,
      step: activeStep,
      reviewingCriteria,
      completedRunId: completedRun?.id ?? null,
      profileDraft,
      editingProfile
    };
    try {
      window.localStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      // Storage unavailable (private mode / quota) — the page still works.
    }
  }, [
    draftKey, prompt, maxTeamSize, industries, locations, remoteFriendly, resultLimit,
    selectedModel, activeStep, reviewingCriteria, completedRun?.id, profileDraft, editingProfile
  ]);

  // Scroll-spy: the active step follows whichever section is in view, so
  // scrolling back up / down behaves like previous-forward navigation.
  useEffect(() => {
    const sections: [ResearchStep, HTMLElement | null][] = [
      ["resume", resumeStepRef.current],
      ["search", searchStepRef.current],
      ["results", resultsStepRef.current]
    ];
    if (sections.some(([, element]) => !element)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const match = sections.find(([, element]) => element === entry.target);
          if (match) setActiveStep(match[0]);
        });
      },
      { rootMargin: "-35% 0px -55% 0px", threshold: 0 }
    );
    sections.forEach(([, element]) => observer.observe(element!));
    return () => observer.disconnect();
  }, []);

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
        // A restored on-device draft wins over server defaults so returning
        // to this page never loses unsaved edits.
        setProfileDraft(savedDraft?.profileDraft ?? resumeResult.value.resume?.profile ?? null);
        if (!savedDraft?.prompt && !startingFresh) setPrompt(resumeResult.value.resume?.suggestedPrompt ?? "");
        if (savedDraft?.step === "search" && resumeResult.value.resume) setActiveStep("search");
      } else {
        failures.push(resumeResult.reason instanceof Error ? resumeResult.reason.message : "Could not load your resume.");
      }
      if (runResult.status === "fulfilled") {
        setRuns(runResult.value.runs);
        const restoreRunId = savedDraft?.completedRunId;
        const restoreSummary = restoreRunId
          ? runResult.value.runs.find((run) => run.id === restoreRunId)
          : undefined;
        if (restoreSummary && restoreSummary.status === "COMPLETED") {
          void request<{ run: ResearchRun }>(`/research/runs/${encodeURIComponent(restoreSummary.id)}`)
            .then((restored) => {
              if (!active) return;
              setCompletedRun(restored.run);
              if (savedDraft?.step === "results") setActiveStep("results");
            })
            .catch(() => {
              // Recent searches still list it — one click reopens it.
            });
        }
      } else {
        failures.push(runResult.reason instanceof Error ? runResult.reason.message : "Could not load recent research chats.");
      }
      if (readiness.status === "fulfilled") {
        setModels(readiness.value);
        setSelectedModel(
          readiness.value.models.some((model) => model.id === savedDraft?.selectedModel)
            ? (savedDraft!.selectedModel as string)
            : readiness.value.models.find((model) => model.id === defaultModel)?.id ?? readiness.value.models[0]?.id ?? defaultModel
        );
      } else {
        failures.push(readiness.reason instanceof Error ? readiness.reason.message : "Could not load AI model configuration.");
      }
      const hasSavedFilters = savedDraft && (
        savedDraft.maxTeamSize !== undefined || savedDraft.industries !== undefined ||
        savedDraft.locations !== undefined || savedDraft.remoteFriendly !== undefined ||
        savedDraft.resultLimit !== undefined
      );
      if (preferencesResult.status === "fulfilled" && !hasSavedFilters) {
        setMaxTeamSize(preferencesResult.value.preferences.maxTeamSize?.toString() ?? "");
        setIndustries(preferencesResult.value.preferences.industries.join(", "));
        setLocations(preferencesResult.value.preferences.locations.join(", "));
        setRemoteFriendly(preferencesResult.value.preferences.remoteFriendly);
        setResultLimit(Math.max(10, preferencesResult.value.preferences.resultLimit).toString());
      } else if (preferencesResult.status === "rejected") {
        failures.push(preferencesResult.reason instanceof Error ? preferencesResult.reason.message : "Could not load your saved research preferences.");
      }
      if (failures.length > 0) {
        setError(failures.join(" "));
        toast.error(failures[0], { description: "Some saved workspace data couldn't be loaded. Reload the page to try again." });
      }
    }).finally(() => {
      if (active) {
        hydratedRef.current = true;
        setLoadingPage(false);
        if (startingFresh) {
          window.history.replaceState({}, "", "/workspace");
          setPrompt("");
          setCompletedRun(null);
          setActiveStep("resume");
        }
      }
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
      toast.success("Resume analyzed — your profile is ready.");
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
      toast.success("Resume profile saved.");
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
      toast.success("Search preferences saved.");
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

    const monthlyLimit = billing?.limits.monthlySearches ?? null;
    const dailyLimit = billing?.limits.dailySearches ?? null;
    const overMonthly = Boolean(
      billing && !billing.isAdmin && monthlyLimit !== null &&
      billing.usage.monthlySearches >= monthlyLimit
    );
    const overDaily = Boolean(
      billing && !billing.isAdmin && dailyLimit !== null &&
      billing.usage.dailySearches >= dailyLimit
    );
    if (overMonthly || overDaily) {
      const resetDate = billing
        ? new Date(billing.usage.resetsAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
        : "the start of your next period";
      const message = overDaily
        ? `You've reached the daily limit of ${dailyLimit} searches. Try again tomorrow.`
        : `You've used all ${monthlyLimit} ${billing?.planName ?? ""} searches for this period. They reset on ${resetDate}.`;
      setLimitReached(true);
      setError(message);
      toast.error(message, { description: "See plans to keep searching now, or wait for your allowance to reset." });
      jumpToStep("search");
      return;
    }

    setLimitReached(false);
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
      window.dispatchEvent(new Event(RUNS_CHANGED_EVENT));
    } catch (researchError) {
      const message = researchError instanceof Error ? researchError.message : "Company research could not be completed.";
      const code = (researchError as Error & { code?: string }).code;
      const limitHit = code === "RESEARCH_LIMIT";
      if (limitHit) setLimitReached(true);
      toast.error(message, {
        description: limitHit
          ? "Open Plans to keep searching now, or wait for your allowance to reset."
          : "Your brief and filters are saved — adjust them and try again."
      });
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
      onRefreshBilling();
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

  // Deep link from the sidebar's Recent chats list.
  useEffect(() => {
    if (loadingPage || openedRunFromUrl.current) return;
    const runId = new URLSearchParams(window.location.search).get("run");
    if (!runId) {
      openedRunFromUrl.current = true;
      return;
    }
    const run = runs.find((item) => item.id === runId);
    if (!run) return;
    openedRunFromUrl.current = true;
    void openRun(run);
  }, [loadingPage, runs]);

  const monthlyLimit = billing?.limits.monthlySearches ?? null;
  const monthlyUsed = billing?.usage.monthlySearches ?? 0;
  const monthlyPercent = monthlyLimit ? Math.min(100, Math.round((monthlyUsed / monthlyLimit) * 100)) : 0;
  const dailyLimit = billing?.limits.dailySearches ?? null;
  const dailyUsed = billing?.usage.dailySearches ?? 0;
  const outOfSearches = Boolean(
    billing && !billing.isAdmin && monthlyLimit !== null && monthlyUsed >= monthlyLimit
  );
  const outOfDailySearches = Boolean(
    billing && !billing.isAdmin && dailyLimit !== null && dailyUsed >= dailyLimit
  );
  const usageLimited = outOfSearches || outOfDailySearches || limitReached;
  const showUpgradeBanner = Boolean(billing && !billing.isAdmin && (!billing.premium || usageLimited));
  const resetLabel = billing
    ? new Date(billing.usage.resetsAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : "";

  return (
    <main className="workspace-ui app-aurora min-h-screen pb-24 text-neutral-900 sm:pb-0">
      <div className="mx-auto w-full max-w-7xl px-6 py-8 max-sm:px-4 max-sm:py-5">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="eyebrow">Company discovery</p>
            <h1 className="page-title">Find your next <span className="gradient-text">opportunity</span></h1>
            <p className="page-subtitle">Add your experience, describe who you want to meet, then review sourced company matches.</p>
          </div>
          <button type="button" onClick={onOpenCompanies} className="btn-ghost !min-h-11 w-full justify-center !text-sm sm:w-auto">
            <Glyph icon={Building2} size={15} />
            Saved companies{runs.length > 0 ? ` · ${runs.reduce((total, run) => total + run.companyCount, 0)} results from ${runs.length} ${runs.length === 1 ? "search" : "searches"}` : ""}
          </button>
        </div>

        {showUpgradeBanner && billing && (
          <div className={`upgrade-banner mt-5 ${usageLimited ? "is-limit" : ""}`}>
            <span className="upgrade-banner-icon" aria-hidden="true">
              <Glyph icon={Sparkles} size={17} />
            </span>
            <div className="upgrade-banner-copy">
              <p className="upgrade-banner-title">
                {outOfDailySearches && !outOfSearches
                  ? `You've reached the ${dailyLimit}-search daily limit`
                  : usageLimited
                    ? `You've used all ${monthlyLimit} ${billing.planName} searches this period`
                    : billing.premium
                      ? `${billing.planName} plan · ${billing.usage.remainingSearches ?? 0} searches left`
                      : `Free plan · ${billing.usage.remainingSearches ?? 0} of ${monthlyLimit} searches left this month`}
              </p>
              <p className="upgrade-banner-body">
                {outOfDailySearches && !outOfSearches
                  ? `Your daily allowance resets tomorrow. Monthly searches ${billing.premium ? "are still available on your plan" : "repeat each month on Free"}.`
                  : usageLimited
                    ? `Your allowance resets on ${resetLabel}. Upgrade now for a larger allowance and keep searching.`
                    : billing.premium
                      ? "Verified emails, sending, and campaigns are unlocked on your plan."
                      : "Upgrade to Starter or Pro to unlock verified emails, phone numbers, sending, campaigns, and follow-ups."}
              </p>
            </div>
            {monthlyLimit !== null && (
              <div
                className="upgrade-banner-track"
                role="progressbar"
                aria-label="Monthly search usage"
                aria-valuemin={0}
                aria-valuemax={monthlyLimit}
                aria-valuenow={monthlyUsed}
              >
                <span style={{ width: `${monthlyPercent}%` }} />
              </div>
            )}
            <div className="upgrade-banner-actions">
              <button
                type="button"
                onClick={onUpgrade}
                className={billing.premium ? "btn-ghost btn-sm" : "btn-primary btn-sm"}
              >
                {billing.premium ? "Manage plan" : "Upgrade plan"}
                <Glyph icon={ArrowRight} size={14} />
              </button>
            </div>
          </div>
        )}

        <nav className="sticky top-[68px] z-30 md:top-4 mt-7 rounded-3xl border border-neutral-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur sm:px-6" aria-label="Research steps">
          <ol className="grid grid-cols-3 items-start">
            {([
              {
                step: "resume" as ResearchStep,
                number: "1",
                label: "Add your resume",
                caption: loadingPage ? "Loading…" : resume ? "Profile ready" : "Start here",
                done: Boolean(resume)
              },
              {
                step: "search" as ResearchStep,
                number: "2",
                label: "Set your search",
                caption: completedRun ? "Brief used" : prompt.trim().length >= 10 ? "Brief ready" : "Describe your goals",
                done: Boolean(completedRun)
              },
              {
                step: "results" as ResearchStep,
                number: "3",
                label: "Review matches",
                caption: researching ? "Searching…" : completedRun ? `${completedRun.companies.length} results` : "Sources included",
                done: completedRun?.status === "COMPLETED"
              }
            ]).map((item, index) => {
              const isCurrent = activeStep === item.step;
              const reachable = canGoToStep(item.step);
              const prevDone = index === 1 ? Boolean(resume) : index === 2 ? Boolean(completedRun) : false;
              return (
                <li key={item.step} className="relative flex flex-col items-center text-center">
                  {index > 0 && (
                    <span aria-hidden="true" className={`absolute right-1/2 top-[15px] h-0.5 w-full -translate-y-1/2 ${prevDone || isCurrent ? "bg-[#a4b885]" : "bg-neutral-200"}`} />
                  )}
                  <button
                    type="button"
                    onClick={() => jumpToStep(item.step)}
                    disabled={!reachable || (researching && item.step !== "results")}
                    aria-current={isCurrent ? "step" : undefined}
                    aria-label={`Step ${item.number}: ${item.label}`}
                    className={`relative z-10 grid size-[31px] place-items-center rounded-full text-xs font-bold transition disabled:cursor-not-allowed ${
                      item.done && !isCurrent
                        ? "bg-[#5f7247] text-white shadow-sm"
                        : isCurrent
                          ? "bg-neutral-900 text-white shadow-md ring-4 ring-[#f4976c]/30"
                          : reachable
                            ? "border border-neutral-300 bg-white text-neutral-600 hover:border-[#a4b885] hover:text-[#4f5f3c]"
                            : "border border-neutral-200 bg-[#f1efe8] text-neutral-500"
                    }`}
                  >
                    {item.done && !isCurrent ? <Glyph icon={Check} size={14} strokeWidth={3} /> : item.number}
                  </button>
                  <span className={`mt-1.5 text-[10px] font-semibold leading-tight sm:text-[11px] ${isCurrent ? "text-neutral-900" : "text-neutral-500"}`}>{item.label}</span>
                  <span className="mt-0.5 hidden max-w-full truncate px-1 text-[10px] leading-tight text-neutral-500 sm:block">{item.caption}</span>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="grid min-w-0 gap-5">
            <section id="resume-step" ref={resumeStepRef} className="scroll-mt-24 md:scroll-mt-6 card-dark border-dark animate-in p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold ${resume ? "bg-[#5f7247] text-white" : "bg-[#7f9a5f] text-white"}`}>{resume ? <Glyph icon={Check} size={18} strokeWidth={2.6} /> : "1"}</span>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#55613f]">Step 1</p>
                    <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-neutral-900">Start with your resume</h2>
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
                      <span className={`grid size-11 shrink-0 place-items-center rounded-xl text-white shadow-sm ${resume ? "bg-[#5f7247]" : "bg-[#d9d5c9]"}`} aria-hidden="true"><Glyph icon={FileText} size={19} /></span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-neutral-800">{resume ? resume.fileName : "No resume added yet"}</p>
                        <p className="mt-1 truncate text-xs leading-5 text-neutral-500">{resume ? `${resume.profile.headline || resume.profile.fullName || user.name}${resume.profile.skills.length ? ` · ${resume.profile.skills.slice(0, 4).join(", ")}` : ""}` : "Click to choose a PDF or DOCX resume, up to 8 MB."}</p>
                      </div>
                    </div>
                    <span className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-neutral-700 transition group-hover:border-[#a4b885] group-hover:text-[#4f5f3c] max-sm:w-full max-sm:justify-center">
                      {resume ? "Choose resume" : "Upload resume"}
                    </span>
                  </button>
                  {resume && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-neutral-500">Resume looks good? Continue to describe your ideal companies.</p>
                      <button
                        type="button"
                        onClick={() => jumpToStep("search")}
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
                  <span className="mr-1 text-[10px] font-medium uppercase tracking-wide text-neutral-500">Skills found</span>
                  {resume.profile.skills.slice(0, 8).map((skill) => <span className="rounded-md bg-[#f2f0e9] px-2 py-1 text-[10px] text-neutral-600" key={skill}>{skill}</span>)}
                  {resume.profile.skills.length > 8 && <span className="text-[10px] text-neutral-500">+{resume.profile.skills.length - 8} more</span>}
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
                      <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                        <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Current role <span className="font-normal text-neutral-500">used in email sign-off</span>
                          <input className="h-9 rounded-lg border border-neutral-200 px-3 text-xs" value={profileDraft.currentRole ?? ""} onChange={(event) => updateProfileDraft("currentRole", event.target.value)} placeholder="Founding Full Stack Engineer" maxLength={160} />
                        </label>
                        <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Email <span className="font-normal text-neutral-500">used in email sign-off</span>
                          <input className="h-9 rounded-lg border border-neutral-200 px-3 text-xs" type="email" value={profileDraft.email ?? ""} onChange={(event) => updateProfileDraft("email", event.target.value)} placeholder="you@example.com" maxLength={254} />
                        </label>
                        <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Phone <span className="font-normal text-neutral-500">used in email sign-off</span>
                          <input className="h-9 rounded-lg border border-neutral-200 px-3 text-xs" type="tel" value={profileDraft.phone ?? ""} onChange={(event) => updateProfileDraft("phone", event.target.value)} placeholder="+91 …" maxLength={40} />
                        </label>
                      </div>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Professional summary
                        <textarea className="min-h-20 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.summary} onChange={(event) => updateProfileDraft("summary", event.target.value)} maxLength={1200} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Skills <span className="font-normal text-neutral-500">comma-separated</span>
                        <textarea className="min-h-16 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.skills.join(", ")} onChange={(event) => updateProfileDraft("skills", splitList(event.target.value))} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Roles <span className="font-normal text-neutral-500">comma-separated</span>
                        <textarea className="min-h-16 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.roles.join(", ")} onChange={(event) => updateProfileDraft("roles", splitList(event.target.value))} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Industries <span className="font-normal text-neutral-500">comma-separated</span>
                        <textarea className="min-h-16 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.industries.join(", ")} onChange={(event) => updateProfileDraft("industries", splitList(event.target.value))} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Achievements <span className="font-normal text-neutral-500">one per line</span>
                        <textarea className="min-h-20 rounded-lg border border-neutral-200 p-3 text-xs leading-5" value={profileDraft.achievements.join("\n")} onChange={(event) => updateProfileDraft("achievements", splitLines(event.target.value))} />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-neutral-600">Projects <span className="font-normal text-neutral-500">one per line</span>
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
                            <label key={key} className="grid gap-1 text-[11px] font-medium text-neutral-600">{label} <span className="font-normal text-neutral-500">used in emails</span>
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
              {resumeError && <div className="alert alert-error mt-3" role="alert">{resumeError}</div>}
              <p className="mt-3 text-[10px] leading-5 text-neutral-500">Your resume is analyzed by your selected AI provider. Company searches use a compact profile; your full resume is not sent to web search.</p>
            </section>

            {models && (!models.aiConfigured || !models.searchConfigured) && (
              <div className="alert alert-warning">
                {!models.aiConfigured && <>Configure <code>OPENAI_API_KEY</code> or <code>GEMINI_API_KEY</code>. </>}
                {!models.searchConfigured && <>Configure <code>TAVILY_API_KEY</code> for live web search. </>}
                Add them to <code>server/.env</code> and restart the API.
              </div>
            )}

            <section id="search-step" ref={searchStepRef} className="scroll-mt-24 md:scroll-mt-6 card-dark border-dark animate-in delay-2 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold ${resume ? "bg-[#5f7247] text-white" : "bg-neutral-100 text-neutral-500"}`}>2</span>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#55613f]">Step 2</p>
                    <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-neutral-900">Describe the companies you want to find</h2>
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
                <span className="text-[11px] font-medium text-neutral-500">What kinds of companies are you looking for?</span>
              </div>
              <div className="mt-3 flex items-start justify-between gap-3">
                <label className="sr-only" htmlFor="research-prompt">Research prompt</label>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-neutral-500">Name the stage, market and must-haves, and say what to skip (agencies, consultancies, job boards). Specific briefs produce stronger matches.</p>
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
                  className="min-h-56 w-full resize-y rounded-2xl border-0 bg-transparent p-4 text-sm leading-7 text-neutral-800 outline-none placeholder:text-neutral-500 sm:p-5"
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  minLength={10}
                  maxLength={3000}
                  placeholder="Find 10-15 remote-friendly B2B SaaS product companies (Seed to Series B) where a full-stack TypeScript/React/Node engineer can own features end to end. Skip agencies and consultancies."
                  required
                />
                <div className="pointer-events-none absolute bottom-3 right-3 hidden rounded-md bg-[#f7f5ee] px-2 py-1 text-[10px] font-medium text-neutral-500 opacity-0 transition duration-200 group-hover:opacity-100 sm:block">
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
                <span className={`text-[10px] font-medium tabular-nums ${prompt.length > 2700 ? "text-[#b54a24]" : "text-neutral-500"}`}>{prompt.length.toLocaleString()}/3,000</span>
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
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-800"
                >
                  <Glyph icon={RotateCcw} size={12} /> Reset filters
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-neutral-600">AI model</span>
                  <select className="field-input" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value)} disabled={modelOptions.length === 0}>
                    {modelOptions.length === 0 && <option value="">No configured models</option>}
                    {modelOptions.map((model) => <option key={model.id} value={model.id}>{model.label} · {model.provider}</option>)}
                  </select>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-neutral-600">Maximum team size</span>
                  <input className="h-11 w-full rounded-xl border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none transition placeholder:font-normal placeholder:text-neutral-500 focus:border-[#8ea06f] focus:ring-4 focus:ring-[#a4b885]/15" type="number" min="1" max="100000" value={maxTeamSize} onChange={(event) => setMaxTeamSize(event.target.value)} placeholder="No maximum" />
                </label>
                <label className="grid gap-1.5">
                  <span className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-neutral-600">
                    Industries <span className="text-[10px] font-normal text-neutral-500">comma-separated</span>
                  </span>
                  <input className="h-11 w-full rounded-xl border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none transition placeholder:font-normal placeholder:text-neutral-500 focus:border-[#8ea06f] focus:ring-4 focus:ring-[#a4b885]/15" value={industries} onChange={(event) => setIndustries(event.target.value)} placeholder="Climate tech, healthcare" />
                </label>
                <label className="grid gap-1.5">
                  <span className="flex items-baseline justify-between gap-2 text-[11px] font-semibold text-neutral-600">
                    Locations <span className="text-[10px] font-normal text-neutral-500">comma-separated</span>
                  </span>
                  <input className="h-11 w-full rounded-xl border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none transition placeholder:font-normal placeholder:text-neutral-500 focus:border-[#8ea06f] focus:ring-4 focus:ring-[#a4b885]/15" value={locations} onChange={(event) => setLocations(event.target.value)} placeholder="United States, Canada" />
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[11px] font-semibold text-neutral-600">Number of companies</span>
                  <select className="field-input" value={resultLimit} onChange={(event) => setResultLimit(event.target.value)}>
                    {[10, 15, 20].map((limit) => <option key={limit} value={limit}>{limit} companies</option>)}
                  </select>
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-3 self-end rounded-xl border border-neutral-200 bg-[#fffdf9] px-3.5 py-2.5 transition hover:border-neutral-300 max-sm:col-span-1">
                  <span className="flex flex-col">
                    <span className="text-[11px] font-semibold text-neutral-700">Remote-friendly only</span>
                    <span className="text-[10px] text-neutral-500">Hide teams with no remote evidence</span>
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
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#dbe4c4] pt-3">
                    <span className="text-[10px] text-neutral-500">Changed your mind? Go back and edit — nothing is lost.</span>
                    <button type="button" onClick={() => setReviewingCriteria(false)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#cdd8bd] bg-white px-2.5 text-[11px] font-semibold text-[#41502f] shadow-sm transition hover:border-[#a4b885] hover:bg-[#f5f8ee]">
                      <Glyph icon={ArrowLeft} size={12} /> Back to editing
                    </button>
                  </div>
                </div>
              </section>
            )}
            <div className="mt-5 flex flex-col gap-4 border-t border-neutral-100 pt-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-md">
                <p className="text-[11px] leading-5 text-neutral-500">Every search skips companies you have already seen, so you always get fresh matches. Sources are cited; fit scores are estimates.</p>
                <p className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-[#55613f]"><Glyph icon={Check} size={11} strokeWidth={3} /> Brief &amp; filters saved on this device — restored when you return</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
                <button type="button" onClick={() => jumpToStep("resume")} disabled={researching} className="btn-ghost !min-h-11 !px-4 !text-sm disabled:opacity-50 max-sm:flex-1 max-sm:justify-center">
                  <Glyph icon={ArrowLeft} size={14} /> Back · Resume
                </button>
                <button type="button" onClick={() => void saveResearchPreferences()} disabled={loadingPage || researching || savingPreferences} className="btn-ghost !min-h-11 !px-4 !text-sm disabled:opacity-50 max-sm:flex-1 max-sm:justify-center">
                  Save as my defaults
                </button>
                <button className="btn-primary disabled:cursor-not-allowed max-sm:w-full max-sm:justify-center" disabled={loadingPage || researching || !resume || !prompt.trim() || !models?.aiConfigured || !models.searchConfigured}>
                  <Glyph icon={Sparkles} size={15} />
                  {reviewingCriteria ? "Confirm and find companies" : "Review search"}
                </button>
              </div>
            </div>
            {preferencesMessage && (
              <div className="alert alert-success mt-4" role="status">
                <span className="flex items-start gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#5f7247] text-white" aria-hidden="true"><Glyph icon={Check} size={11} strokeWidth={3} /></span>{preferencesMessage}</span>
                <button type="button" onClick={() => setPreferencesMessage("")} className="alert-dismiss" aria-label="Dismiss saved preferences message">Dismiss</button>
              </div>
            )}
              </form>
            </section>

            <section id="results-step" ref={resultsStepRef} className="scroll-mt-24 md:scroll-mt-6 card-dark border-dark animate-in delay-3 p-5 sm:p-6" aria-live={researching ? "polite" : undefined} aria-busy={researching}>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold ${completedRun?.status === "COMPLETED" ? "bg-[#5f7247] text-white" : "bg-[#ece9e2] text-[#5c574f]"}`}>3</span>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#55613f]">Step 3</p>
                    <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-neutral-900">Your company matches</h2>
                    <p className="mt-1 max-w-xl text-sm leading-6 text-neutral-500">Results and source links appear here, and matches are saved automatically.</p>
                  </div>
                </div>
                {completedRun?.status === "COMPLETED" && completedRun.companies.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setResultsOpen(true)} className="btn-ghost btn-sm max-sm:flex-1 max-sm:justify-center">
                      <Glyph icon={Eye} size={14} /> Quick summary
                    </button>
                    <button type="button" onClick={onOpenCompanies} className="btn-primary btn-sm max-sm:flex-1 max-sm:justify-center"><Glyph icon={Building2} size={14} /> Open saved companies</button>
                  </div>
                )}
              </div>

              {researching ? (
                <div className="mt-5" role="status" aria-live="polite">
                  <div className="rounded-2xl border border-[#cdd8bd] bg-[#f4f6ee] p-4 sm:p-5">
                    <div className="flex items-start gap-3">
                      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#5f7247] text-white shadow-sm">
                        <span className="size-5 animate-spin rounded-full border-[2.5px] border-white/30 border-t-white" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-semibold text-neutral-900">Researching live companies</p>
                        <p className="mt-0.5 min-h-[72px] font-mono text-[13px] leading-6 text-neutral-600 sm:min-h-10 sm:leading-5" aria-hidden="true">
                          {streamedText}
                          <span className="type-cursor" />
                        </p>
                        <span className="sr-only">
                          Researching live companies — step {Math.min(researchStage + 1, researchStepLabels.length)} of {researchStepLabels.length}:{" "}
                          {researchStepLabels[Math.min(researchStage, researchStepLabels.length - 1)]}. Usually 20–40 seconds.
                        </span>
                        <div className="mt-1 flex min-h-6 flex-wrap items-center gap-1.5" aria-hidden="true">
                          {researchProviders
                            .filter((provider) => researchStage >= provider.stage)
                            .map((provider) => {
                              const providerDone = researchStage > provider.stage;
                              return (
                                <span
                                  key={provider.name}
                                  className={`slide-up inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors duration-500 ${
                                    providerDone
                                      ? "border-[#d9e0cc] bg-white/50 text-neutral-500"
                                      : "border-[#b9c9a1] bg-white text-[#41502f] shadow-sm"
                                  }`}
                                >
                                  {providerDone ? (
                                    <Glyph icon={Check} size={11} strokeWidth={3} />
                                  ) : (
                                    <Glyph icon={provider.icon} size={12} />
                                  )}
                                  {provider.name}
                                </span>
                              );
                            })}
                          {researchStage >= 2 && (
                            <span className="fade-in text-[10px] font-medium text-neutral-500">automatic fallback ready</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <ol className="mt-5 grid gap-2" aria-label="Research progress">
                      {researchStepLabels.slice(0, researchStage + 1).map((label, index) => {
                        const state = index < researchStage ? "done" : "active";
                        return (
                          <li
                            key={label}
                            className={`slide-up flex items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors duration-500 ${
                              state === "active" ? "border-[#c3d1ab] bg-white shadow-sm" : "border-[#dbe3d0] bg-white/60"
                            }`}
                          >
                            <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
                              state === "done" ? "bg-[#5f7247] text-white" : "border-2 border-[#7f9a5f] bg-white text-[#5f7247]"
                            }`}>
                              {state === "done" ? <Glyph icon={Check} size={12} strokeWidth={3} /> : <Glyph icon={researchStepIcons[index]} size={11} />}
                            </span>
                            <span className={`text-[13px] leading-5 ${state === "active" ? "font-semibold text-neutral-900" : "text-neutral-600"}`}>
                              {label}
                              {state === "active" && (
                                <span className="ml-1.5 inline-flex items-center gap-0.5 align-middle" aria-hidden="true">
                                  {[0, 1, 2].map((dot) => (
                                    <span key={dot} className="size-1 animate-bounce rounded-full bg-[#7f9a5f]" style={{ animationDelay: `${dot * 140}ms` }} />
                                  ))}
                                </span>
                              )}
                            </span>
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
                <div className="mt-5 flex flex-wrap items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
                  <p className="min-w-0 flex-1">{error}</p>
                  <div className="flex shrink-0 items-center gap-3">
                    {limitReached && (
                      <button
                        type="button"
                        className="rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800"
                        onClick={onUpgrade}
                      >
                        See plans
                      </button>
                    )}
                    <button className="text-xs font-medium underline underline-offset-2" onClick={() => { setError(""); setLimitReached(false); }} aria-label="Dismiss error">Dismiss</button>
                  </div>
                </div>
              ) : completedRun?.status === "FAILED" ? (
                <div className="alert alert-error mt-5" role="alert">
                  <div>
                    <p className="text-base font-semibold">This search could not be completed</p>
                    <p className="mt-1 text-sm leading-6">{completedRun.error || "Retry this saved brief when your providers are available."}</p>
                  </div>
                </div>
              ) : completedRun?.status === "PENDING" ? (
                <div className="alert alert-warning mt-5" role="status">
                  <div>
                    <p className="text-base font-semibold">This search is still in progress</p>
                    <p className="mt-1 text-sm leading-6">It may have stopped before results were saved. Start the search again to retry.</p>
                  </div>
                </div>
              ) : completedRun ? (
                completedRun.companies.length === 0 ? (
                  <div className="mt-5 rounded-lg border border-dashed border-neutral-300 bg-[#fffdf9] px-5 py-8 text-center">
                    <span className="mx-auto grid size-10 place-items-center rounded-full bg-neutral-100 text-neutral-600" aria-hidden="true"><Glyph icon={Search} size={17} /></span>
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
                      <p className="text-[10px] text-neutral-500">Review sources before reaching out</p>
                    </div>
                    {completedRun.companies.length < Math.max(10, completedRun.filters.resultLimit) && (
                      <div className="alert alert-warning mb-3" role="status">
                        We found {completedRun.companies.length} verified matches, below your target of {Math.max(10, completedRun.filters.resultLimit)}. We won’t invent companies to fill the list. Broaden the industry or location filters and search again.
                      </div>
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

                            <p className="mt-3 text-[13px] leading-6 text-neutral-700">{company.description}</p>
                            <p className="mt-2 text-[13px] leading-6 text-neutral-600"><span className="font-semibold text-neutral-800">Why it fits: </span>{company.fitReason}</p>

                            {intel?.matchReasons && intel.matchReasons.length > 0 && (
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {intel.matchReasons.slice(0, 4).map((reason) => (
                                  <span key={reason} className="rounded-md bg-[#f2f4ec] px-2 py-1 text-[10px] font-medium text-[#55613f]">{reason}</span>
                                ))}
                              </div>
                            )}

                            {(intel?.technologies?.length ?? 0) > 0 && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span className="text-[9px] font-semibold uppercase tracking-wide text-neutral-500">Stack</span>
                                {intel?.technologies?.slice(0, 6).map((technology) => (
                                  <span key={technology} className="rounded-md border border-neutral-200 bg-white px-1.5 py-0.5 text-[9px] font-medium text-neutral-600">{technology}</span>
                                ))}
                              </div>
                            )}

                            <p className="mt-2.5 text-[13px] leading-6 text-neutral-600"><span className="font-semibold text-neutral-800">Hiring signal: </span>{intel?.hiringSignals || hiringSignal(company.evidence)}</p>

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
                                  className={`inline-flex min-h-8 items-center rounded-md px-2.5 py-1 text-[10px] font-semibold transition hover:brightness-95 ${
                                    link.tone === "linkedin" ? "bg-[#eef1e6] text-[#4f5f3c]" :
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
                                  className="btn-primary btn-xs ml-auto max-sm:w-full max-sm:justify-center"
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
                  <span className="mx-auto grid size-10 place-items-center rounded-full bg-neutral-100 text-neutral-600" aria-hidden="true"><Glyph icon={Search} size={17} /></span>
                  <p className="mt-3 text-sm font-semibold text-neutral-800">Your matches will show up here</p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-neutral-500">{loadingPage ? "We’re checking your workspace and previous searches." : resume ? "Review your brief above and select Find matching companies. We’ll show the results and their sources here." : "First upload your resume above. Then describe the companies you want to find and start your search."}</p>
                  {!loadingPage && !resume && <button type="button" onClick={() => jumpToStep("resume")} className="mt-4 inline-flex min-h-9 items-center rounded-lg bg-neutral-800 px-3 text-xs font-medium text-white hover:bg-neutral-700">Add your resume</button>}
                </div>
              )}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-4">
                <button type="button" onClick={() => jumpToStep("search")} disabled={researching} className="btn-ghost btn-sm disabled:opacity-50 max-sm:flex-1 max-sm:justify-center">
                  <Glyph icon={ArrowLeft} size={14} /> Back · Search brief
                </button>
                <p className="hidden text-[11px] font-medium text-neutral-500 md:block" aria-live="polite">
                  Step 3 of 3{completedRun ? " · matches saved — reopen anytime from Recent searches" : researching ? " · searching…" : " · results appear here after your first search"}
                </p>
                <span className="text-[11px] font-medium text-neutral-500" aria-hidden="true">Step 3 of 3</span>
              </div>
            </section>
          </div>

          <aside className="grid min-w-0 gap-5 lg:sticky lg:top-6">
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
                        <p className="font-mono text-[9px] font-semibold tracking-[.16em] text-neutral-600">YOUR PROFILE</p>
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
        placeholder="Find 10-15 remote-friendly B2B SaaS product companies (Seed to Series B) where a full-stack TypeScript/React/Node engineer can own features end to end. Skip agencies and consultancies."
        presets={briefPresets}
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
