import { useEffect, useRef, useState } from "react";
import { TourVideo } from "../components/TourVideo.js";
import { Glyph } from "../components/Glyph.js";
import { FeatureCard } from "../components/FeatureCard.js";
import { FileText, Play, Search, Send, Sparkles, Users } from "lucide-react";
import { SiteHeader } from "../components/SiteHeader.js";
import { LogoMark, Wordmark } from "../components/Logo.js";

const heroAudienceWords = ["leaders", "owners", "experts", "players"];

export function HomePage({ navigate }: { navigate: (path: string) => void }) {
  const [heroWord, setHeroWord] = useState("");
  const tourVideoRef = useRef<HTMLVideoElement | null>(null);

  // Scroll to the product-tour video and start it from the beginning. Called
  // directly from the hero/nav clicks so playback begins inside a user
  // gesture, even if a browser blocked muted autoplay.
  function watchTour() {
    const section = document.getElementById("preview");
    const video = tourVideoRef.current;
    if (!section || !video) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    video.muted = true;
    try {
      video.currentTime = 0;
    } catch {
      // Metadata may not be ready yet; play() will still queue.
    }
    const start = () => {
      const attempt = video.play();
      if (attempt) void attempt.catch(() => undefined);
    };
    start();
    if (!reduceMotion) window.setTimeout(start, 650);
  }

  // Cursive typewriter in the headline: hand-types each audience word,
  // holds it, deletes it, and moves to the next.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setHeroWord(heroAudienceWords[0]);
      return;
    }
    let wordIndex = 0;
    let char = 0;
    let deleting = false;
    let timer = 0;
    const tick = () => {
      const word = heroAudienceWords[wordIndex];
      if (!deleting) {
        char += 1;
        setHeroWord(word.slice(0, char));
        if (char >= word.length) {
          deleting = true;
          timer = window.setTimeout(tick, 1800);
          return;
        }
        timer = window.setTimeout(tick, 78);
      } else {
        char -= 1;
        setHeroWord(word.slice(0, char));
        if (char <= 0) {
          deleting = false;
          wordIndex = (wordIndex + 1) % heroAudienceWords.length;
          timer = window.setTimeout(tick, 360);
        } else {
          timer = window.setTimeout(tick, 36);
        }
      }
    };
    timer = window.setTimeout(tick, 1000);
    return () => window.clearTimeout(timer);
  }, []);
  const tiltRef = useRef<HTMLDivElement | null>(null);

  // Subtle 3D tilt on the video box while the pointer moves over it.
  function onVideoTilt(event: React.MouseEvent<HTMLDivElement>) {
    const element = tiltRef.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = element.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    element.style.transform = `perspective(1200px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg)`;
  }

  function resetVideoTilt() {
    if (tiltRef.current) tiltRef.current.style.transform = "perspective(1200px)";
  }

  const heroRef = useRef<HTMLElement | null>(null);

  // Gentle parallax: background layers drift a few pixels with the pointer,
  // each at its own depth, smoothed by a transition on the layers.
  function onHeroParallax(event: React.MouseEvent<HTMLElement>) {
    const root = heroRef.current;
    if (
      !root ||
      !window.matchMedia("(pointer: fine)").matches ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) return;
    const rect = root.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    root.querySelectorAll<HTMLElement>("[data-depth]").forEach((layer) => {
      const depth = Number(layer.dataset.depth || 0);
      layer.style.transform = `translate3d(${(x * depth).toFixed(1)}px, ${(y * depth).toFixed(1)}px, 0)`;
    });
  }

  function resetHeroParallax() {
    heroRef.current?.querySelectorAll<HTMLElement>("[data-depth]").forEach((layer) => {
      layer.style.transform = "";
    });
  }

  return (
    <main className="app-aurora overflow-hidden text-neutral-800">
      <SiteHeader onWatchTour={watchTour} />

      <section
        ref={heroRef}
        onMouseMove={onHeroParallax}
        onMouseLeave={resetHeroParallax}
        className="landing-hero relative overflow-hidden px-6 pb-20 pt-28 text-center max-md:pt-24 max-sm:px-4 max-sm:pb-16 max-sm:pt-20"
      >
        <div className="landing-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div data-depth="16" className="pointer-events-none absolute -left-24 -top-28 size-80 transition-transform duration-500 ease-out will-change-transform sm:size-[26rem]" aria-hidden="true">
          <div className="aurora-blob inset-0 h-full w-full bg-[#8fae78]/50" />
        </div>
        <div data-depth="-24" className="pointer-events-none absolute -right-32 top-8 size-72 transition-transform duration-500 ease-out will-change-transform sm:size-96" aria-hidden="true">
          <div className="aurora-blob inset-0 h-full w-full bg-[#ef8556]/40" style={{ animationDelay: "2s" }} />
        </div>
        <div data-depth="10" className="pointer-events-none absolute -bottom-40 left-1/3 size-80 transition-transform duration-500 ease-out will-change-transform" aria-hidden="true">
          <div className="aurora-blob inset-0 h-full w-full bg-[#f6dfa0]/70" style={{ animationDelay: "4.5s" }} />
        </div>
        <div className="pointer-events-none absolute left-1/2 top-[44%] h-[560px] w-[560px] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 max-sm:h-[400px] max-sm:w-[400px]" aria-hidden="true">
          <div className="hero-orbit absolute inset-0 rounded-full border border-dashed border-[#8fae78]/30" />
          <div className="hero-orbit-reverse absolute inset-16 rounded-full border border-[#ef8556]/25 max-sm:inset-12" />
          <div className="hero-orbit absolute inset-32 rounded-full border border-dashed border-[#c99835]/20 max-sm:inset-20" style={{ animationDuration: "80s" }} />
        </div>
        <span data-depth="34" className="pointer-events-none absolute left-[10%] top-[30%] hidden transition-transform duration-500 ease-out will-change-transform sm:block" aria-hidden="true">
          <span className="float-slow block size-2 rounded-full bg-[#74965f]/70" />
        </span>
        <span data-depth="-38" className="pointer-events-none absolute right-[12%] top-[24%] hidden transition-transform duration-500 ease-out will-change-transform sm:block" aria-hidden="true">
          <span className="float-slow block size-2.5 rounded-full bg-[#ef8556]/60" style={{ animationDelay: "1.2s" }} />
        </span>
        <span data-depth="26" className="pointer-events-none absolute bottom-[22%] left-[16%] hidden transition-transform duration-500 ease-out will-change-transform sm:block" aria-hidden="true">
          <span className="float-slow block size-1.5 rounded-full bg-[#c99835]/70" style={{ animationDelay: "2.1s" }} />
        </span>
        <span data-depth="-30" className="pointer-events-none absolute bottom-[30%] right-[18%] hidden transition-transform duration-500 ease-out will-change-transform sm:block" aria-hidden="true">
          <span className="float-slow block size-2 rounded-full bg-neutral-400/50" style={{ animationDelay: "0.7s" }} />
        </span>
        <div className="relative mx-auto max-w-6xl">
          <h1 className="animate-rise mx-auto max-w-6xl font-display text-[clamp(2rem,6vw,4.5rem)] font-medium leading-[1.05] tracking-[-.05em]">
            Find companies worth knowing.<br className="max-sm:hidden" />
            <span className="block min-h-[2.12em] sm:min-h-[1.06em]">
              Reach the{" "}
              <span
                className="relative inline-block -rotate-2 whitespace-nowrap text-left align-baseline"
                style={{ minWidth: "2.8em" }}
                aria-hidden="true"
              >
                <span className="font-script text-[1.22em] font-semibold leading-none text-[#9f4321]">
                  {heroWord || "\u00A0"}
                </span>
                <span className="type-cursor" />
              </span>
              <span className="sr-only">leaders</span> who matter.
            </span>
          </h1>
          <p className="animate-rise-delayed mx-auto mt-6 max-w-[600px] text-[16px] leading-[1.8] text-neutral-600 max-sm:mt-5 max-sm:text-[15px] max-sm:leading-7">
            Upload your resume, describe the companies you want, and review sourced matches. On Starter and Pro, reach the decision-makers with a personalized email, resume attached, and an automatic follow-up.
          </p>
          <div className="animate-rise-delayed mt-8 flex flex-wrap items-center justify-center gap-3 max-sm:flex-col max-sm:items-stretch">
            <button type="button" onClick={() => navigate("/signup")} className="btn-primary w-full justify-center sm:w-auto">
              Get started
            </button>
            <button type="button" onClick={watchTour} className="btn-ghost group w-full justify-center sm:w-auto">
              <span className="grid size-6 place-items-center rounded-full bg-[#3f5b36] text-white transition group-hover:scale-110">
                <Play size={10} fill="currentColor" strokeWidth={0} />
              </span>
              Watch how it works
            </button>
          </div>
          <p className="animate-rise-delayed mx-auto mt-4 max-w-[580px] text-xs leading-5 text-neutral-500">
            Free includes 3 company searches a month. Starter and Pro unlock verified work emails, sending, and automatic follow-ups.
          </p>
        </div>
      </section>

      <section id="preview" data-reveal className="px-6 pb-24 max-sm:px-4 max-sm:pb-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="mb-7 text-center font-display text-2xl font-semibold tracking-[-.04em] max-sm:text-xl">See it in action</h2>
          <div className="relative mx-auto max-w-5xl" data-reveal>
            <div className="pointer-events-none absolute -inset-8 sm:-inset-12" aria-hidden="true">
              <div className="aurora-blob -left-6 top-2 size-56 bg-[#8fae78]/55 sm:size-72" />
              <div className="aurora-blob -right-8 top-1/3 size-64 bg-[#ef8556]/45 sm:size-80" style={{ animationDelay: "2.5s" }} />
              <div className="aurora-blob bottom-[-12%] left-1/3 size-56 bg-[#f6dfa0]/70" style={{ animationDelay: "5s" }} />
            </div>
            <div className="video-halo absolute -inset-1.5 rounded-[30px]" aria-hidden="true" />
            <div
              ref={tiltRef}
              onMouseMove={onVideoTilt}
              onMouseLeave={resetVideoTilt}
              className="relative transition-transform duration-300 ease-out will-change-transform"
            >
              <TourVideo
                src="/videos/applyemail-tour.mp4"
                poster="/videos/applyemail-tour-poster.png"
                videoRef={tourVideoRef}
              />
            </div>
            <div className="float-slow absolute -left-10 top-10 z-10 hidden items-center gap-2 rounded-full border border-white/70 bg-white/85 py-2 pl-3 pr-3.5 text-xs font-semibold text-neutral-800 shadow-xl backdrop-blur lg:flex" aria-hidden="true">
              <span className="relative flex size-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#74965f] opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-[#4f6e44]" />
              </span>
              <Glyph icon={Sparkles} size={13} /> Live company research
            </div>
            <div className="float-slow absolute -right-8 bottom-16 z-10 hidden items-center gap-2 rounded-full border border-white/70 bg-white/85 py-2 pl-3 pr-3.5 text-xs font-semibold text-neutral-800 shadow-xl backdrop-blur lg:flex" style={{ animationDelay: "1.4s" }} aria-hidden="true">
              <Glyph icon={Send} size={13} /> People, email, follow-up
            </div>
          </div>
          <p className="mt-7 text-center text-[13px] leading-6 text-neutral-500">
            From your brief to a grounded, sourced shortlist.
          </p>
        </div>
      </section>

      <section id="features" data-reveal className="border-y border-white/70 bg-white/55 px-6 py-20 backdrop-blur-sm max-sm:px-4 max-sm:py-14">
        <div className="mx-auto max-w-6xl">
          <div className="mb-9 max-w-xl">
            <h2 className="font-display text-3xl font-semibold tracking-[-.055em] max-sm:text-2xl">From your experience to an evidence-backed shortlist.</h2>
          </div>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <div data-reveal className="h-full">
            <FeatureCard
              icon={FileText}
              title="Add your experience"
              description="Upload your resume, review the extracted profile, and describe the companies you want to find."
            />
            </div>
            <div data-reveal style={{ "--reveal-delay": "90ms" } as React.CSSProperties} className="h-full">
            <FeatureCard
              icon={Search}
              title="Review sourced matches"
              description="Explore company details, fit explanations, and links to the public sources behind each result."
            />
            </div>
            <div data-reveal style={{ "--reveal-delay": "180ms" } as React.CSSProperties} className="h-full">
            <FeatureCard
              icon={Users}
              title="Find people and send"
              description="Open a match to discover senior decision-makers from public sources. Starter and Pro add verified work emails, sending with your resume attached, and automatic follow-ups."
            />
            </div>
          </div>
        </div>
      </section>

      <section className="px-6 py-20 max-sm:px-4 max-sm:py-14">
        <div data-reveal className="relative mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 overflow-hidden rounded-3xl border border-white/10 bg-[#0f0e0a] px-9 py-10 text-white shadow-[0_30px_80px_-50px_rgba(17,16,9,.85)] md:flex-row max-sm:items-start max-sm:px-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#8fae78]/70" aria-hidden="true" />
          <div className="pointer-events-none absolute -right-10 -bottom-16 size-56 rounded-full border border-white/10" aria-hidden="true" />
          <div className="pointer-events-none absolute -right-24 -top-24 size-64 rounded-full border border-[#8fae78]/25" aria-hidden="true" />
          <div className="relative">
            <h2 className="font-display text-2xl font-semibold tracking-[-.045em]">Find companies worth a closer look.</h2>
          </div>
          <a href="/signup" onClick={(event) => { event.preventDefault(); navigate("/signup"); }} className="btn-primary relative w-full justify-center !border-white/25 !bg-none !bg-white !text-[#0f0e0a] shadow-lg shadow-black/20 hover:!bg-[#f6dfa0] sm:w-auto">
            Create an account
          </a>
        </div>
      </section>

      <footer className="border-t border-[#e8e1d4] bg-white/70 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-6 py-4 max-sm:justify-center max-sm:px-4">
          <a className="inline-flex shrink-0 items-center gap-2" href="/" aria-label="ApplyEmail home">
            <LogoMark size={24} />
            <Wordmark className="text-[15px]" />
          </a>
          <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-[13px] font-medium text-neutral-500">
            <a href="#preview" className="transition hover:text-neutral-900 hover:underline hover:decoration-[#8fae78] hover:underline-offset-4">How it works</a>
            <a href="#features" className="transition hover:text-neutral-900 hover:underline hover:decoration-[#8fae78] hover:underline-offset-4">Features</a>
            <button type="button" onClick={watchTour} className="transition hover:text-neutral-900 hover:underline hover:decoration-[#8fae78] hover:underline-offset-4">
              Product tour
            </button>
            <button type="button" onClick={() => navigate("/signup")} className="font-semibold text-neutral-800 transition hover:text-[#9f4321] hover:underline hover:decoration-[#8fae78] hover:underline-offset-4">
              Get started
            </button>
          </nav>
          <span className="text-[12px] text-neutral-400 max-sm:order-3 max-sm:w-full max-sm:text-center">© 2026 ApplyEmail</span>
        </div>
      </footer>

    </main>
  );
}
