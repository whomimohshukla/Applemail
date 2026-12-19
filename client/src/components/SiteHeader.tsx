import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  CreditCard,
  LogOut,
  Menu,
  Play,
  Settings,
  User,
  X
} from "lucide-react";
import { LogoMark, Wordmark } from "./Logo.js";
import { UserAvatar } from "./UserAvatar.js";
import { FlowShowcase } from "./FlowShowcase.js";
import { request } from "../lib/api.js";

type NavItem = { label: string; path: string; match: (path: string) => boolean };
type HeaderUser = { id: string; name: string; email: string };

/**
 * Signed-in bar stays minimal on purpose: the four workspace destinations.
 * Billing lives in the profile menu (it's an account setting, not a workspace),
 * and there is no second "New search" button duplicating Research / the logo.
 */
const workspaceNav: NavItem[] = [
  { label: "Research", path: "/workspace", match: (path) => path === "/workspace" || path === "/" },
  { label: "Quick send", path: "/quick-send", match: (path) => path === "/quick-send" },
  { label: "Companies", path: "/companies", match: (path) => path === "/companies" },
  { label: "Campaigns", path: "/campaigns", match: (path) => path.startsWith("/campaigns") },
  { label: "Sent", path: "/sent", match: (path) => path === "/sent" },
  { label: "Contacts", path: "/contacts", match: (path) => path === "/contacts" }
];

function appNavigate(path: string) {
  const navigate = (window as unknown as { appNavigate?: (path: string) => void }).appNavigate;
  if (navigate) {
    navigate(path);
  } else {
    window.location.href = path;
  }
}

/**
 * The header mounts once per page, so cache the profile lookup at module
 * level: navigating between workspace pages doesn't refetch /auth/me.
 */
let cachedUser: HeaderUser | null | undefined;
let pendingUser: Promise<HeaderUser | null> | null = null;

function loadHeaderUser(): Promise<HeaderUser | null> {
  if (cachedUser !== undefined) return Promise.resolve(cachedUser);
  pendingUser ??= (async () => {
    try {
      const result = await request<{ user: HeaderUser }>("/auth/me");
      cachedUser = { id: result.user.id, name: result.user.name, email: result.user.email };
      return cachedUser;
    } catch {
      // Do not cache a transient failure (rate limit, network blip) — the
      // next page mount should try again instead of showing a blank avatar.
      return null;
    } finally {
      pendingUser = null;
    }
  })();
  return pendingUser;
}

