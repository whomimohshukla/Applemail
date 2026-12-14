import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import {
  LOADER_START_EVENT,
  LOADER_STOP_EVENT,
  TOAST_EVENT,
  toast,
  type ToastDetail,
  type ToastKind
} from "../lib/feedback.js";

export { success, error, info, warning } from "../lib/feedback.js";
export { toast };

type ToastItem = ToastDetail & { id: number; duration: number; leaving: boolean };

const DEFAULT_DURATION: Record<ToastKind, number> = {
  success: 4500,
  info: 4500,
  warning: 6000,
  error: 7000
};

const MAX_VISIBLE_TOASTS = 4;
/** Don't show the site loader for instant requests — avoids flicker. */
const LOADER_DELAY_MS = 250;
/** Once shown, keep it visible at least this long so it doesn't flash. */
const LOADER_MIN_VISIBLE_MS = 500;

const KIND_STYLES: Record<
  ToastKind,
  { icon: typeof CheckCircle2; iconClass: string; barClass: string; borderClass: string }
> = {
  success: {
    icon: CheckCircle2,
    iconClass: "bg-[#eef1e6] text-[#5f7247]",
    barClass: "bg-[#8ba26b]",
    borderClass: "border-[#dbe4c4]"
  },
  error: {
    icon: AlertCircle,
    iconClass: "bg-[#fdeee6] text-[#b74b22]",
    barClass: "bg-[#d95f2e]",
    borderClass: "border-[#f3cdb8]"
  },
  warning: {
    icon: AlertTriangle,
    iconClass: "bg-[#fdf6da] text-[#b98327]",
    barClass: "bg-[#e8bd52]",
    borderClass: "border-[#f3d77e]"
  },
  info: {
    icon: Info,
    iconClass: "bg-[#f1efe8] text-neutral-700",
    barClass: "bg-neutral-400",
    borderClass: "border-neutral-200"
  }
};

