import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius } from "@/theme";
import { AppText } from "@/components/ui/text";

type Tone = "sage" | "gold" | "danger" | "orange" | "neutral";

const tones: Record<Tone, { background: string; border: string; icon: string }> = {
  sage: { background: colors.sageSoft, border: "#DDE6CC", icon: colors.sageDeep },
  gold: { background: colors.goldSoft, border: "#F2E3B4", icon: colors.goldInk },
  danger: { background: colors.dangerSoft, border: "#F1CFC5", icon: colors.danger },
  orange: { background: colors.orangeSoft, border: "#F8D8C8", icon: colors.orangeDeep },
  neutral: { background: colors.surfaceMuted, border: colors.line, icon: colors.textMuted }
};

export function InlineNotice({
  title,
  body,
  tone = "sage",
  icon = "information-circle-outline",
  action
}: {
  title: string;
  body?: string;
  tone?: Tone;
  icon?: keyof typeof Ionicons.glyphMap;
  action?: ReactNode;
}) {
  const palette = tones[tone];
  return (
    <View style={[styles.notice, { backgroundColor: palette.background, borderColor: palette.border }]}>
      <Ionicons name={icon} size={17} color={palette.icon} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 3 }}>
        <AppText variant="caption" weight="700" color={palette.icon}>
          {title}
        </AppText>
        {body ? (
          <AppText variant="caption" color={colors.text} style={{ lineHeight: 18 }}>
            {body}
          </AppText>
        ) : null}
        {action ? <View style={{ marginTop: 6 }}>{action}</View> : null}
      </View>
    </View>
  );
}

export function PremiumNotice({ compact }: { compact?: boolean }) {
  return (
    <InlineNotice
      tone="gold"
      icon="lock-closed-outline"
      title="Full Access unlocks emails and sending"
      body={
        compact
          ? undefined
          : "Upgrade to see verified addresses, find contacts, write and send emails from your Gmail account."
      }
    />
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1
  }
});
