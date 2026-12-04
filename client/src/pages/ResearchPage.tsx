import { useEffect, useMemo, useState } from "react";
import { request, uploadFile } from "../lib/api.js";
import type { ResearchModel, ResearchRun, ResumeRecord } from "../types/research.js";
import { SiteHeader } from "../components/SiteHeader.js";
import type { User } from "../types/user.js";

type ModelReadiness = {
  models: ResearchModel[];
  aiConfigured: boolean;
  searchConfigured: boolean;
};

const defaultModel = "google/gemini-2.5-flash";

function splitList(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function ResearchPage({
  user,
  onOpenCompanies
}: {
  user: User;
  onOpenCompanies: () => void;
}) {
  const [resume, setResume] = useState<ResumeRecord | null>(null);
  const [models, setModels] = useState<ModelReadiness | null>(null);
  const [runs, setRuns] = useState<ResearchRun[]>([]);
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [prompt, setPrompt] = useState("");
  const [maxTeamSize, setMaxTeamSize] = useState("50");
  const [industries, setIndustries] = useState("");
  const [locations, setLocations] = useState("");
  const [remoteFriendly, setRemoteFriendly] = useState(false);
  const [resultLimit, setResultLimit] = useState("5");
  const [loadingPage, setLoadingPage] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [researching, setResearching] = useState(false);
  const [completedRun, setCompletedRun] = useState<ResearchRun | null>(null);
  const [error, setError] = useState("");

  const modelOptions = useMemo(() => models?.models ?? [], [models]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      request<{ resume: ResumeRecord | null }>("/research/resume"),
      request<{ runs: ResearchRun[] }>("/research/runs"),
      request<ModelReadiness>("/research/models")
    ]).then(([resumeResult, runResult, readiness]) => {
      if (!active) return;
      setResume(resumeResult.resume);
      setRuns(runResult.runs);
      setModels(readiness);
      setSelectedModel(readiness.models.find((model) => model.id === defaultModel)?.id ?? readiness.models[0]?.id ?? defaultModel);
      setPrompt(resumeResult.resume?.suggestedPrompt ?? "");
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load your research workspace.");
    }).finally(() => {
      if (active) setLoadingPage(false);
    });
    return () => { active = false; };
  }, []);

  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (!/\.(pdf|docx)$/i.test(file.name)) {
      setError("Choose a PDF or DOCX resume.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("Resume files must be 8 MB or smaller.");
      return;
    }
    if (!models?.aiConfigured) {
      setError("Resume analysis is not configured. Add an OpenAI or Gemini API key to server/.env first.");
      return;
    }
    setUploading(true);
    try {
      const result = await uploadFile<{ resume: ResumeRecord }>("/research/resume", file, selectedModel);
      setResume(result.resume);
      setPrompt(result.resume.suggestedPrompt);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Could not analyze this resume.");
    } finally {
      setUploading(false);
    }
  }

  async function startResearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setCompletedRun(null);
    setResearching(true);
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
      setRuns((current) => [result.run, ...current.filter((run) => run.id !== result.run.id)].slice(0, 10));
    } catch (researchError) {
      setError(researchError instanceof Error ? researchError.message : "Company research could not be completed.");
    } finally {
      setResearching(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#faf9f7] text-neutral-800">
      <SiteHeader signedIn />
      <div className="mx-auto grid w-full max-w-7xl grid-cols-[250px_minmax(0,1fr)] gap-8 px-6 py-9 max-lg:grid-cols-1 max-sm:px-4 max-sm:py-6">
        <aside className="grid min-w-0 grid-cols-1 content-start gap-5">
          <div>
            <p className="font-mono text-[10px] font-medium tracking-[.15em] text-neutral-500">DISCOVERY</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-.055em]">Find companies</h1>
            <p className="mt-2 text-sm leading-6 text-neutral-500">Set your search criteria here. Your results and saved leads live on the Companies page.</p>
          </div>

          <section className="rounded-xl border border-neutral-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Your resume</h2>
                <p className="mt-1 break-all text-xs leading-5 text-neutral-500">{resume ? resume.fileName : "PDF or DOCX · up to 8 MB"}</p>
              </div>
              {resume && <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-800">Ready</span>}
            </div>
            <label className="mt-4 flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-neutral-300 px-3 text-xs font-medium transition hover:bg-neutral-50 has-[:disabled]:cursor-wait has-[:disabled]:opacity-50">
              {uploading ? <><span className="size-3.5 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-700" /> Analyzing resume...</> : resume ? "Replace resume" : "Upload resume"}
              <input className="sr-only" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void handleUpload(event)} disabled={uploading || !models?.aiConfigured} />
            </label>
            <p className="mt-3 text-[11px] leading-5 text-neutral-500">AppleMail stores extracted resume text and its profile. Resume content goes to your selected AI model for profile analysis; company research uses the compact profile, while Tavily receives generated search queries—not your resume.</p>
          </section>

          {models && (!models.aiConfigured || !models.searchConfigured) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">
              {!models.aiConfigured && <>Configure <code>OPENAI_API_KEY</code> or <code>GEMINI_API_KEY</code>. </>}
              {!models.searchConfigured && <>Configure <code>TAVILY_API_KEY</code> for live web search. </>}
              Add them to <code>server/.env</code> and restart the API.
            </div>
          )}

          {resume && (
            <section className="rounded-xl border border-neutral-200 bg-white p-5">
              <h2 className="text-sm font-semibold">Resume profile</h2>
              <p className="mt-2 text-sm font-medium">{resume.profile.headline || resume.profile.fullName || user.name}</p>
              {resume.profile.summary && <p className="mt-2 text-xs leading-5 text-neutral-500">{resume.profile.summary}</p>}
              {(resume.profile.achievements.length > 0 || resume.profile.projects.length > 0) && (
                <div className="mt-4 space-y-3">
                  {resume.profile.achievements.length > 0 && (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">Achievements</p>
                      <ul className="mt-1 space-y-1 text-xs leading-5 text-neutral-600">
                        {resume.profile.achievements.slice(0, 3).map((achievement) => <li key={achievement}>• {achievement}</li>)}
                      </ul>
                    </div>
                  )}
                  {resume.profile.projects.length > 0 && (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">Projects</p>
                      <ul className="mt-1 space-y-1 text-xs leading-5 text-neutral-600">
                        {resume.profile.projects.slice(0, 3).map((project) => <li key={project}>• {project}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {resume.profile.skills.slice(0, 12).map((skill) => <span className="rounded-md bg-[#f3f2ef] px-2 py-1 text-[10px] text-neutral-600" key={skill}>{skill}</span>)}
              </div>
              <p className="mt-3 text-[11px] text-neutral-500">{resume.profile.yearsExperience !== null ? `${resume.profile.yearsExperience} years experience` : "Experience duration not specified"}{resume.profile.location ? ` · ${resume.profile.location}` : ""}</p>
            </section>
          )}

          {runs.length > 0 && (
            <section className="rounded-xl border border-neutral-200 bg-white p-5">
              <h2 className="text-sm font-semibold">Recent searches</h2>
              <ul className="mt-3 grid min-w-0 grid-cols-1 gap-1.5">
                {runs.slice(0, 5).map((run) => (
                  <li key={run.id} className="min-w-0 rounded-lg px-3 py-2.5 text-xs text-neutral-500">
                    <span className="block truncate font-medium text-neutral-700">{run.prompt}</span>
                    <span className="mt-1 block">{run.companies.length} matches · {formatDate(run.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        <section className="min-w-0">
          <form onSubmit={(event) => void startResearch(event)} className="rounded-xl border border-neutral-200 bg-white p-6 shadow-[0_2px_8px_-6px_rgba(0,0,0,.12)] max-sm:p-4">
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
                Maximum team size
                <input className="h-10 rounded-lg border border-neutral-200 px-3 text-sm text-neutral-800 outline-none focus:border-neutral-500" type="number" min="1" max="100000" value={maxTeamSize} onChange={(event) => setMaxTeamSize(event.target.value)} />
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
                  {[3, 5, 8, 10].map((limit) => <option key={limit} value={limit}>{limit} companies</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 self-end pb-3 text-xs font-medium text-neutral-700">
                <input className="size-4 accent-neutral-800" type="checkbox" checked={remoteFriendly} onChange={(event) => setRemoteFriendly(event.target.checked)} />
                Only show verified remote-friendly teams
              </label>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-5">
              <p className="max-w-lg text-[11px] leading-5 text-neutral-500">Searches use public sources and include citations. Company details and fit scores are estimates; review the sources before acting.</p>
              <button className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-neutral-800 px-5 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-45" disabled={loadingPage || researching || !resume || !prompt.trim() || !models?.aiConfigured || !models.searchConfigured}>
                {researching && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                {researching ? "Researching companies..." : "Find matching companies"}
              </button>
            </div>
          </form>

          {error && <div className="mt-4 flex items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert"><p>{error}</p><button className="shrink-0 text-xs font-medium underline underline-offset-2" onClick={() => setError("")} aria-label="Dismiss error">Dismiss</button></div>}

          {researching && (
            <div className="mt-6 rounded-xl border border-neutral-200 bg-white px-6 py-10 text-center" role="status" aria-live="polite">
              <span className="mx-auto block size-6 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-800" />
              <p className="mt-4 text-sm font-medium">Searching for matching companies</p>
              <p className="mt-1 text-xs leading-5 text-neutral-500">The agent is checking public sources and matching evidence to your search criteria.</p>
            </div>
          )}

          {completedRun && !researching && (
            <section className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-5" role="status">
              <p className="text-sm font-semibold text-emerald-950">Search complete</p>
              <p className="mt-1 text-sm leading-6 text-emerald-900">
                {completedRun.companies.length
                  ? `Found ${completedRun.companies.length} evidence-backed ${completedRun.companies.length === 1 ? "company" : "companies"}. Your results are saved in your company list.`
                  : "No companies met all the evidence and filter requirements. Try broadening the criteria and search again."}
              </p>
              {completedRun.companies.length > 0 && (
                <button className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-neutral-800 px-4 text-xs font-medium text-white transition hover:bg-neutral-700" onClick={onOpenCompanies}>
                  Open company list
                </button>
              )}
            </section>
          )}

          {!loadingPage && !resume && (
            <div className="mt-6 rounded-xl border border-dashed border-neutral-300 bg-white/70 p-6 text-sm leading-6 text-neutral-600">
              Upload a resume first. AppleMail will use relevant experience to personalize and ground the search.
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
