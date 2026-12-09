import { useState } from "react";
import { CompanyPreview } from "../components/CompanyPreview.js";
import { FeatureCard } from "../components/FeatureCard.js";
import { ArrowDown, ArrowRight } from "../components/Icons.js";
import { ArrowRight as ArrowRightIcon, Play } from "lucide-react";
import { SiteHeader } from "../components/SiteHeader.js";
import { LogoMark, Wordmark } from "../components/Logo.js";
import { FlowShowcase } from "../components/FlowShowcase.js";

export function HomePage({ navigate }: { navigate: (path: string) => void }) {
  const [tourOpen, setTourOpen] = useState(false);

  return (
    <main className="app-aurora overflow-hidden text-neutral-800">
      <SiteHeader />

      <section className="landing-hero relative px-6 pb-20 pt-24 text-center max-md:pt-20 max-sm:px-4 max-sm:pb-16 max-sm:pt-16">
        <div className="landing-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto max-w-4xl">
          <div className="animate-rise inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white/80 px-3 py-1.5 font-mono text-[10px] font-medium tracking-[.08em] text-sky-700 shadow-sm backdrop-blur">
            <span className="size-1.5 rounded-full bg-indigo-700" />
            <span className="flex items-center gap-1.5">
              RESEARCH <ArrowRightIcon size={11} />
              PEOPLE <ArrowRightIcon size={11} />
              EMAIL <ArrowRightIcon size={11} />
              FOLLOW-UP
            </span>
          </div>
          <h1 className="animate-rise-delayed mx-auto mt-8 max-w-4xl font-display text-[clamp(3.2rem,7vw,5.6rem)] font-medium leading-[1.04] tracking-[-.065em] max-sm:text-[clamp(2.65rem,12vw,3.4rem)]">
            Find companies worth knowing.<br className="max-sm:hidden" />
            <span className="text-sky-700 font-accent text-[1.12em] italic tracking-[-.045em]"> Reach the people who matter.</span>
          </h1>
          <p className="animate-rise-delayed mx-auto mt-6 max-w-[650px] text-[16px] leading-[1.85] text-neutral-600 max-sm:mt-5 max-sm:text-[15px] max-sm:leading-7">
            Add your resume, describe the companies you have in mind, and review sourced matches. Then find decision-makers, send a personalized cover letter with your resume attached, and schedule the follow-up.
          </p>
          <div className="animate-rise-delayed mt-8 flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={() => navigate("/signup")} className="btn-primary">
              Get started <ArrowRight />
            </button>
            <button type="button" onClick={() => setTourOpen(true)} className="btn-ghost group">
              <span className="grid size-6 place-items-center rounded-full bg-indigo-700 text-white transition group-hover:scale-110">
                <Play size={10} fill="currentColor" strokeWidth={0} />
              </span>
              Watch how it works
            </button>
          </div>
          <a href="#preview" className="mt-8 inline-flex items-center gap-2 text-[13px] font-medium text-neutral-500 transition hover:text-neutral-800">
            See the workspace preview <ArrowDown />
          </a>
        </div>
      </section>

      <section id="preview" data-reveal className="px-6 pb-24 max-sm:px-4 max-sm:pb-16">
        <div className="mx-auto max-w-6xl">
          <div className="mb-7 flex items-end justify-between gap-6 max-sm:flex-col max-sm:items-start max-sm:gap-2">
            <div>
              <p className="font-mono text-[10px] font-medium tracking-[.1em] text-sky-700">FROM YOUR GOALS TO A GROUNDED SHORTLIST</p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-[-.04em] max-sm:text-xl">A little more context. A much better first step.</h2>
            </div>
            <span className="chip chip-sky">Product preview</span>
          </div>
          <div className="glass-card p-2 sm:p-3">
            <CompanyPreview />
          </div>
        </div>
      </section>

      <section id="features" data-reveal className="border-y border-white/70 bg-white/55 px-6 py-20 backdrop-blur-sm max-sm:px-4 max-sm:py-14">
        <div className="mx-auto max-w-6xl">
          <div className="mb-9 max-w-xl">
            <p className="font-mono text-[10px] font-medium tracking-[.1em] text-teal-700">A SIMPLE, RESEARCH-FIRST WORKFLOW</p>
            <h2 className="mt-3 font-display text-3xl font-semibold tracking-[-.055em] max-sm:text-2xl">From your experience to an evidence-backed shortlist.</h2>
          </div>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <FeatureCard
              number="01"
              title="Add your experience"
              description="Upload your resume, review the extracted profile, and describe the companies you want to find."
              detail="Your resume stays private and is used to personalize your research."
            />
            <FeatureCard
              number="02"
              title="Review sourced matches"
              description="Explore company details, fit explanations, and links to the public sources behind each result."
              detail="Check the sources yourself; estimates are clearly presented as estimates."
            />
            <FeatureCard
              number="03"
              title="Find people and send"
              description="Open a match, discover senior decision-makers, generate a personalized cover letter, and send it with your resume attached."
              detail="Your resume is attached automatically, and a follow-up is scheduled unless they reply."
            />
          </div>
        </div>
      </section>

      <section className="px-6 py-20 max-sm:px-4 max-sm:py-14">
        <div data-reveal className="relative mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 overflow-hidden rounded-3xl border border-white/10 bg-[#111009] px-9 py-10 text-white shadow-[0_30px_80px_-50px_rgba(17,16,9,.85)] md:flex-row max-sm:items-start max-sm:px-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-teal-400/70" aria-hidden="true" />
          <div className="pointer-events-none absolute -right-10 -bottom-16 size-56 rounded-full border border-white/10" aria-hidden="true" />
          <div className="pointer-events-none absolute -right-24 -top-24 size-64 rounded-full border border-teal-400/25" aria-hidden="true" />
          <div className="relative">
            <p className="text-xs font-medium text-sky-300">YOUR NEXT CHAPTER, ON YOUR TERMS</p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-[-.045em]">Find companies worth a closer look.</h2>
          </div>
          <a href="/signup" onClick={(event) => { event.preventDefault(); navigate("/signup"); }} className="btn-primary relative !border-white/25 !bg-none !bg-white !text-[#111009] shadow-lg shadow-black/20 hover:!bg-[#fbe8a6]">
            Create an account <ArrowRight />
          </a>
        </div>
      </section>

      <footer id="top" className="border-t border-white/70 bg-white/60 px-6 py-6 backdrop-blur-sm max-sm:px-4">
        <div className="mx-auto flex max-w-6xl items-center justify-between text-xs text-neutral-500 max-sm:flex-col max-sm:items-start max-sm:gap-2">
          <a className="inline-flex items-center gap-2 text-sm text-neutral-800" href="/" aria-label="ApplyEmail home">
            <LogoMark size={22} />
            <Wordmark className="text-[15px]" />
          </a>
          <span>Thoughtful, evidence-backed research. © 2026 ApplyEmail</span>
        </div>
      </footer>

      <FlowShowcase
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        onContinue={() => { setTourOpen(false); navigate("/signup"); }}
        continueLabel="Get started"
      />
    </main>
  );
}
