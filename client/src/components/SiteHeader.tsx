import { useState } from "react";
import { ArrowUpRight } from "./Icons.js";

export function SiteHeader({ signedIn = false }: { signedIn?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const currentPath = window.location.pathname;

  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200/80 bg-[#faf9f7]/90 backdrop-blur-xl">
      <div className="relative mx-auto flex h-[72px] max-w-6xl items-center justify-between px-6 max-sm:h-[64px] max-sm:px-4">
        <a className="inline-flex items-center gap-2.5 rounded-lg font-sans text-[17px] font-semibold tracking-[-.045em] text-neutral-800" href="/" aria-label="AppleMail home">
          <span className="grid size-8 place-items-center rounded-[9px] bg-neutral-800 font-accent text-[22px] italic text-white">a</span>
          applemail
        </a>
        {!signedIn && (
          <>
            <nav className="absolute left-1/2 flex -translate-x-1/2 items-center gap-8 max-md:hidden" aria-label="Main navigation">
              <a className="nav-link" href="#preview">How it works</a>
              <a className="nav-link" href="#features">Why AppleMail</a>
            </nav>
            <div className="flex items-center gap-2">
              <a className="nav-link max-sm:hidden" href="/login">Sign in</a>
              <a className="inline-flex items-center gap-2 rounded-lg bg-neutral-800 px-4 py-2.5 text-xs font-medium text-white transition hover:bg-neutral-700 max-sm:hidden" href="/signup">
                Get started <ArrowUpRight />
              </a>
              <button
                type="button"
                aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
                className="hidden size-10 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 max-md:inline-flex"
              >
                <span className="sr-only">{menuOpen ? "Close menu" : "Open menu"}</span>
                <svg className="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path className={`menu-stroke ${menuOpen ? "menu-stroke-top-open" : ""}`} d="M3 6h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  <path className={`menu-stroke ${menuOpen ? "menu-stroke-bottom-open" : ""}`} d="M3 14h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            {menuOpen && (
              <nav className="mobile-nav absolute right-0 top-[calc(100%+8px)] grid w-[min(20rem,calc(100vw-2rem))] gap-1 rounded-xl border border-neutral-200 bg-white p-2 shadow-xl md:hidden" aria-label="Mobile navigation">
                <a onClick={() => setMenuOpen(false)} className="mobile-nav-link" style={{ animationDelay: "40ms" }} href="#preview">How it works</a>
                <a onClick={() => setMenuOpen(false)} className="mobile-nav-link" style={{ animationDelay: "90ms" }} href="#features">Why AppleMail</a>
                <a onClick={() => setMenuOpen(false)} className="mobile-nav-link" style={{ animationDelay: "140ms" }} href="/login">Sign in</a>
                <a onClick={() => setMenuOpen(false)} className="mobile-nav-link" style={{ animationDelay: "190ms" }} href="/signup">Get started</a>
              </nav>
            )}
          </>
        )}
        {signedIn && (
          <>
            <nav className="flex items-center gap-1 max-sm:hidden" aria-label="Workspace navigation">
              <a className={`rounded-lg px-3 py-2 text-xs font-medium transition ${currentPath === "/workspace" ? "bg-neutral-100 text-neutral-900" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"}`} href="/workspace" aria-current={currentPath === "/workspace" ? "page" : undefined}>Research</a>
              <a className={`rounded-lg px-3 py-2 text-xs font-medium transition ${currentPath === "/companies" ? "bg-neutral-100 text-neutral-900" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"}`} href="/companies" aria-current={currentPath === "/companies" ? "page" : undefined}>Companies &amp; outreach</a>
              <a className={`rounded-lg px-3 py-2 text-xs font-medium transition ${currentPath === "/settings" ? "bg-neutral-100 text-neutral-900" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"}`} href="/settings" aria-current={currentPath === "/settings" ? "page" : undefined}>Settings</a>
            </nav>
            <button
              type="button"
              aria-label={menuOpen ? "Close workspace navigation" : "Open workspace navigation"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="hidden size-10 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition hover:bg-neutral-50 max-sm:inline-flex"
            >
              <span className="sr-only">{menuOpen ? "Close workspace menu" : "Open workspace menu"}</span>
              <svg className="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
            {menuOpen && (
              <nav className="mobile-nav absolute right-0 top-[calc(100%+8px)] grid w-[min(20rem,calc(100vw-2rem))] gap-1 rounded-xl border border-neutral-200 bg-white p-2 shadow-xl sm:hidden" aria-label="Workspace navigation">
                <a onClick={() => setMenuOpen(false)} className="mobile-nav-link" href="/workspace" aria-current={currentPath === "/workspace" ? "page" : undefined}>Research</a>
                <a onClick={() => setMenuOpen(false)} className="mobile-nav-link" href="/companies" aria-current={currentPath === "/companies" ? "page" : undefined}>Companies &amp; outreach</a>
                <a onClick={() => setMenuOpen(false)} className="mobile-nav-link" href="/settings" aria-current={currentPath === "/settings" ? "page" : undefined}>Settings</a>
              </nav>
            )}
          </>
        )}
      </div>
    </header>
  );
}