function initialsOf(user: HeaderUser | null) {
  const source = user?.name?.trim() || user?.email?.trim() || "";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * One slim bar for both states.
 * - Public: How it works · Why ApplyEmail · Product tour | Sign in · Get started
 * - Signed in: Research · Companies · Campaigns · Contacts | avatar menu
 * No link is repeated anywhere else in the bar. Ask Ava lives only in the
 * floating chat launcher, so it isn't duplicated here three times anymore.
 */
export function SiteHeader({ signedIn = false, onWatchTour }: { signedIn?: boolean; onWatchTour?: () => void }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [elevated, setElevated] = useState(false);
  const [user, setUser] = useState<HeaderUser | null>(cachedUser ?? null);
  const [signingOut, setSigningOut] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const profileButtonRef = useRef<HTMLButtonElement | null>(null);
  const currentPath = window.location.pathname;

  // Scroll: a single passive, rAF-throttled listener that only flips the
  // bar's border/shadow once past 8px. No progress bar, no polling interval.
  useEffect(() => {
    let ticking = false;
    const update = () => {
      ticking = false;
      setElevated(window.scrollY > 8);
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Real identity for the avatar/menu, fetched once (module-cached).
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    void loadHeaderUser().then((fetched) => {
      if (!cancelled) setUser(fetched);
    });
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  // Close on Escape (returning focus to the avatar) or outside click.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (profileOpen) {
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      }
      setMobileOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) {
        setProfileOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [profileOpen]);

  const closeAll = () => {
    setMobileOpen(false);
    setProfileOpen(false);
  };

  const go = (path: string) => {
    closeAll();
    appNavigate(path);
  };

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    cachedUser = undefined;
    pendingUser = null;
    try {
      await request("/auth/logout", { method: "POST" });
    } catch {
      // Session may already be gone — leaving is still the right outcome.
    }
    // Full reload: resets the app-level user state cleanly to signed-out.
    window.location.href = "/";
  }

  // Arrow-key navigation inside the profile menu.
  function onMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')
    );
    if (items.length === 0) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "ArrowDown"
        ? items[(index + 1) % items.length] ?? items[0]
        : items[(index - 1 + items.length) % items.length] ?? items[items.length - 1];
    next.focus();
  }

  const initials = initialsOf(user);
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? null;
  const barElevated = elevated || mobileOpen || profileOpen;

  const profileItems = [
    { icon: Settings, label: "Settings", onSelect: () => go("/settings") },
    { icon: CreditCard, label: "Billing", onSelect: () => go("/billing") },
    {
      icon: Play,
      label: "Product tour",
      onSelect: () => {
        closeAll();
        setTourOpen(true);
      }
    }
  ];

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <header
        ref={headerRef}
        className={`site-header ${barElevated ? "site-header-elevated" : ""}`}
      >
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4 sm:gap-5 sm:px-6">
          <button
            type="button"
            onClick={() => go(signedIn ? "/workspace" : "/")}
            className="inline-flex shrink-0 items-center gap-2.5 rounded-full text-[17px] font-semibold tracking-[-.045em] text-neutral-900 transition-opacity hover:opacity-80"
            aria-label="ApplyEmail home"
          >
            <LogoMark size={30} />
            <Wordmark />
          </button>

          {!signedIn ? (
            <>
              <nav className="hidden flex-1 items-center justify-center gap-8 md:flex" aria-label="Main navigation">
                <a
                  className="site-nav-link"
                  href="#preview"
                  onClick={(event) => {
                    if (onWatchTour) {
                      event.preventDefault();
                      onWatchTour();
                    }
                  }}
                >
                  How it works
                </a>
                <a className="site-nav-link" href="#features">Why ApplyEmail</a>
                <button
                  type="button"
                  className="site-nav-link"
                  onClick={() => (onWatchTour ? onWatchTour() : setTourOpen(true))}
                >
                  Product tour
                </button>
              </nav>
              <div className="ml-auto flex items-center gap-1.5 md:ml-0">
                <button type="button" onClick={() => go("/login")} className="site-nav-link px-2.5 max-md:hidden">
                  Sign in
                </button>
                <button type="button" onClick={() => go("/signup")} className="group inline-flex h-[38px] items-center gap-1.5 rounded-full bg-neutral-900 px-4 text-[13px] font-semibold text-white shadow-sm transition hover:bg-neutral-700 max-md:hidden">
                  Get started
                  <ArrowRight size={14} className="transition-transform duration-200 group-hover:translate-x-0.5" />
                </button>
              </div>
            </>
          ) : (
            <>
              <nav className="hidden flex-1 items-center justify-center gap-8 md:flex" aria-label="Workspace navigation">
                {workspaceNav.map((item) => {
                  const active = item.match(currentPath);
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => go(item.path)}
                      aria-current={active ? "page" : undefined}
                      className={`site-nav-link ${active ? "site-nav-link-active" : ""}`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </nav>

              <div className="relative ml-auto shrink-0 md:ml-0">
                <button
                  ref={profileButtonRef}
                  type="button"
                  onClick={() => setProfileOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={profileOpen}
                  aria-label={user ? `Account menu for ${user.name}` : "Account menu"}
                  className="group flex items-center gap-2 rounded-full py-1 pl-1 pr-1.5 transition hover:bg-neutral-900/[0.05]"
                >
                  {user ? (
                    <UserAvatar
                      user={user}
                      size={36}
                      className="shrink-0 ring-2 ring-transparent transition group-hover:ring-[#8fae78]/60"
                    />
                  ) : (
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-neutral-900 text-[12px] font-semibold text-white ring-2 ring-transparent transition group-hover:ring-[#8fae78]/70">
                      {initials ?? <User size={16} aria-hidden="true" />}
                    </span>
                  )}
                  {firstName && (
                    <span className="hidden max-w-28 truncate text-[13px] font-semibold text-neutral-800 lg:block">
                      {firstName}
                    </span>
                  )}
                  <ChevronDown
                    size={14}
                    aria-hidden="true"
                    className={`text-neutral-400 transition-transform duration-200 ${profileOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {profileOpen && (
                  <div
                    role="menu"
                    aria-label="Account menu"
                    onKeyDown={onMenuKeyDown}
                    className="site-menu absolute right-0 top-[calc(100%+10px)] w-64 origin-top-right rounded-2xl border border-[#e6dfd2] bg-white p-1.5 shadow-[0_28px_60px_-24px_rgba(26,24,19,0.4)]"
                  >
                    <div className="flex items-center gap-3 px-3 pb-2.5 pt-2">
                      {user ? (
                        <UserAvatar user={user} size={40} className="shrink-0" />
                      ) : (
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#eaf2e2] text-[13px] font-bold text-[#3a5033]">
                          {initials ?? <User size={17} aria-hidden="true" />}
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-neutral-900">
                          {user?.name?.trim() || "Your account"}
                        </span>
                        <span className="block truncate text-xs text-neutral-500">
                          {user?.email || "Signed in to ApplyEmail"}
                        </span>
                      </span>
                    </div>
                    <div className="mx-2 my-1 h-px bg-neutral-100" aria-hidden="true" />
                    {profileItems.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        onClick={item.onSelect}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-neutral-700 transition hover:bg-[#ebf3e4] hover:text-neutral-900"
                      >
                        <item.icon size={16} aria-hidden="true" className="shrink-0 text-neutral-400" />
                        {item.label}
                      </button>
                    ))}
                    <div className="mx-2 my-1 h-px bg-neutral-100" aria-hidden="true" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void signOut()}
                      disabled={signingOut}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[#9a3a1b] transition hover:bg-[#fdf1ea] disabled:opacity-60"
                    >
                      <LogOut size={16} aria-hidden="true" className="shrink-0" />
                      {signingOut ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <button
            type="button"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((open) => !open)}
            className="grid size-10 shrink-0 place-items-center rounded-full text-neutral-700 transition hover:bg-neutral-900/[0.05] md:hidden"
          >
            {mobileOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
          </button>
        </div>

        {mobileOpen && (
          <nav className="site-menu border-t border-[#efe9dd] bg-white/95 md:hidden" aria-label={signedIn ? "Workspace navigation" : "Main navigation"}>
            <div className="mx-auto grid w-full max-w-6xl gap-1 px-4 py-3">
              {signedIn
                ? workspaceNav.map((item) => {
                    const active = item.match(currentPath);
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => go(item.path)}
                        aria-current={active ? "page" : undefined}
                        className={`rounded-xl px-3 py-2.5 text-left text-sm font-medium transition hover:bg-[#f4f0e8] ${active ? "bg-[#eaf2e2] font-semibold text-neutral-900" : "text-neutral-700"}`}
                      >
                        {item.label}
                      </button>
                    );
                  })
                : (
                    <>
                      <a
                        href="#preview"
                        onClick={(event) => {
                          setMobileOpen(false);
                          if (onWatchTour) {
                            event.preventDefault();
                            onWatchTour();
                          }
                        }}
                        className="rounded-xl px-3 py-2.5 text-sm font-medium text-neutral-700 transition hover:bg-[#f4f0e8]"
                      >
                        How it works
                      </a>
                      <a href="#features" onClick={() => setMobileOpen(false)} className="rounded-xl px-3 py-2.5 text-sm font-medium text-neutral-700 transition hover:bg-[#f4f0e8]">Why ApplyEmail</a>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileOpen(false);
                          if (onWatchTour) onWatchTour();
                          else setTourOpen(true);
                        }}
                        className="rounded-xl px-3 py-2.5 text-left text-sm font-medium text-neutral-700 transition hover:bg-[#f4f0e8]"
                      >
                        Product tour
                      </button>
                      <div className="mx-2 my-1.5 h-px bg-neutral-100" aria-hidden="true" />
                      <div className="grid grid-cols-2 gap-2 pb-1">
                        <button type="button" onClick={() => go("/login")} className="rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm font-semibold text-neutral-800 transition hover:border-[#8fae78]">Sign in</button>
                        <button type="button" onClick={() => go("/signup")} className="rounded-xl bg-neutral-900 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-700">Get started</button>
                      </div>
                    </>
                  )}
            </div>
          </nav>
        )}
      </header>

      <FlowShowcase
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        eyebrow="PRODUCT TOUR"
        title="A guided look at ApplyEmail"
        subtitle="Five connected steps — start free with company research, then unlock verified work emails, sending, and automatic follow-ups on Starter or Pro."
        onContinue={() => {
          setTourOpen(false);
          appNavigate(signedIn ? "/workspace" : "/signup");
        }}
        continueLabel={signedIn ? "Start a search" : "Get started"}
      />
    </>
  );
}