function ToastCard({
  item,
  onExpire
}: {
  item: ToastItem;
  onExpire: (id: number) => void;
}) {
  const [hovering, setHovering] = useState(false);
  const [progress, setProgress] = useState(1);
  const deadlineRef = useRef<number>(Date.now() + item.duration);
  const remainingRef = useRef<number>(item.duration);
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;

  useEffect(() => {
    if (hovering) return;
    const timer = window.setInterval(() => {
      const left = deadlineRef.current - Date.now();
      remainingRef.current = Math.max(0, left);
      setProgress(Math.max(0, left / item.duration));
      if (left <= 0) {
        window.clearInterval(timer);
        expireRef.current(item.id);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [hovering, item.duration, item.id]);

  const style = KIND_STYLES[item.kind];
  const Icon = style.icon;

  return (
    <div
      role={item.kind === "error" ? "alert" : "status"}
      onMouseEnter={() => {
        remainingRef.current = Math.max(0, deadlineRef.current - Date.now());
        setHovering(true);
      }}
      onMouseLeave={() => {
        deadlineRef.current = Date.now() + remainingRef.current;
        setHovering(false);
      }}
      className={`toast-card ${item.leaving ? "toast-leaving" : ""} pointer-events-auto relative overflow-hidden rounded-2xl border ${style.borderClass} bg-white shadow-[0_24px_50px_-24px_rgba(26,24,19,0.45)]`}
    >
      <div className="flex items-start gap-3 px-4 py-3">
        <span className={`grid size-9 shrink-0 place-items-center rounded-full ${style.iconClass}`}>
          <Icon size={17} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 pt-0.5">
          <span className="block text-[13px] font-semibold leading-snug text-neutral-900">{item.message}</span>
          {item.description && (
            <span className="mt-0.5 block text-xs leading-snug text-neutral-500">{item.description}</span>
          )}
        </span>
        <button
          type="button"
          onClick={() => onExpire(item.id)}
          aria-label="Dismiss notification"
          className="grid size-7 shrink-0 place-items-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="h-[3px] w-full bg-neutral-100" aria-hidden="true">
        <div className={`h-full ${style.barClass}`} style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
    </div>
  );
}

/**
 * Renders the whole-site loader bar plus the toast stack, and feeds both
 * from the event bus in `lib/feedback.ts` (driven by `lib/api.ts` and by
 * showToast callers anywhere in the app).
 *
 * Loader: reference-counted, only appears for requests slower than ~250ms,
 * stays a minimum of 500ms once visible, then fades. Buttons no longer need
 * their own spinners: they just disable while their request runs and the
 * site bar shows the work happening.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [loaderVisible, setLoaderVisible] = useState(false);
  const [loaderFading, setLoaderFading] = useState(false);
  const nextId = useRef(0);
  const loaderCount = useRef(0);
  const loaderShowTimer = useRef<number | null>(null);
  const loaderHideTimer = useRef<number | null>(null);
  const loaderShownAt = useRef(0);
  const loaderVisibleRef = useRef(false);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 180);
  }, []);

  useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<ToastDetail>).detail;
      if (!detail?.message) return;
      const id = ++nextId.current;
      const item: ToastItem = {
        ...detail,
        id,
        duration: detail.duration && detail.duration > 0 ? detail.duration : DEFAULT_DURATION[detail.kind],
        leaving: false
      };
      setToasts((current) => {
        // Dedupe: the same announcement already on screen stays as-is.
        if (current.some((t) => !t.leaving && t.kind === item.kind && t.message === item.message)) return current;
        return [...current.filter((t) => !t.leaving), item].slice(-MAX_VISIBLE_TOASTS);
      });
    };
    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, []);

  // Coverage for the lib modules that call fetch() directly (campaigns,
  // contacts, billing, integrations) instead of lib/api.request(): wrap
  // window.fetch once so every network call drives the same loader bar.
  // lib/api.request also dispatches start/stop itself; the reference count
  // in the handlers below keeps that double-reporting balanced.
  useEffect(() => {
    const win = window as unknown as { __applyemailLoaderFetch?: boolean };
    if (win.__applyemailLoaderFetch) return;
    win.__applyemailLoaderFetch = true;
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      window.dispatchEvent(new Event(LOADER_START_EVENT));
      try {
        return await originalFetch(...args);
      } finally {
        window.dispatchEvent(new Event(LOADER_STOP_EVENT));
      }
    };
    return () => {
      window.fetch = originalFetch;
      win.__applyemailLoaderFetch = false;
    };
  }, []);

  useEffect(() => {
    const clearTimer = (ref: React.MutableRefObject<number | null>) => {
      if (ref.current !== null) {
        window.clearTimeout(ref.current);
        ref.current = null;
      }
    };
    const onStart = () => {
      loaderCount.current += 1;
      if (loaderCount.current > 1) return;
      clearTimer(loaderHideTimer);
      setLoaderFading(false);
      clearTimer(loaderShowTimer);
      loaderShowTimer.current = window.setTimeout(() => {
        loaderShownAt.current = Date.now();
        loaderVisibleRef.current = true;
        setLoaderVisible(true);
      }, LOADER_DELAY_MS);
    };
    const onStop = () => {
      loaderCount.current = Math.max(0, loaderCount.current - 1);
      if (loaderCount.current > 0) return;
      clearTimer(loaderShowTimer);
      if (!loaderVisibleRef.current) return;
      const wait = Math.max(0, LOADER_MIN_VISIBLE_MS - (Date.now() - loaderShownAt.current));
      loaderHideTimer.current = window.setTimeout(() => {
        setLoaderFading(true);
        window.setTimeout(() => {
          loaderVisibleRef.current = false;
          setLoaderVisible(false);
          setLoaderFading(false);
        }, 220);
      }, wait);
    };
    window.addEventListener(LOADER_START_EVENT, onStart);
    window.addEventListener(LOADER_STOP_EVENT, onStop);
    return () => {
      window.removeEventListener(LOADER_START_EVENT, onStart);
      window.removeEventListener(LOADER_STOP_EVENT, onStop);
      clearTimer(loaderShowTimer);
      clearTimer(loaderHideTimer);
    };
  }, []);

  return (
    <>
      {loaderVisible && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed inset-x-0 top-0 z-[95] h-[3px] transition-opacity duration-200 ${loaderFading ? "opacity-0" : "opacity-100"}`}
        >
          <div className="workspace-progress h-full w-full" />
        </div>
      )}
      {children}
      {createPortal(
        <div className="toast-stack pointer-events-none fixed inset-x-4 top-[74px] z-[96] flex flex-col gap-2 sm:left-auto sm:right-4 sm:w-[368px] sm:items-stretch">
          {toasts.map((item) => (
            <ToastCard key={item.id} item={item} onExpire={dismissToast} />
          ))}
        </div>,
        document.body
      )}
    </>
  );
}
