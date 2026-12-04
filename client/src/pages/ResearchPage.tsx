import { useEffect, useMemo, useState } from "react";
import { request, uploadFile } from "../lib/api.js";
import type {
  ResearchModel,
  ResearchRun,
  ResumeRecord
} from "../types/research.js";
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

function CompanyResult({ company }: { company: ResearchRun["companies"][number] }) {
  return (
    <article className="rounded-xl border border-neutral-200 bg-white p-6 shadow-[0_2px_8px_-6px_rgba(0,0,0,.12)] max-sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-xl font-semibold tracking-[-.035em]">{company.name}</h3>
            <span className="rounded-full bg-[#f3f2ef] px-2.5 py-1 text-[11px] font-medium text-neutral-600">{company.industry || "Industry unverified"}</span>
          </div>
          <a className="mt-1 inline-block text-xs text-neutral-500 underline decoration-neutral-300 underline-offset-4 hover:text-neutral-800" href={company.website} target="_blank" rel="noreferrer">{company.website}</a>
        </div>
        <div className="rounded-lg border border-neutral-200 px-3 py-2 text-center">
          <p className="font-display text-xl font-semibold">{company.score}</p>
          <p className="font-mono text-[9px] tracking-wide text-neutral-500">FIT SCORE</p>
        </div>
      </div>
      <p className="mt-4 text-sm leading-6 text-neutral-600">{company.description}</p>
      <p className="mt-4 rounded-lg bg-[#faf9f7] p-4 text-sm leading-6 text-neutral-700">
        <span className="mb-1 block font-mono text-[9px] font-medium tracking-[.12em] text-neutral-500">WHY IT MAY FIT</span>
        {company.fitReason}
      </p>
      <div className="mt-4 flex flex-wrap gap-2 text-xs text-neutral-500">
        <span className="rounded-md border border-neutral-200 px-2.5 py-1.5">{company.location || "Location not verified"}</span>
        <span className="rounded-md border border-neutral-200 px-2.5 py-1.5">{company.teamSize ? `About ${company.teamSize} people` : "Team size not verified"}</span>
        {company.remoteFriendly !== null && <span className="rounded-md border border-neutral-200 px-2.5 py-1.5">{company.remoteFriendly ? "Remote-friendly" : "Not remote-friendly"}</span>}
      </div>
      <div className="mt-5 border-t border-neutral-100 pt-4">
        <p className="mb-2 font-mono text-[9px] font-medium tracking-[.12em] text-neutral-500">SOURCES</p>
        <ul className="grid gap-2">
          {company.evidence.map((source) => (
            <li key={source.url}>
              <a className="text-xs font-medium text-neutral-700 underline decoration-neutral-300 underline-offset-4 hover:text-neutral-950" href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-neutral-500">{source.content}</p>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

export function ResearchPage({ user }: { user: User }) {
  const [resume, setResume] = useState<ResumeRecord | null>(null);
  const [models, setModels] = useState<ModelReadiness | null>(null);
  const [runs, setRuns] = useState<ResearchRun[]>([]);
  const [activeRun, setActiveRun] = useState<ResearchRun | null>(null);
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
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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
      setActiveRun(runResult.runs[0] ?? null);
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
    setNotice("");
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
      setNotice("Resume analyzed. Review the extracted profile and edit your research prompt.");
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Could not analyze this resume.");
    } finally {
      setUploading(false);
    }
  }

  async function startResearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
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
      setActiveRun(result.run);
      setRuns((current) => [result.run, ...current.filter((run) => run.id !== result.run.id)].slice(0, 10));
      setNotice(`Research complete. Found ${result.run.companies.length} evidence-backed ${result.run.companies.length === 1 ? "company" : "companies"}.`);
    } catch (researchError) {
      setError(researchError instanceof Error ? researchError.message : "Company research could not be completed.");
    } finally {
      setResearching(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#faf9f7] text-neutral-800">
      <SiteHeader signedIn />
      <div className="mx-auto grid w-full max-w-7xl grid-cols-[250px_minmax(0,1fr)] gap-10 px-6 py-10 max-lg:grid-cols-1 max-sm:px-4 max-sm:py-7">
        <aside className="grid content-start gap-6">
          <div>
            <p className="font-mono text-[10px] font-medium tracking-[.15em] text-neutral-500">YOUR WORKSPACE</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-[-.055em]">Company research</h1>
            <p className="mt-2 text-sm leading-6 text-neutral-500">Start with your experience. AppleMail will search, compare, and show its sources.</p>
          </div>

          <section className="rounded-xl border border-neutral-200 bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Your resume</h2>
                <p className="mt-1 text-xs leading-5 text-neutral-500">{resume ? resume.fileName : "PDF or DOCX · up to 8 MB"}</p>
              </div>
              {resume && <span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-800">Ready</span>}
            </div>
            <label className="mt-4 flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-neutral-300 px-3 text-xs font-medium transition hover:bg-neutral-50 has-[:disabled]:cursor-wait has-[:disabled]:opacity-50">
              {uploading ? <><span className="size-3.5 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-700" /> Analyzing resume...</> : resume ? "Replace resume" : "Upload resume"}
              <input className="sr-only" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void handleUpload(event)} disabled={uploading || !models?.aiConfigured} />
            </label>
            <p className="mt-3 text-[11px] leading-5 text-neutral-500">AppleMail stores extracted text and profile data—not the original file. Resume text is sent to the selected AI model for profile extraction; Tavily receives generated search queries, not your resume file.</p>
          </section>

          {models && (!models.aiConfigured || !models.searchConfigured) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900">
              {!models.aiConfigured && <>Configure <code>OPENAI_API_KEY</code> or <code>GOOGLE_GENERATIVE_AI_API_KEY</code>. </>}
              {!models.searchConfigured && <>Configure <code>TAVILY_API_KEY</code> for live web search. </>}
              Add them to <code>server/.env</code> and restart the API.
            </div>
          )}

          {resume && (
            <section className="rounded-xl border border-neutral-200 bg-white p-5">
              <h2 className="text-sm font-semibold">Resume profile</h2>
              <p className="mt-2 text-sm font-medium">{resume.profile.headline || resume.profile.fullName || user.name}</p>
              {resume.profile.summary && <p className="mt-2 text-xs leading-5 text-neutral-500">{resume.profile.summary}</p>}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {resume.profile.skills.slice(0, 12).map((skill) => <span className="rounded-md bg-[#f3f2ef] px-2 py-1 text-[10px] text-neutral-600" key={skill}>{skill}</span>)}
              </div>
              <p className="mt-3 text-[11px] text-neutral-500">{resume.profile.yearsExperience !== null ? `${resume.profile.yearsExperience} years experience` : "Experience duration not specified"}{resume.profile.location ? ` · ${resume.profile.location}` : ""}</p>
            </section>
          )}

          {runs.length > 0 && (
            <section className="rounded-xl border border-neutral-200 bg-white p-5">
              <h2 className="text-sm font-semibold">Recent research</h2>
              <ul className="mt-3 grid gap-1.5">
                {runs.map((run) => (
                  <li key={run.id}>
                    <button className={`w-full rounded-lg px-3 py-2.5 text-left text-xs transition ${activeRun?.id === run.id ? "bg-[#f3f2ef] text-neutral-900" : "text-neutral-500 hover:bg-neutral-50"}`} onClick={() => { setActiveRun(run); setNotice(""); }}>
                      <span className="block truncate font-medium">{run.prompt}</span>
                      <span className="mt-1 block">{run.companies.length} matches · {formatDate(run.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        <section className="min-w-0">
          <form onSubmit={(event) => void startResearch(event)} className="rounded-xl border border-neutral-200 bg-white p-6 shadow-[0_2px_8px_-6px_rgba(0,0,0,.12)] max-sm:p-4">
            <div className="mb-5">
              <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">DESCRIBE THE SEARCH YOU WANT</p>
              <label className="sr-only" htmlFor="research-prompt">Research prompt</label>
              <textarea id="research-prompt" className="mt-3 min-h-32 w-full resize-y rounded-lg border border-neutral-200 bg-[#fdfdfc] p-4 text-sm leading-6 outline-none transition focus:border-neutral-500 focus:ring-4 focus:ring-neutral-500/10" value={prompt} onChange={(event) => setPrompt(event.target.value)} minLength={10} maxLength={3000} placeholder="Find small, remote-friendly climate technology companies where my product and engineering experience could be valuable..." required />
              <p className="mt-1 text-right text-[10px] text-neutral-400">{prompt.length}/3000</p>
            </div>

            <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
              <label className="grid gap-1.5 text-xs font-medium text-neutral-600">
                AI model
                <select className="h-10 rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-800 outline-none focus:border-neutral-500" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value)}>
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
              <p className="max-w-lg text-[11px] leading-5 text-neutral-500">AppleMail searches public web sources and shows citations. Verify team-size claims and company fit before acting on them.</p>
              <button className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-neutral-800 px-5 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-45" disabled={loadingPage || researching || !resume || !prompt.trim() || !models?.aiConfigured || !models.searchConfigured}>
                {researching && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                {researching ? "Researching companies..." : "Find matching companies"}
              </button>
            </div>
          </form>

          {error && <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{error}</p>}
          {notice && <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">{notice}</p>}

          {researching && (
            <div className="mt-8 rounded-xl border border-neutral-200 bg-white px-6 py-10 text-center" role="status" aria-live="polite">
              <span className="mx-auto block size-6 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-800" />
              <p className="mt-4 text-sm font-medium">Researching companies and checking evidence</p>
              <p className="mt-1 text-xs text-neutral-500">The agent is searching public sources, applying your filters, and matching results to relevant resume excerpts.</p>
            </div>
          )}

          {!researching && activeRun && (
            <div className="mt-8">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="font-mono text-[9px] font-medium tracking-[.14em] text-neutral-500">EVIDENCE-BACKED SHORTLIST</p>
                  <h2 className="mt-1 font-display text-2xl font-semibold tracking-[-.04em]">{activeRun.companies.length ? `${activeRun.companies.length} companies to explore` : "No verified matches this time"}</h2>
                </div>
                <span className="text-xs text-neutral-400">{formatDate(activeRun.createdAt)}</span>
              </div>
              {activeRun.companies.length ? (
                <div className="grid gap-4">
                  {activeRun.companies.map((company) => <CompanyResult key={company.id} company={company} />)}
                </div>
              ) : (
                <div className="rounded-xl border border-neutral-200 bg-white p-6 text-sm leading-6 text-neutral-600">
                  No companies met the evidence and filter requirements. Try broadening the industry, location, or team-size filters and run the search again.
                </div>
              )}
            </div>
          )}
          {!loadingPage && !resume && !activeRun && (
            <div className="mt-8 rounded-xl border border-dashed border-neutral-300 bg-white/70 p-8 text-center">
              <h2 className="font-display text-xl font-semibold tracking-tight">Start with your resume</h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-neutral-500">Upload a PDF or DOCX to extract your skills and experience. AppleMail will use relevant excerpts to personalize and ground the search.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
