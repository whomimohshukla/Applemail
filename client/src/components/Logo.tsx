type LogoMarkProps = {
  size?: number;
  className?: string;
  /** "dark" = ink tile with white glyph (default). "light" = white tile with ink glyph. */
  tone?: "dark" | "light";
};

/**
 * ApplyEmail brand mark.
 *
 * A bold "A" whose crossbar is replaced by the V-fold of an envelope
 * (sage), tipped with an orange spark at the apex. Geometric,
 * high-contrast and still legible at 16px.
 */
export function LogoMark({ size = 32, className = "", tone = "dark" }: LogoMarkProps) {
  const tile = tone === "dark" ? "#16140f" : "#ffffff";
  const glyph = tone === "dark" ? "#ffffff" : "#16140f";
  const accent = tone === "dark" ? "#8fae78" : "#557648";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      role="img"
      aria-label="ApplyEmail"
    >
      <rect width="40" height="40" rx="11" fill={tile} />
      <path
        d="M11 29.5 20 10.5l9 19"
        stroke={glyph}
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15 20.8 20 24.6l5-3.8"
        stroke={accent}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="20" cy="8.6" r="1.8" fill="#ef8556" />
    </svg>
  );
}

/**
 * Wordmark — inherits font-size and colour from its parent so it fits the
 * navbar, footer and auth card without duplicate sizing rules.
 */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-sans font-semibold tracking-[-.04em] ${className}`}>
      apply
      <span className="ml-[0.06em] font-script text-[1.4em] font-semibold leading-none text-[#9f4321]">email</span>
    </span>
  );
}
