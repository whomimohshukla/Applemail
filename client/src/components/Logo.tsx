type LogoMarkProps = {
  size?: number;
  className?: string;
  /** "dark" = ink tile with white glyph (default). "light" = white tile with ink glyph. */
  tone?: "dark" | "light";
};

/**
 * ApplyEmail brand mark.
 *
 * A single confident glyph: the "A" is drawn as an envelope flap, with the
 * sage crossbar acting as the fold line. Geometric, high-contrast and still
 * legible at 16px.
 */
export function LogoMark({ size = 32, className = "", tone = "dark" }: LogoMarkProps) {
  const tile = tone === "dark" ? "#15130F" : "#FFFFFF";
  const glyph = tone === "dark" ? "#FFFFFF" : "#15130F";
  const accent = tone === "dark" ? "#A4B885" : "#708A53";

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
        d="M11.6 28.6 20 11.4l8.4 17.2"
        stroke={glyph}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M14.9 23.1h10.2" stroke={accent} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Wordmark — inherits font-size and colour from its parent so it fits the
 * navbar, footer and auth card without duplicate sizing rules.
 */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-sans font-semibold tracking-[-.05em] ${className}`}>
      apply
      <span className="ml-[0.05em] font-accent text-[1.16em] font-normal italic tracking-[-.02em]">email</span>
    </span>
  );
}
