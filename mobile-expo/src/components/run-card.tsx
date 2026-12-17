import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Card } from "@/components/ui/card";
import { AppText } from "@/components/ui/text";
import { Badge, toneForStatus } from "@/components/ui/badge";
import { colors, radius } from "@/theme";
import { plural, relativeTime, truncate } from "@/lib/format";
import type { ResearchRunSummary } from "@/api/types";

export function RunCard({ run, onPress }: { run: ResearchRunSummary; onPress: () => void }) {
  const icon =
    run.status === "COMPLETED" ? "checkmark-circle" : run.status === "FAILED" ? "alert-circle" : "time-outline";
  const tint =
    run.status === "COMPLETED" ? colors.success : run.status === "FAILED" ? colors.danger : colors.goldInk;

  return (
    <Card onPress={onPress} style={styles.card}>
      <View style={[styles.icon, { backgroundColor: `${tint}14` }]}>
        <Ionicons name={icon} size={18} color={tint} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.top}>
          <AppText variant="label" weight="600" numberOfLines={1} style={{ flex: 1 }}>
            {truncate(run.prompt, 72)}
          </AppText>
          <Badge label={run.status.toLowerCase()} tone={toneForStatus(run.status)} />
        </View>
        <View style={styles.metaRow}>
          <AppText variant="caption" color={colors.textMuted}>
            {plural(run.companyCount, "company", "companies")}
          </AppText>
          <View style={styles.dot} />
          <AppText variant="caption" color={colors.textMuted}>
            {relativeTime(run.createdAt)}
          </AppText>
          <View style={styles.dot} />
          <AppText variant="caption" color={colors.textFaint} numberOfLines={1} style={{ flexShrink: 1 }}>
            {run.modelId.split("/").slice(-1)[0]}
          </AppText>
        </View>
        {run.status === "FAILED" && run.error ? (
          <AppText variant="caption" color={colors.danger} numberOfLines={2}>
            {run.error}
          </AppText>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={15} color={colors.textFaint} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 11 },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 2.5, height: 2.5, borderRadius: 2, backgroundColor: colors.textFaint },
  icon: { width: 36, height: 36, borderRadius: radius.md, alignItems: "center", justifyContent: "center" }
});
