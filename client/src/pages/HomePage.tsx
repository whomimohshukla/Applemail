import { authUrl } from "../lib/api.js";
import { CompanyPreview } from "../components/CompanyPreview.js";
import { FeatureCard } from "../components/FeatureCard.js";
import { ArrowDown, ArrowRight, GoogleIcon, LinkedInIcon, LockIcon } from "../components/Icons.js";
import { SiteHeader } from "../components/SiteHeader.js";

function SocialSignIn({ error }: { error: string }) {
  return (
    <div id="get-started" className="flex flex-col items-center">
      <div className="flex flex-wrap justify-center gap-3">
        <a
          href={authUrl("google")}
          className="inline-flex min-h-11 items-center justify-center gap-2.5 rounded-lg bg-neutral-800 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2"
        >
          <GoogleIcon /> Continue with Google <ArrowRight />
        </a>
        <a
          href={authUrl("linkedin")}
          className="inline-flex min-h-11 items-center justify-center gap-2.5 rounded-lg border border-neutral-200 bg-white px-5 text-sm font-medium text-neutral-700 shadow-sm transition hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
        >
          <LinkedInIcon /> Continue with LinkedIn
        </a>
      </div>
      <p className="mt-4 flex items-center gap-2 text-xs text-neutral-500">
        <LockIcon /> Secure sign-in. No password to create.
      </p>
      {error && <p className="mt-4 rounded-lg border border-neutral-200 bg-white px-4 py-3 text-sm" role="alert">{error}</p>}
    </div>
  );
}

export function HomePage({ error }: { error: string }) {
  return (
    <main className="overflow-hidden bg-[#faf9f7] text-neutral-800">
      <SiteHeader />

      <section className="landing-hero relative px-6 pb-20 pt-24 text-center max-md:pt-20 max-sm:px-4 max-sm:pb-16 max-sm:pt-16">
        <div className="landing-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="landing-orb pointer-events-none absolute left-1/2 top-12 size-[520px] -translate-x-1/2 rounded-full" aria-hidden="true" />
        <div className="relative mx-auto max-w-4xl">
          <div className="animate-rise inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white/80 px-3 py-1.5 font-mono text-[10px] font-medium tracking-[.08em] text-neutral-600 shadow-sm">
            <span className="size-1.5 rounded-full bg-neutral-700" />
            RESEARCH-LED COMPANY DISCOVERY
          </div>
          <h1 className="animate-rise-delayed mx-auto mt-8 max-w-4xl font-display text-[clamp(3.2rem,7vw,5.6rem)] font-medium leading-[1.04] tracking-[-.065em] max-sm:text-[clamp(2.65rem,12vw,3.4rem)]">
            Find companies worth knowing.<br className="max-sm:hidden" />
            <span className="font-accent text-[1.12em] italic tracking-[-.045em] text-neutral-500"> Understand why they fit.</span>
          </h1>
          <p className="animate-rise-delayed mx-auto mt-6 max-w-[650px] text-[16px] leading-[1.85] text-neutral-500 max-sm:mt-5 max-sm:text-[15px] max-sm:leading-7">
            Tell AppleMail what you’re looking for. We help you research relevant companies, understand the evidence behind each match, and find the right people to approach—even when no job is posted.
          </p>
          <div className="animate-rise-delayed mt-8">
            <SocialSignIn error={error} />
          </div>
          <a href="#preview" className="mt-9 inline-flex items-center gap-2 text-[13px] font-medium text-neutral-500 transition hover:text-neutral-800">
            See how AppleMail works <ArrowDown />
          </a>
        </div>
      </section>

      <section id="preview" className="px-6 pb-24 max-sm:px-4 max-sm:pb-16">
        <div className="mx-auto max-w-6xl">
          <div className="mb-7 flex items-end justify-between gap-6 max-sm:flex-col max-sm:items-start max-sm:gap-2">
            <div>
                <p className="font-mono text-[10px] font-medium tracking-[.1em] text-neutral-500">FROM YOUR GOALS TO A GROUNDED SHORTLIST</p>
                <h2 className="mt-2 font-display text-2xl font-semibold tracking-[-.04em] max-sm:text-xl">A little more context. A much better first step.</h2>
            </div>
            <span className="rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-[11px] text-neutral-500">Product preview</span>
          </div>
          <div className="rounded-2xl border border-neutral-200/90 bg-white/80 p-2 shadow-[0_24px_70px_-45px_rgba(47,43,38,.18)] sm:p-3">
            <CompanyPreview />
          </div>
        </div>
      </section>

      <section id="features" className="border-y border-neutral-200/80 bg-white/75 px-6 py-20 max-sm:px-4 max-sm:py-14">
        <div className="mx-auto max-w-6xl">
          <div className="mb-9 max-w-xl">
            <p className="font-mono text-[10px] font-medium tracking-[.1em] text-neutral-500">A SIMPLE, RESEARCH-FIRST WORKFLOW</p>
            <h2 className="mt-3 font-display text-3xl font-semibold tracking-[-.055em] max-sm:text-2xl">From your experience to a considered introduction.</h2>
          </div>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <FeatureCard
              number="01"
              title="Bring your experience"
              description="Use your existing resume and describe the kind of company, team, or opportunity you have in mind."
              detail="Your goals guide discovery. They are context—not a public profile."
            />
            <FeatureCard
              number="02"
              title="Understand the evidence"
              description="Review company details, relevant signals, and why each result may be a match."
              detail="Sources and uncertainty stay visible. No vacancy does not mean no opportunity."
            />
            <FeatureCard
              number="03"
              title="Choose your next step"
              description="Explore relevant people and prepare outreach that reflects your experience."
              detail="You review contacts and messages. Nothing is sent without your approval."
            />
          </div>
        </div>
      </section>

      <section className="px-6 py-20 max-sm:px-4 max-sm:py-14">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 rounded-2xl border border-neutral-200 bg-gradient-to-br from-white to-[#f0efec] px-9 py-9 shadow-[0_18px_45px_-40px_rgba(0,0,0,.3)] md:flex-row max-sm:items-start max-sm:px-6">
          <div>
            <p className="text-xs font-medium text-neutral-500">YOUR NEXT CHAPTER, ON YOUR TERMS</p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-[-.045em]">Find companies worth a closer look.</h2>
          </div>
          <a href="#get-started" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-neutral-800 px-4 text-sm font-medium text-white transition hover:bg-neutral-700">
            Get started <ArrowRight />
          </a>
        </div>
      </section>

      <footer id="top" className="border-t border-neutral-200 bg-white px-6 py-6 max-sm:px-4">
        <div className="mx-auto flex max-w-6xl items-center justify-between text-xs text-neutral-500 max-sm:flex-col max-sm:items-start max-sm:gap-2">
          <a className="font-display text-sm font-semibold tracking-tight text-neutral-800" href="/">applemail</a>
          <span>Thoughtful research. Intentional outreach. © 2026 AppleMail</span>
        </div>
      </footer>
    </main>
  );
}
