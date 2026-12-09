import { ArrowRight } from "lucide-react";
import { DEMO_SLIDES } from "./Chatbot.js";
import { Glyph } from "./Glyph.js";
import { FullscreenModal } from "./FullscreenModal.js";

const icons: Record<string, string> = {
  resume: "M6 3h9l4 4v14H6zM15 3v4h4",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M17 8.5a3 3 0 1 1 0-6M22 20a5 5 0 0 0-4-4.9",
  send: "M3 11 21 4l-7 17-3-7-8-3Z",
  followup: "M12 7v5l3 2M21 12a9 9 0 1 1-3-6.7M21 4v5h-5"
};

export function FlowShowcase({
  open,
  onClose,
  active = 0,
  eyebrow = "THE APPLYEMAIL FLOW",
  title = "Five steps from resume to reply",
  subtitle = "Everything runs in one workspace: research, people, personal email, and a follow-up that takes care of itself.",
  onContinue,
  continueLabel = "Continue",
  onSecondary,
  secondaryLabel
}: {
  open: boolean;
  onClose: () => void;
  active?: number;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  onContinue?: () => void;
  continueLabel?: string;
  onSecondary?: () => void;
  secondaryLabel?: string;
}) {
  return (
    <FullscreenModal
      open={open}
      onClose={onClose}
      eyebrow={eyebrow}
      title={title}
      subtitle={subtitle}
      footer={
        <>
          <p className="text-xs text-slate-500">
            Step <span className="font-semibold text-slate-700">{active + 1}</span> of {DEMO_SLIDES.length}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {onSecondary && (
              <button type="button" onClick={onSecondary} className="btn-ghost !min-h-10 !text-[13px]">
                {secondaryLabel}
              </button>
            )}
            <button type="button" onClick={onClose} className="btn-ghost !min-h-10 !text-[13px]">
              Close
            </button>
            {onContinue && (
              <button type="button" onClick={onContinue} className="btn-primary !min-h-10 !text-[13px]">
                {continueLabel}
                <Glyph icon={ArrowRight} size={15} />
              </button>
            )}
          </div>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {DEMO_SLIDES.map((slide, index) => {
          const isActive = index === active;
          const isDone = index < active;
          return (
            <div
              key={slide.eyebrow}
              className={`card-glow animate-in delay-${(index % 5) + 1} relative overflow-hidden p-4 ${
                isActive ? "!border-sky-300 !bg-sky-50/60" : ""
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`grid size-9 place-items-center rounded-xl text-white ${
                    isActive
                      ? "bg-indigo-700 shadow-lg shadow-indigo-200"
                      : isDone
                        ? "bg-emerald-500"
                        : "bg-slate-800"
                  }`}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d={icons[slide.visual]} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                {isActive ? (
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700">You are here</span>
                ) : isDone ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Done</span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">Step {index + 1}</span>
                )}
              </div>
              <p className="mt-3 text-[10px] font-semibold tracking-[.12em] text-slate-400">{slide.eyebrow}</p>
              <h3 className="mt-1 text-sm font-semibold text-slate-900">{slide.title}</h3>
              <p className="mt-1.5 text-xs leading-5 text-slate-500">{slide.body}</p>
            </div>
          );
        })}
      </div>
    </FullscreenModal>
  );
}
