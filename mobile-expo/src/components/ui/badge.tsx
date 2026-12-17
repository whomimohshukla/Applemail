import { StyleSheet, View } from "react-native";
import { colors, radius } from "@/theme";
import { AppText } from "./text";

export type Tone = "neutral" | "sage" | "gold" | "orange" | "danger" | "success" | "dark";

const palettes: Record<Tone, { background: string; text: string; border: string }> = {
  neutral: { background: colors.surfaceMuted, text: colors.textMuted, border: colors.line },
  sage: { background: colors.sageSoft, text: colors.sageDeep, border: "#DDE6CC" },
  gold: { background: colors.goldSoft, text: colors.goldInk, border: "#F2E3B4" },
  orange: { background: colors.orangeSoft, text: colors.orangeDeep, border: "#F8D8C8" },
  danger: { background: colors.dangerSoft, text: colors.danger, border: "#F1CFC5" },
  success: { background: colors.successSoft, text: colors.success, border: "#DDE9C8" },
  dark: { background: colors.ink, text: colors.textOnDark, border: colors.ink }
};

export function Badge({
  label,
  tone = "neutral",
  uppercase,
  dot
}: {
  label: string;
  tone?: Tone;
  uppercase?: boolean;
  dot?: boolean;
}) {
  const palette = palettes[tone];
  return (
    <View style={[styles.badge, { backgroundColor: palette.background, borderColor: palette.border }]}>
      {dot ? <View style={[styles.dot, { backgroundColor: palette.text }]} /> : null}
      <AppText
        style={[
          styles.label,
          { color: palette.text },
          uppercase ? { textTransform: "uppercase", letterSpacing: 0.8, fontSize: 9.5 } : null
        ]}
      >
        {label}
      </AppText>
    </View>
  );
}

export function toneForStatus(status: string): Tone {
  switch (status.toUpperCase()) {
    case "COMPLETED":
    case "SENT":
    case "ACTIVE":
    case "CONTACTED":
    case "REPLIED":
      return "success";
    case "RUNNING":
    case "SCHEDULED":
    case "WATCHING":
      return "gold";
    case "PENDING":
    case "DRAFT":
    case "NEW":
    case "PAUSED":
      return "sage";
    case "FAILED":
    case "BOUNCED":
    case "CANCELLED":
    case "CANCELED":
    case "DISMISSED":
    case "PAST_DUE":
      return "danger";
    default:
      return "neutral";
  }
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    alignSelf: "flex-start"
  },
  label: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.3 },
  dot: { width: 5, height: 5, borderRadius: 3 }
});
