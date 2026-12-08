import type { LucideIcon, LucideProps } from "lucide-react";

type GlyphProps = Omit<LucideProps, "ref"> & {
  icon: LucideIcon;
};

/**
 * Consistent icon renderer: one stroke weight and rounded joints everywhere,
 * so hand-rolled and third-party glyphs never drift apart.
 */
export function Glyph({ icon: Icon, size = 16, strokeWidth = 1.75, ...rest }: GlyphProps) {
  return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" {...rest} />;
}
