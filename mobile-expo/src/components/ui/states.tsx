import { useEffect, useState } from "react";
import { ActivityIndicator, Animated, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, space } from "@/theme";
import { AppText } from "./text";
import { Button } from "./button";
import { Card } from "./card";

export function LoadingState({ label = "Loading…", compact }: { label?: string; compact?: boolean }) {
  return (
    <View style={[styles.center, compact ? { paddingVertical: 30 } : { flex: 1 }]}>
      <ActivityIndicator color={colors.sageDeep} />
      <AppText variant="caption" color={colors.textMuted}>
        {label}
      </AppText>
    </View>
  );
}

export function ErrorState({
  message,
  onRetry,
  title = "Couldn't load this"
}: {
  message: string;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <Card style={styles.stateCard}>
      <View style={styles.stateIcon}>
        <Ionicons name="cloud-offline-outline" size={19} color={colors.danger} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <AppText variant="label" weight="600">
          {title}
        </AppText>
        <AppText variant="caption" color={colors.textMuted} style={{ lineHeight: 18 }}>
          {message}
        </AppText>
      </View>
      {onRetry ? <Button size="sm" variant="secondary" label="Retry" onPress={onRetry} /> : null}
    </Card>
  );
}

export function EmptyState({
  icon = "sparkles-outline",
  title,
  body,
  action,
  compact
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
  compact?: boolean;
}) {
  return (
    <View style={[styles.empty, compact ? { paddingVertical: 26 } : null]}>
      <View style={styles.emptyHalo}>
        <View style={[styles.emptyIcon, compact ? styles.emptyIconCompact : null]}>
          <Ionicons name={icon} size={compact ? 19 : 24} color={colors.sageDeep} />
        </View>
      </View>
      <View style={{ gap: 6, alignItems: "center" }}>
        <AppText variant="headline" serif align="center" style={{ fontSize: 23 }}>
          {title}
        </AppText>
        {body ? (
          <AppText
            variant="caption"
            color={colors.textMuted}
            align="center"
            style={{ maxWidth: 290, lineHeight: 20, fontSize: 13.5 }}
          >
            {body}
          </AppText>
        ) : null}
      </View>
      {action ? <Button size="sm" label={action.label} iconRight="arrow-forward" onPress={action.onPress} /> : null}
    </View>
  );
}

export function SkeletonRow({ height = 74, index = 0 }: { height?: number; index?: number }) {
  const [pulse] = useState(() => new Animated.Value(0.55));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 760, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 760, useNativeDriver: true })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const widths = [
    ["58%", "86%"],
    ["70%", "48%"],
    ["44%", "76%"]
  ][index % 3]!;

  return (
    <Animated.View style={[styles.skeleton, { height, opacity: pulse }]}>
      <View style={styles.skeletonAvatar} />
      <View style={{ flex: 1, gap: 9 }}>
        <View style={[styles.skeletonLine, { width: widths[0] as `${number}%` }]} />
        <View style={[styles.skeletonLine, { width: widths[1] as `${number}%`, opacity: 0.65 }]} />
      </View>
    </Animated.View>
  );
}

export function SkeletonList({ rows = 4, height }: { rows?: number; height?: number }) {
  return (
    <View style={{ gap: 12 }}>
      {Array.from({ length: rows }).map((_, index) => (
        <SkeletonRow key={index} height={height} index={index} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 24
  },
  stateCard: { flexDirection: "row", alignItems: "center", gap: 12 },
  stateIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.dangerSoft,
    alignItems: "center",
    justifyContent: "center"
  },
  empty: {
    alignItems: "center",
    gap: 16,
    paddingVertical: 46,
    paddingHorizontal: space.lg
  },
  emptyHalo: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.sageWash,
    borderWidth: 1,
    borderColor: "#E4EAD8",
    alignItems: "center",
    justifyContent: "center"
  },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: "#E4EAD8",
    alignItems: "center",
    justifyContent: "center",
    ...shadow.soft
  },
  emptyIconCompact: { width: 46, height: 46, borderRadius: 16 },
  skeleton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    padding: 17,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    backgroundColor: colors.surface
  },
  skeletonAvatar: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surfaceSunken },
  skeletonLine: { height: 10, borderRadius: 6, backgroundColor: colors.lineSoft }
});
