import type { ReactNode } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow } from "@/theme";
import { AppText } from "./text";

type Tone = "default" | "sage" | "gold" | "danger" | "ink" | "inset" | "outline";

const toneStyles: Record<Tone, { background: string; border: string; shadow: boolean }> = {
  default: { background: colors.surface, border: colors.line, shadow: true },
  sage: { background: colors.sageWash, border: "#DFE7D1", shadow: false },
  gold: { background: colors.goldSoft, border: "#F1E2B3", shadow: false },
  danger: { background: colors.dangerSoft, border: "#F0CCC2", shadow: false },
  ink: { background: colors.ink, border: colors.ink, shadow: true },
  inset: { background: colors.surfaceMuted, border: colors.lineSoft, shadow: false },
  outline: { background: "transparent", border: colors.line, shadow: false }
};

export function Card({
  children,
  onPress,
  style,
  padded = true,
  tone = "default"
}: {
  children: ReactNode;
  onPress?: () => void;
  style?: ViewStyle;
  padded?: boolean;
  tone?: Tone;
}) {
  const theme = toneStyles[tone];

  const content = (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.background, borderColor: theme.border },
        theme.shadow ? shadow.card : null,
        padded && styles.padded,
        style
      ]}
    >
      {children}
    </View>
  );

  if (!onPress) return content;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        transform: [{ scale: pressed ? 0.988 : 1 }],
        opacity: pressed ? 0.94 : 1
      })}
    >
      {content}
    </Pressable>
  );
}

export function SectionHeader({
  title,
  caption,
  action,
  style
}: {
  title: string;
  caption?: string;
  action?: ReactNode;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.sectionHeader, style]}>
      <View style={{ flex: 1, gap: 3 }}>
        <AppText variant="headline" serif style={styles.sectionTitle}>
          {title}
        </AppText>
        {caption ? (
          <AppText variant="caption" color={colors.textMuted}>
            {caption}
          </AppText>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  icon,
  right,
  onPress,
  danger,
  last
}: {
  title: string;
  subtitle?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  right?: ReactNode;
  onPress?: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        styles.row,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.lineSoft },
        pressed && onPress ? { backgroundColor: colors.surfaceMuted } : null
      ]}
    >
      {icon ? (
        <View style={[styles.rowIcon, danger ? { backgroundColor: colors.dangerSoft } : null]}>
          <Ionicons name={icon} size={17} color={danger ? colors.danger : colors.sageDeep} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="label" weight="600" color={danger ? colors.danger : colors.ink}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" color={colors.textMuted} numberOfLines={2}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={16} color={colors.textFaint} /> : null)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1
  },
  padded: { padding: 18 },
  sectionHeader: { flexDirection: "row", alignItems: "flex-end", gap: 12, paddingTop: 4 },
  sectionTitle: { fontSize: 24, lineHeight: 30, letterSpacing: -0.4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.sageSoft
  }
});
