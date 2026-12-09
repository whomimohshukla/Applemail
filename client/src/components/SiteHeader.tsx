import { useState } from "react";
import { ArrowUpRight } from "./Icons.js";
import { LogoMark, Wordmark } from "./Logo.js";
import { FlowShowcase } from "./FlowShowcase.js";

type NavItem = { label: string; path: string; match: (path: string) => boolean };

const workspaceNav: NavItem[] = [
  { label: "Research", path: "/workspace", match: (path) => path === "/workspace" },
  { label: "Companies", path: "/companies", match: (path) => path === "/companies" },
  { label: "Campaigns", path: "/campaigns", match: (path) => path.startsWith("/campaigns") },
  { label: "Contacts", path: "/contacts", match: (path) => path === "/contacts" },
  { label: "Billing", path: "/billing", match: (path) => path === "/billing" }
];

function appNavigate(path: string) {
  const navigate = (window as unknown as { appNavigate?: (path: string) => void }).appNavigate;
  if (navigate) {
    navigate(path);
  } else {
    window.location.href = path;
  }
}

const productLinks = [
  { title: "How it works", body: "Resume → research → people → email → follow-up.", href: "#preview", icon: "M4 12h16M12 4v16" },
  { title: "Why ApplyEmail", body: "Evidence-backed matches and personal emails.", href: "#features", icon: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.3l6.1-.7L12 3Z" }
];

export function SiteHeader({ signedIn = false }: { signedIn?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const currentPath = window.location.pathname;

  function askAva() {
    setMenuOpen(false);
    setMobileOpen(false);
    window.dispatchEvent(new CustomEvent("applemail:open-chat"));
  }

  return (
    <>
      <header className="nav-shell sticky top-0 z-30">
        <div className="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-6 max-sm:h-[60px] max-sm:px-4">
          <button
            type="button"
            onClick={() => appNavigate(signedIn ? "/workspace" : "/")}
            className="group inline-flex items-center gap-2.5 rounded-lg font-sans text-[17px] font-semibold tracking-[-.045em] text-neutral-900 transition hover:opacity-90"
            aria-label="ApplyEmail home"
          >
            <LogoMark size={32} className="transition-transform duration-200 group-hover:-rotate-3 group-hover:scale-105" />
            <Wordmark />
          </button>

          {!signedIn && (
            <>
              <nav className="absolute left-1/2 flex -translate-x-1/2 items-center gap-1 max-md:hidden" aria-label="Main navigation">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuOpen((open) => !open)}
                    aria-expanded={menuOpen}
                    className={`nav-item ${menuOpen ? "bg-neutral-100 text-neutral-900" : ""}`}
                  >
                    Product
                    <svg className={`transition-transform ${menuOpen ? "rotate-180" : ""}`} width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                  {menuOpen && (
                    <div className="nav-pop absolute left-0 top-[calc(100%+8px)] w-[340px] p-1.5">
                      {productLinks.map((link) => (
                        <a
                          key={link.title}
                          href={link.href}
                          onClick={() => setMenuOpen(false)}
                          className="flex items-start gap-3 rounded-xl px-3 py-2.5 transition hover:bg-sky-50"
                        >
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-100 text-sky-700 ring-1 ring-inset ring-white">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d={link.icon} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                          </span>
                          <span>
                            <span className="block text-[13px] font-semibold text-neutral-900">{link.title}</span>
                            <span className="mt-0.5 block text-[11px] leading-4 text-neutral-500">{link.body}</span>
                          </span>
                        </a>
                      ))}
                      <div className="my-1 h-px bg-neutral-100" />
                      <button
                        type="button"
                        onClick={() => { setMenuOpen(false); setTourOpen(true); }}
                        className="flex w-full items-center justify-between gap-3 rounded-xl bg-indigo-700 px-3 py-2.5 text-left text-white shadow-sm shadow-indigo-900/20 transition hover:brightness-105"
                      >
                        <span>
                          <span className="block text-[13px] font-semibold">Product tour</span>
                          <span className="mt-0.5 block text-[11px] text-white/75">See the five steps in action</span>
                        </span>
                        <ArrowUpRight />
                      </button>
                      <button
                        type="button"
                        onClick={askAva}
                        className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-neutral-600 transition hover:bg-neutral-50 hover:text-neutral-900"
                      >
                        <span className="size-1.5 rounded-full bg-emerald-500" />
                        Ask Ava, the guide
                      </button>
                    </div>
                  )}
                </div>
                <a className="nav-item" href="#preview">How it works</a>
                <a className="nav-item" href="#features">Why ApplyEmail</a>
              </nav>
              <div className="flex items-center gap-2">
                <button type="button" className="nav-item max-sm:hidden" onClick={() => appNavigate("/login")}>Sign in</button>
                <button type="button" onClick={() => appNavigate("/signup")} className="nav-cta max-sm:hidden">
                  Get started <ArrowUpRight />
                </button>
                <button
                  type="button"
                  aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
                  aria-expanded={mobileOpen}
                  onClick={() => setMobileOpen((open) => !open)}
                  className="hidden size-9 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition hover:border-sky-300 hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 max-md:inline-flex"
                >
                  <svg className="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path className={`menu-stroke ${mobileOpen ? "menu-stroke-top-open" : ""}`} d="M3 6h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    <path className={`menu-stroke ${mobileOpen ? "menu-stroke-bottom-open" : ""}`} d="M3 14h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              {mobileOpen && (
                <nav className="mobile-nav nav-pop absolute right-0 top-[calc(100%+8px)] grid w-[min(20rem,calc(100vw-2rem))] gap-1 p-1.5 md:hidden" aria-label="Mobile navigation">
                  <a onClick={() => setMobileOpen(false)} className="mobile-nav-link" style={{ animationDelay: "40ms" }} href="#preview">How it works</a>
                  <a onClick={() => setMobileOpen(false)} className="mobile-nav-link" style={{ animationDelay: "90ms" }} href="#features">Why ApplyEmail</a>
                  <button type="button" onClick={() => { setMobileOpen(false); setTourOpen(true); }} className="mobile-nav-link text-left" style={{ animationDelay: "120ms" }}>Product tour</button>
                  <button type="button" onClick={askAva} className="mobile-nav-link text-left" style={{ animationDelay: "150ms" }}>Ask Ava</button>
                  <button type="button" onClick={() => { setMobileOpen(false); appNavigate("/login"); }} className="mobile-nav-link text-left" style={{ animationDelay: "180ms" }}>Sign in</button>
                  <button type="button" onClick={() => { setMobileOpen(false); appNavigate("/signup"); }} className="mobile-nav-link text-left" style={{ animationDelay: "220ms" }}>Get started</button>
                </nav>
              )}
            </>
          )}

          {signedIn && (
            <>
              <nav className="flex items-center gap-0.5 max-sm:hidden" aria-label="Workspace navigation">
                {workspaceNav.map((item) => {
                  const active = item.match(currentPath);
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => appNavigate(item.path)}
                      aria-current={active ? "page" : undefined}
                      className={`nav-item ${active ? "nav-item-active" : ""}`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </nav>
              <div className="flex items-center gap-2">
                <button type="button" onClick={askAva} className="nav-item max-md:hidden">
                  <span className="size-1.5 rounded-full bg-emerald-500" /> Ask Ava
                </button>
                <button type="button" onClick={() => setTourOpen(true)} className="nav-item max-lg:hidden">
                  Product tour
                </button>
                <button
                  type="button"
                  onClick={() => appNavigate("/workspace")}
                  className="nav-cta max-sm:hidden"
                >
                  New search <ArrowUpRight />
                </button>
                <button
                  type="button"
                  aria-label={menuOpen ? "Close workspace menu" : "Open workspace menu"}
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((open) => !open)}
                  className="relative grid size-8 place-items-center rounded-full bg-neutral-900 text-[13px] font-semibold lowercase text-white shadow-sm ring-1 ring-teal-400/40 transition hover:scale-105"
                >
                  a
                </button>
              </div>
              {menuOpen && (
                <div className="nav-pop absolute right-0 top-[calc(100%+8px)] w-[260px] p-1.5 max-sm:right-0" aria-label="Account menu">
                  <p className="px-3 pb-1 pt-1.5 text-[10px] font-semibold tracking-[.12em] text-slate-400">WORKSPACE</p>
                  {workspaceNav.map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => { setMenuOpen(false); appNavigate(item.path); }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-medium transition ${
                        item.match(currentPath) ? "bg-sky-50 text-sky-700" : "text-neutral-600 hover:bg-neutral-50"
                      }`}
                    >
                      {item.label}
                      {item.match(currentPath) && <span className="size-1.5 rounded-full bg-sky-500" />}
                    </button>
                  ))}
                  <div className="my-1 h-px bg-neutral-100" />
                  <button type="button" onClick={() => { setMenuOpen(false); appNavigate("/settings"); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-neutral-600 transition hover:bg-neutral-50">
                    Settings
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); setTourOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-neutral-600 transition hover:bg-neutral-50">
                    Product tour
                  </button>
                  <button type="button" onClick={askAva} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-neutral-600 transition hover:bg-neutral-50">
                    <span className="size-1.5 rounded-full bg-emerald-500" /> Ask Ava
                  </button>
                </div>
              )}
              <button
                type="button"
                aria-label={mobileOpen ? "Close workspace navigation" : "Open workspace navigation"}
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((open) => !open)}
                className="hidden size-9 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 transition hover:border-sky-300 hover:bg-sky-50 max-sm:inline-flex"
              >
                <svg className="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
              {mobileOpen && (
                <nav className="mobile-nav nav-pop absolute right-0 top-[calc(100%+8px)] grid w-[min(20rem,calc(100vw-2rem))] gap-1 p-1.5 sm:hidden" aria-label="Workspace navigation">
                  {workspaceNav.map((item, index) => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => { setMobileOpen(false); appNavigate(item.path); }}
                      aria-current={item.match(currentPath) ? "page" : undefined}
                      className={`mobile-nav-link text-left ${item.match(currentPath) ? "bg-sky-50 font-semibold text-sky-700" : ""}`}
                      style={{ animationDelay: `${40 + index * 40}ms` }}
                    >
                      {item.label}
                    </button>
                  ))}
                  <button type="button" onClick={() => { setMobileOpen(false); appNavigate("/settings"); }} className="mobile-nav-link text-left" style={{ animationDelay: `${40 + workspaceNav.length * 40}ms` }}>Settings</button>
                  <button type="button" onClick={askAva} className="mobile-nav-link text-left" style={{ animationDelay: `${80 + workspaceNav.length * 40}ms` }}>Ask Ava</button>
                </nav>
              )}
            </>
          )}
        </div>
      </header>

      <FlowShowcase
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        eyebrow="PRODUCT TOUR"
        title="A guided look at ApplyEmail"
        subtitle="Five connected steps — no spreadsheets, no copy-paste, no forgotten follow-ups."
        onContinue={() => {
          setTourOpen(false);
          appNavigate(signedIn ? "/workspace" : "/signup");
        }}
        continueLabel={signedIn ? "Start a search" : "Get started"}
      />
    </>
  );
}
