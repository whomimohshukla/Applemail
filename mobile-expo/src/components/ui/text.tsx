import { Platform, StyleSheet, Text, type TextProps, type TextStyle } from "react-native";
import { colors, type } from "@/theme";

type Variant =
  | "display"
  | "title"
  | "headline"
  | "subtitle"
  | "lead"
  | "body"
  | "label"
  | "caption"
  | "eyebrow";

const styles: Record<Variant, TextStyle> = {
  display: {
    fontSize: type.size.display,
    fontWeight: "700",
    letterSpacing: type.tracking.display,
    lineHeight: 40
  },
  title: {
    fontSize: type.size.xxl,
    fontWeight: "700",
    letterSpacing: type.tracking.title,
    lineHeight: 34
  },
  headline: {
    fontSize: type.size.xl,
    fontWeight: "600",
    letterSpacing: type.tracking.headline,
    lineHeight: 28
  },
  subtitle: { fontSize: type.size.lg, fontWeight: "600", letterSpacing: -0.2, lineHeight: 24 },
  lead: { fontSize: 16, fontWeight: "400", lineHeight: 25, letterSpacing: -0.1 },
  body: { fontSize: type.size.md, fontWeight: "400", lineHeight: 23 },
  label: { fontSize: type.size.base, fontWeight: "500", lineHeight: 20 },
  caption: { fontSize: type.size.sm, fontWeight: "400", lineHeight: 18 },
  eyebrow: { fontSize: type.size.xs, fontWeight: "700", letterSpacing: 1.3, lineHeight: 13, textTransform: "uppercase" }
};

export const serifFamily = Platform.select({ ios: "Georgia", android: "serif", default: "Georgia" });

type AppTextProps = TextProps & {
  variant?: Variant;
  color?: string;
  /** Georgia / serif, matching the web wordmark and headings. */
  serif?: boolean;
  italic?: boolean;
  weight?: TextStyle["fontWeight"];
  align?: TextStyle["textAlign"];
  /** Tabular figures for counters, scores and dates. */
  numeric?: boolean;
};

export function AppText({
  variant = "body",
  color = colors.text,
  serif,
  italic,
  weight,
  align,
  numeric,
  style,
  ...rest
}: AppTextProps) {
  return (
    <Text
      style={[
        styles[variant],
        {
          color,
          ...(serif ? { fontFamily: serifFamily } : null),
          ...(italic ? { fontStyle: "italic" as const } : null),
          ...(weight ? { fontWeight: weight } : null),
          ...(align ? { textAlign: align } : null),
          ...(numeric ? { fontVariant: ["tabular-nums" as const] } : null)
        },
        style
      ]}
      {...rest}
    />
  );
}

export function Wordmark({ size = 30, color = colors.ink }: { size?: number; color?: string }) {
  return (
    <Text style={[wordmark.base, { fontSize: size, color }]}>
      apply
      <Text style={[wordmark.serif, { fontSize: size * 1.08 }]}>email</Text>
    </Text>
  );
}

const wordmark = StyleSheet.create({
  base: { fontWeight: "600", letterSpacing: -1.6 },
  serif: { fontFamily: serifFamily, fontStyle: "italic", fontWeight: "400", letterSpacing: -0.6 }
});
