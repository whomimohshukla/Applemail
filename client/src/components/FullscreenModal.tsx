import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Glyph } from "./Glyph.js";

export function FullscreenModal({
  open,
  onClose,
  title,
  subtitle,
  eyebrow,
  children,
  footer,
  size = "wide"
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "wide" | "full";
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={`modal-panel modal-fullscreen ${size === "full" ? "!max-w-[96vw]" : ""}`}>
        <div className="relative overflow-hidden rounded-t-[24px] bg-[#111009] px-6 pb-6 pt-7 text-white sm:px-9">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#a4b885]" aria-hidden="true" />
          <div className="pointer-events-none absolute -right-12 -top-20 size-56 rounded-full border border-[#a4b885]/20" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-4">
            <div className="min-w-0">
              {eyebrow && <p className="text-[11px] font-semibold tracking-[.16em] text-[#c8d6b1]">{eyebrow}</p>}
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-[-.04em] sm:text-3xl">{title}</h2>
              {subtitle && <p className="mt-2 max-w-2xl text-sm leading-6 text-white/60">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid size-9 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white"
            >
              <Glyph icon={X} size={18} />
            </button>
          </div>
        </div>

        <div className="max-h-[62vh] overflow-y-auto px-5 py-6 sm:px-8">{children}</div>

        {footer && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:px-8">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
