import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Building2,
  ChevronDown,
  ClipboardPaste,
  CreditCard,
  History,
  LogOut,
  Menu,
  PlayCircle,
  Send,
  Settings,
  Sparkles,
  Telescope,
  UsersRound,
  X,
  type LucideIcon
} from "lucide-react";
import { Wordmark } from "./Logo.js";
import { FlowShowcase } from "./FlowShowcase.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { request } from "../lib/api.js";
import { RUNS_CHANGED_EVENT } from "../lib/feedback.js";
import type { BillingSummary } from "../lib/billing-api.js";
import type { ResearchRunSummary } from "../types/research.js";
import type { User } from "../types/user.js";

type Navigate = (path: string, state?: any) => void;

const MIN_SIDEBAR_WIDTH = 220;
const MAX_SIDEBAR_WIDTH = 420;
const DEFAULT_SIDEBAR_WIDTH = 280;
const SIDEBAR_WIDTH_KEY = "applyemail:sidebar-width";

function clampSidebarWidth(value: number) {
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(value)));
}

const navItems: Array<{ label: string; path: string; icon: LucideIcon; match: (path: string) => boolean }> = [
  { label: "Research", path: "/workspace", icon: Sparkles, match: (path) => path === "/workspace" || path === "/" },
  { label: "Lead Finder", path: "/lead-finder", icon: Telescope, match: (path) => path === "/lead-finder" },
  { label: "Quick send", path: "/quick-send", icon: ClipboardPaste, match: (path) => path === "/quick-send" },
  { label: "Companies", path: "/companies", icon: Building2, match: (path) => path === "/companies" },
  { label: "Campaigns", path: "/campaigns", icon: Send, match: (path) => path.startsWith("/campaigns") },
  { label: "Sent", path: "/sent", icon: History, match: (path) => path === "/sent" },
  { label: "Contacts", path: "/contacts", icon: UsersRound, match: (path) => path === "/contacts" }
];

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function formatRunDate(value: string) {
  const date = new Date(value);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function runLabel(run: ResearchRunSummary) {
  const prompt = run.prompt.trim().replace(/\s+/g, " ");
  return prompt.length > 68 ? `${prompt.slice(0, 68)}…` : prompt || "Untitled search";
}

function BrandLockup({ onClick, small = false }: { onClick: () => void; small?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="brand-lockup inline-flex min-w-0 items-center overflow-visible text-left outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-[#f4976c]"
    >
      <span className="min-w-0 whitespace-nowrap">
        <Wordmark className={`block text-white ${small ? "text-[19px]" : "text-[22px]"}`} />
        <span className="sr-only">Home</span>
      </span>
    </button>
  );
}

function SidebarPlanCard({
  billing,
  onOpen
}: {
  billing: BillingSummary;
  onOpen: () => void;
}) {
  const limit = billing.limits.monthlySearches;
  const used = billing.usage.monthlySearches;
  const percent = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const tone = percent >= 100 ? "is-danger" : percent >= 75 ? "is-warning" : "";
  const resets = new Date(billing.usage.resetsAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric"
  });

  return (
    <div className="sidebar-plan-card">
      <div className="flex items-center justify-between gap-2">
        <p className="font-mono text-[9px] font-semibold tracking-[.16em] text-white/55">
          {billing.isAdmin ? "ADMIN" : "YOUR PLAN"}
        </p>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9.5px] font-semibold text-white/75">
          {billing.planName}
        </span>
      </div>

      {billing.isAdmin ? (
        <p className="mt-2 text-[11px] leading-5 text-white/65">Unlimited searches · no daily cap</p>
      ) : (
        <>
          <p className="mt-2 text-[11px] font-semibold text-white/85">
            {used} <span className="font-normal text-white/55">of {limit ?? "∞"} searches</span>
          </p>
          <div className={`sidebar-plan-meter mt-2 ${tone}`} aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-2 text-[10px] leading-4 text-white/50">
            {billing.usage.remainingSearches === null
              ? "Unlimited"
              : `${billing.usage.remainingSearches} left`} · resets {resets}
          </p>
        </>
      )}

      <button
        type="button"
        onClick={onOpen}
        className={
          billing.premium && !billing.isAdmin
            ? "mt-2.5 inline-flex min-h-8 w-full items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] px-3 text-[11px] font-semibold text-white/80 transition hover:bg-white/10"
            : "mt-2.5 inline-flex min-h-8 w-full items-center justify-center rounded-lg bg-[#a4b885] px-3 text-[11px] font-semibold text-[#15130f] shadow-[0_8px_20px_-14px_rgba(164,184,133,.9)] transition hover:bg-[#b9c9a1]"
        }
      >
        {billing.isAdmin ? "Billing details" : billing.premium ? "Manage plan" : "Upgrade plan"}
      </button>
    </div>
  );
}

