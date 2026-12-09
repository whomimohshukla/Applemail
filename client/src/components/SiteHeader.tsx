import { useEffect, useRef, useState } from "react";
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

/**
 * One tab implementation shared by desktop and mobile. Keeps active-state
 * logic in exactly one place instead of duplicating it per breakpoint.
 */
function WorkspaceTabs({
  currentPath,
  onSelect,
  mobile = false
}: {
  currentPath: string;
  onSelect: (path: string) => void;
  mobile?: boolean;
}) {
  return (
    <>
      {workspaceNav.map((item, index) => {
        const active = item.match(currentPath);
        return (
          <button
            key={item.path}
            type="button"
            onClick={() => onSelect(item.path)}
            aria-current={active ? "page" : undefined}
            className={
              mobile
                ? `mobile-nav-link text-left ${active ? "mobile-nav-link-active" : ""}`
                : `nav-tab ${active ? "nav-tab-active" : ""}`
            }
            style={mobile ? { animationDelay: `${40 + index * 40}ms` } : undefined}
          >
            {item.label}
          </button>
        );
      })}
    </>
  );
}

export function SiteHeader({ signedIn = false }: { signedIn?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [elevated, setElevated] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const currentPath = window.location.pathname;

  function askAva() {
    setMenuOpen(false);
    setMobileOpen(false);
    window.dispatchEvent(new CustomEvent("applyemail:open-chat"));
  }

  // Floating bar: keep the surface lifted and drive the tiny sage scroll cue.
  // Updates run directly on scroll (not via rAF) so the cue keeps working when
  // a tab is backgrounded and frames are throttled.
  useEffect(() => {
    const element = headerRef.current;
    if (!element) return;
    let lastElevated = false;
    const update = () => {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const y = window.scrollY || doc.scrollTop || 0;
      const progress = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      element.style.setProperty("--nav-progress", progress.toFixed(4));
      const next = y > 10;
      if (next !== lastElevated) {
        lastElevated = next;
        setElevated(next);
      }
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    document.addEventListener("visibilitychange", update);
    // Fallback for environments that throttle/drop scroll events (background
    // tabs, embedded views). Cheap enough to run a few times a second.
    const interval = window.setInterval(update, 200);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  // Close menus on Escape, outside click, and route change.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      setMobileOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    setMobileOpen(false);
  }, [currentPath]);

  const closeMenus = () => {
    setMenuOpen(false);
    setMobileOpen(false);
  };

  return (
    <>
      <header
        ref={headerRef}
        className={`nav-shell sticky top-2 z-40 mx-auto w-[calc(100%-0.75rem)] max-w-6xl sm:top-3 sm:w-[calc(100%-2rem)] ${
          elevated ? "nav-shell-elevated" : ""
        }`}
      >
        <div className="relative mx-auto flex h-16 items-center justify-between gap-3 px-3.5 sm:px-4 max-sm:h-[58px]">
          <button
            type="button"
            onClick={() => appNavigate(signedIn ? "/workspace" : "/")}
            className="group inline-flex shrink-0 items-center gap-2.5 rounded-full pr-1 font-sans text-[17px] font-semibold tracking-[-.045em] text-neutral-900 transition hover:opacity-95"
            aria-label="ApplyEmail home"
          >
            <LogoMark size={32} className="transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105" />
            <Wordmark />
          </button>

          {!signedIn && (
            <>
              <nav className="nav-tabs absolute left-1/2 -translate-x-1/2 max-md:hidden" aria-label="Main navigation">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuOpen((open) => !open)}
                    aria-expanded={menuOpen}
                    className={`nav-tab ${menuOpen ? "nav-tab-open" : ""}`}
                  >
                    Product
                    <svg className={`transition-transform duration-200 ${menuOpen ? "rotate-180" : ""}`} width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                  {menuOpen && (
                    <div className="nav-pop absolute left-0 top-[calc(100%+12px)] w-[340px] p-1.5">
                      {productLinks.map((link) => (
                        <a
                          key={link.title}
                          href={link.href}
                          onClick={closeMenus}
                          className="flex items-start gap-3 rounded-xl px-3 py-2.5 transition hover:bg-[#f3f5ec]"
                        >
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#eef1e6] text-[#4f5f3c] ring-1 ring-inset ring-white">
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
                        onClick={() => { closeMenus(); setTourOpen(true); }}
                        className="flex w-full items-center justify-between gap-3 rounded-xl bg-[#1a1813] px-3 py-2.5 text-left text-white shadow-sm transition hover:-translate-y-0.5"
                      >
                        <span>
                          <span className="block text-[13px] font-semibold">Product tour</span>
                          <span className="mt-0.5 block text-[11px] text-white/70">See the five steps in action</span>
                        </span>
                        <ArrowUpRight />
                      </button>
                      <button
                        type="button"
                        onClick={askAva}
                        className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-neutral-600 transition hover:bg-[#f3f5ec] hover:text-neutral-900"
                      >
                        <span className="size-1.5 rounded-full bg-[#6d8850]" />
                        Ask Ava, the guide
                      </button>
                    </div>
                  )}
                </div>
                <a className="nav-tab" href="#preview">How it works</a>
                <a className="nav-tab" href="#features">Why ApplyEmail</a>
              </nav>
              <div className="flex items-center gap-1.5">
                <button type="button" className="nav-tab max-sm:hidden" onClick={() => appNavigate("/login")}>Sign in</button>
                <button type="button" onClick={() => appNavigate("/signup")} className="nav-cta max-sm:hidden">
                  Get started <ArrowUpRight />
                </button>
                <button
                  type="button"
                  aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
                  aria-expanded={mobileOpen}
                  onClick={() => setMobileOpen((open) => !open)}
                  className="nav-menu-btn max-md:inline-flex"
                >
                  <svg className="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <path className={`menu-stroke ${mobileOpen ? "menu-stroke-top-open" : ""}`} d="M3 6h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    <path className={`menu-stroke ${mobileOpen ? "menu-stroke-bottom-open" : ""}`} d="M3 14h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              {mobileOpen && (
                <nav className="mobile-nav nav-pop absolute right-0 top-[calc(100%+12px)] grid w-[min(20rem,calc(100vw-1.5rem))] gap-1 p-2 md:hidden" aria-label="Mobile navigation">
                  <a onClick={closeMenus} className="mobile-nav-link" style={{ animationDelay: "40ms" }} href="#preview">How it works</a>
                  <a onClick={closeMenus} className="mobile-nav-link" style={{ animationDelay: "90ms" }} href="#features">Why ApplyEmail</a>
                  <button type="button" onClick={() => { closeMenus(); setTourOpen(true); }} className="mobile-nav-link text-left" style={{ animationDelay: "120ms" }}>Product tour</button>
                  <button type="button" onClick={askAva} className="mobile-nav-link text-left" style={{ animationDelay: "150ms" }}>Ask Ava</button>
                  <button type="button" onClick={() => { closeMenus(); appNavigate("/login"); }} className="mobile-nav-link text-left" style={{ animationDelay: "180ms" }}>Sign in</button>
                  <button type="button" onClick={() => { closeMenus(); appNavigate("/signup"); }} className="mobile-nav-link text-left" style={{ animationDelay: "220ms" }}>Get started</button>
                </nav>
              )}
            </>
          )}

          {signedIn && (
            <>
              <nav className="nav-tabs absolute left-1/2 -translate-x-1/2 max-md:hidden" aria-label="Workspace navigation">
                <WorkspaceTabs currentPath={currentPath} onSelect={appNavigate} />
              </nav>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={askAva} className="nav-icon-btn max-lg:hidden" aria-label="Ask Ava">
                  <span className="size-1.5 rounded-full bg-[#6d8850]" />
                  Ask Ava
                </button>
                <button
                  type="button"
                  onClick={() => appNavigate("/workspace")}
                  className="nav-cta max-md:hidden"
                >
                  New search <ArrowUpRight />
                </button>
                <button
                  type="button"
                  aria-label={menuOpen ? "Close account menu" : "Open account menu"}
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((open) => !open)}
                  className={`nav-avatar max-md:hidden ${menuOpen ? "nav-avatar-open" : ""}`}
                >
                  a
                </button>
              </div>
              {menuOpen && (
                <div className="nav-pop absolute right-0 top-[calc(100%+12px)] w-[240px] p-1.5" aria-label="Account menu">
                  <button type="button" onClick={() => { closeMenus(); appNavigate("/settings"); }} className="nav-menu-link">
                    Settings
                  </button>
                  <button type="button" onClick={() => { closeMenus(); setTourOpen(true); }} className="nav-menu-link">
                    Product tour
                  </button>
                  <div className="my-1 h-px bg-neutral-100" />
                  <button type="button" onClick={askAva} className="nav-menu-link">
                    <span className="size-1.5 rounded-full bg-[#6d8850]" /> Ask Ava
                  </button>
                </div>
              )}
              <button
                type="button"
                aria-label={mobileOpen ? "Close workspace navigation" : "Open workspace navigation"}
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((open) => !open)}
                className="nav-menu-btn max-md:inline-flex"
              >
                <svg className="size-[18px]" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
              {mobileOpen && (
                <nav className="mobile-nav nav-pop absolute right-0 top-[calc(100%+12px)] grid w-[min(20rem,calc(100vw-1.5rem))] gap-1 p-2 md:hidden" aria-label="Workspace navigation">
                  <WorkspaceTabs currentPath={currentPath} onSelect={appNavigate} mobile />
                  <div className="my-1 h-px bg-neutral-100" />
                  <button type="button" onClick={() => { closeMenus(); appNavigate("/settings"); }} className="mobile-nav-link text-left" style={{ animationDelay: `${40 + workspaceNav.length * 40}ms` }}>Settings</button>
                  <button type="button" onClick={askAva} className="mobile-nav-link text-left" style={{ animationDelay: `${80 + workspaceNav.length * 40}ms` }}>Ask Ava</button>
                </nav>
              )}
            </>
          )}
        </div>
        <span className="nav-progress" aria-hidden="true"><span /></span>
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
