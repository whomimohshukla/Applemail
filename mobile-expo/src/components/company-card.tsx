import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Card } from "@/components/ui/card";
import { AppText } from "@/components/ui/text";
import { Avatar } from "@/components/ui/avatar";
import { Badge, toneForStatus, type Tone } from "@/components/ui/badge";
import { colors, space } from "@/theme";
import { hostOf, truncate } from "@/lib/format";

export function CompanyCard({
  name,
  website,
  industry,
  location,
  description,
  teamSize,
  remoteFriendly,
  score,
  status,
  logoUrl,
  inList,
  onPress
}: {
  name: string;
  website?: string | null;
  industry?: string | null;
  location?: string | null;
  description?: string | null;
  teamSize?: number | null;
  remoteFriendly?: boolean | null;
  score?: number | null;
  status?: string | null;
  logoUrl?: string | null;
  inList?: boolean;
  onPress: () => void;
}) {
  const meta = [industry, location].filter(Boolean).join(" · ");
  const facts = [
    teamSize ? `${teamSize} people` : null,
    remoteFriendly ? "Remote friendly" : null
  ].filter(Boolean) as string[];

  return (
    <Card onPress={onPress} style={styles.card}>
      <View style={styles.top}>
        <Avatar name={name} size={42} url={logoUrl} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.titleRow}>
            <AppText variant="subtitle" numberOfLines={1} style={{ flex: 1 }}>
              {name}
            </AppText>
            {typeof score === "number" ? (
              <View style={styles.score}>
                <AppText style={styles.scoreText}>{score}</AppText>
              </View>
            ) : null}
          </View>
          <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
            {meta || hostOf(website) || "Company"}
          </AppText>
        </View>
      </View>

      {description ? (
        <AppText variant="caption" color={colors.text} style={{ lineHeight: 19 }} numberOfLines={2}>
          {truncate(description, 160)}
        </AppText>
      ) : null}

      <View style={styles.bottom}>
        {status ? <Badge label={status.toLowerCase()} tone={toneForStatus(status) as Tone} /> : null}
        {inList ? (
          <Badge label="In your list" tone="sage" />
        ) : null}
        {facts.map((fact) => (
          <View key={fact} style={styles.fact}>
            <Ionicons
              name={fact === "Remote friendly" ? "globe-outline" : "people-outline"}
              size={11}
              color={colors.textMuted}
            />
            <AppText variant="caption" color={colors.textMuted} style={{ fontSize: 11 }}>
              {fact}
            </AppText>
          </View>
        ))}
        {!status && !inList && facts.length === 0 && hostOf(website) ? (
          <AppText variant="caption" color={colors.textFaint} style={{ fontSize: 11 }}>
            {hostOf(website)}
          </AppText>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  top: { flexDirection: "row", alignItems: "center", gap: 11 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  score: {
    minWidth: 30,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: "#F2E3B4",
    alignItems: "center"
  },
  scoreText: { fontSize: 12, fontWeight: "700", color: colors.goldInk },
  bottom: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space.sm },
  fact: { flexDirection: "row", alignItems: "center", gap: 3 }
});