function SidebarContent({
  user,
  pathname,
  runs,
  billing,
  go,
  onOpenTour,
  onRequestSignOut,
  showBrand = true,
  onNavigate
}: {
  user: User;
  pathname: string;
  runs: ResearchRunSummary[];
  billing: BillingSummary | null;
  go: (path: string) => void;
  onOpenTour: () => void;
  onRequestSignOut: () => void;
  showBrand?: boolean;
  onNavigate?: () => void;
}) {
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const profileButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!profileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setProfileOpen(false);
        profileButtonRef.current?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (!profileRef.current?.contains(event.target as Node)) setProfileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [profileOpen]);

  function onMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "ArrowDown"
      ? items[(index + 1) % items.length] ?? items[0]
      : items[(index - 1 + items.length) % items.length] ?? items[items.length - 1];
    next.focus();
  }

  function navigateTo(path: string) {
    setProfileOpen(false);
    onNavigate?.();
    go(path);
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col">
        {showBrand && (
          <div className="mx-4 mt-5">
            <BrandLockup onClick={() => navigateTo("/workspace")} />
          </div>
        )}

        <nav className="mt-5 px-3" aria-label="Workspace navigation">
          <p className="px-3.5 pb-3 font-mono text-[10.5px] font-semibold tracking-[.16em] text-white/60">WORKSPACE</p>
          <ul className="grid gap-2">
            {navItems.map((item) => {
              const active = item.match(pathname);
              const Icon = item.icon;
              return (
                <li key={item.path}>
                  <button
                    type="button"
                    onClick={() => navigateTo(item.path)}
                    aria-current={active ? "page" : undefined}
                    className={`sidebar-nav-item ${active ? "is-active" : ""}`}
                  >
                    <span className="sidebar-nav-icon" aria-hidden="true">
                      <Icon size={17} strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {active && <span className="size-1.5 shrink-0 rounded-full bg-[#f4976c]" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="mt-6 flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-white/[0.07] px-3 pb-2 pr-2 pt-5">
          <div className="flex items-center justify-between px-3 pb-3">
            <p className="font-mono text-[10.5px] font-semibold tracking-[.16em] text-white/60">RECENT CHATS</p>
            {runs.length > 0 && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10.5px] font-semibold text-white/60">{runs.length}</span>}
          </div>
          {runs.length === 0 ? (
            <p className="px-3 py-3 text-[11.5px] leading-5 text-white/60">
              Your completed company searches will appear here so you can pick up where you left off.
            </p>
          ) : (
            <ul className="sidebar-runs grid grid-cols-1 gap-2">
              {runs.map((run) => (
                <li key={run.id}>
                  <button
                    type="button"
                    onClick={() => navigateTo(`/workspace?run=${encodeURIComponent(run.id)}`)}
                    className="sidebar-run w-full rounded-xl px-3 py-2.5 text-left transition"
                    title={runLabel(run)}
                  >
                    <span className="block truncate text-[13px] font-medium leading-4 text-white/85">{runLabel(run)}</span>
                    <span className="mt-1 flex items-center gap-1.5 text-[10.5px] text-white/60">
                      <span className={`size-1.5 shrink-0 rounded-full ${
                        run.status === "FAILED" ? "bg-[#f4976c]" : run.status === "PENDING" ? "bg-[#fbe8a6]" : "bg-[#a4b885]"
                      }`} aria-hidden="true" />
                      {run.status === "COMPLETED" ? `${run.companyCount} matches` : run.status.toLowerCase()}
                      <span aria-hidden="true">·</span>
                      {formatRunDate(run.createdAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {billing && (
        <SidebarPlanCard
          billing={billing}
          onOpen={() => navigateTo("/billing")}
        />
      )}

      <div className="border-t border-white/10 p-3.5" ref={profileRef}>
        <button
          ref={profileButtonRef}
          type="button"
          onClick={() => setProfileOpen((open) => !open)}
          aria-haspopup="menu"
          aria-expanded={profileOpen}
          className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.06]"
        >
          <span className="sr-only">Account menu</span>
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-[#a4b885] text-[13px] font-bold text-[#15130f]">
            {initialsOf(user.name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-white">{user.name}</span>
            <span className="block truncate text-[10.5px] text-white/60">{user.email}</span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className={`shrink-0 text-white/50 transition ${profileOpen ? "rotate-180" : ""}`} />
        </button>

        {profileOpen && (
          <div
            role="menu"
            aria-label="Account menu"
            onKeyDown={onMenuKeyDown}
            className="site-menu absolute bottom-16 left-3 right-3 z-10 rounded-2xl border border-white/10 bg-[#1c1a15] p-1.5 shadow-[0_28px_60px_-24px_rgba(0,0,0,.85)]"
          >
            <button type="button" role="menuitem" onClick={() => navigateTo("/settings")} className="sidebar-menu-item">
              <Settings size={15} aria-hidden="true" /> Settings
            </button>
            <button type="button" role="menuitem" onClick={() => navigateTo("/billing")} className="sidebar-menu-item">
              <CreditCard size={15} aria-hidden="true" /> Billing
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => { setProfileOpen(false); onNavigate?.(); onOpenTour(); }}
              className="sidebar-menu-item"
            >
              <PlayCircle size={15} aria-hidden="true" /> Product tour
            </button>
            <div className="mx-2 my-1 h-px bg-white/10" aria-hidden="true" />
            <button type="button" role="menuitem" onClick={onRequestSignOut} className="sidebar-menu-item !text-[#f4976c]">
              <LogOut size={15} aria-hidden="true" /> Sign out
            </button>
          </div>
        )}
      </div>
    </>
  );
}

export function WorkspaceShell({
  user,
  billing,
  pathname,
  navigate,
  children
}: {
  user: User;
  billing: BillingSummary | null;
  pathname: string;
  search: string;
  navigate: Navigate;
  children: ReactNode;
}) {
  const [runs, setRuns] = useState<ResearchRunSummary[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(window.localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return Number.isFinite(saved) && saved >= MIN_SIDEBAR_WIDTH && saved <= MAX_SIDEBAR_WIDTH
      ? saved
      : DEFAULT_SIDEBAR_WIDTH;
  });
  const hamburgerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.body.classList.add("has-workspace-shell");
    document.documentElement.style.setProperty("--sidebar-width", `${sidebarWidth}px`);
    window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
    return () => document.body.classList.remove("has-workspace-shell");
  }, [sidebarWidth]);

  useEffect(() => {
    let cancelled = false;
    async function loadRuns() {
      try {
        const result = await request<{ runs: ResearchRunSummary[] }>("/research/runs");
        if (!cancelled) setRuns(result.runs.slice(0, 8));
      } catch {
        // Recent chats are a convenience; a failed lookup must not block work.
      }
    }
    void loadRuns();
    window.addEventListener(RUNS_CHANGED_EVENT, loadRuns);
    return () => {
      cancelled = true;
      window.removeEventListener(RUNS_CHANGED_EVENT, loadRuns);
    };
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => closeRef.current?.focus(), 30);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusable = Array.from(drawerRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'
      ));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
    };
  }, [mobileOpen]);

  function startResize(event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (moveEvent: PointerEvent) => {
      setSidebarWidth(clampSidebarWidth(startWidth + moveEvent.clientX - startX));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function onResizeKey(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const step = 16;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setSidebarWidth((current) => clampSidebarWidth(current - step));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setSidebarWidth((current) => clampSidebarWidth(current + step));
    } else if (event.key === "Home") {
      event.preventDefault();
      setSidebarWidth(MIN_SIDEBAR_WIDTH);
    } else if (event.key === "End") {
      event.preventDefault();
      setSidebarWidth(MAX_SIDEBAR_WIDTH);
    }
  }

  function go(path: string) {
    navigate(path);
  }

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await request("/auth/logout", { method: "POST" });
    } catch {
      // Session may already be gone — leaving is still the right outcome.
    }
    window.location.href = "/";
  }

  const shared = {
    user,
    pathname,
    runs,
    billing,
    go,
    onOpenTour: () => setTourOpen(true),
    onRequestSignOut: () => setSignOutOpen(true)
  };

  return (
    <div
      className="workspace-shell-root"
      style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      <a href="#main-content" className="skip-link workspace-skip">Skip to content</a>

      <aside className="app-sidebar hidden md:flex" style={{ width: sidebarWidth }} aria-label="Workspace sidebar">
        <SidebarContent {...shared} />
        <button
          type="button"
          className="sidebar-resizer hidden md:grid"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={MAX_SIDEBAR_WIDTH}
          aria-valuenow={sidebarWidth}
          onPointerDown={startResize}
          onKeyDown={onResizeKey}
        >
          <span className="sidebar-resizer-grip" aria-hidden="true" />
        </button>
      </aside>

      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-2.5 border-b border-[#e4e1d8]/80 bg-[#f7f5f0]/92 px-3 backdrop-blur-xl md:hidden">
        <button
          ref={hamburgerRef}
          type="button"
          aria-label="Open navigation"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen(true)}
          className="grid size-9 shrink-0 place-items-center rounded-lg border border-[#e4e1d8] bg-white text-neutral-800"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <button type="button" onClick={() => go("/workspace")} className="inline-flex min-w-0 items-center text-neutral-900">
          <Wordmark className="text-[19px]" />
          <span className="sr-only">Home</span>
        </button>
        {billing && !billing.premium && (
          <button
            type="button"
            onClick={() => go("/billing")}
            className="ml-auto rounded-full bg-[#f4976c] px-3 py-1.5 text-[11px] font-semibold text-[#15130f] shadow-sm"
          >
            Upgrade
          </button>
        )}
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className={`${billing && !billing.premium ? "" : "ml-auto"} grid size-9 shrink-0 place-items-center rounded-full bg-neutral-900 text-[11px] font-semibold text-white`}
        >
          <span aria-hidden="true">{initialsOf(user.name)}</span>
          <span className="sr-only">Open account menu</span>
        </button>
      </header>

      <div className="workspace-content min-h-screen pt-14 md:pt-0">{children}</div>

      {mobileOpen && createPortal(
        <div className="sidebar-backdrop fixed inset-0 z-[90] md:hidden">
          <div className="absolute inset-0 bg-[#15130f]/72 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="sidebar-drawer absolute inset-y-0 left-0 flex w-[min(320px,86vw)] flex-col bg-[#15130f] text-white shadow-[0_30px_80px_-30px_rgba(0,0,0,.9)]"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
              <BrandLockup small onClick={() => { setMobileOpen(false); go("/workspace"); }} />
              <button
                ref={closeRef}
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
                className="grid size-9 place-items-center rounded-lg border border-white/15 bg-white/5 text-white/70"
              >
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <SidebarContent {...shared} showBrand={false} onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>,
        document.body
      )}

      <FlowShowcase
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        eyebrow="PRODUCT TOUR"
        title="A guided look at ApplyEmail"
        subtitle="Five connected steps — no spreadsheets, no copy-paste, no forgotten follow-ups."
        onContinue={() => { setTourOpen(false); go("/workspace"); }}
        continueLabel="Start a search"
      />

      <ConfirmDialog
        open={signOutOpen}
        title="Sign out of ApplyEmail?"
        description="You can sign back in with the same email whenever you like."
        confirmLabel={signingOut ? "Signing out…" : "Sign out"}
        busy={signingOut}
        tone="danger"
        onConfirm={() => void signOut()}
        onCancel={() => setSignOutOpen(false)}
      />
    </div>
  );
}
