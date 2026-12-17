import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/keys";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { colors, radius } from "@/theme";

export default function GmailConnectedScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ status?: string; reason?: string }>();
  const success = String(params.status ?? "") === "success";

  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: qk.emailAccount });
  }, [queryClient]);

  return (
    <Screen scroll={false}>
      <View style={styles.center}>
        <Card style={styles.card}>
          <View style={[styles.icon, { backgroundColor: success ? colors.sageSoft : colors.dangerSoft }]}>
            <Ionicons
              name={success ? "checkmark" : "alert-circle-outline"}
              size={26}
              color={success ? colors.sageDeep : colors.danger}
            />
          </View>
          <View style={{ gap: 5, alignItems: "center" }}>
            <AppText variant="headline">{success ? "Gmail is connected" : "Gmail didn't connect"}</AppText>
            <AppText variant="caption" color={colors.textMuted} align="center" style={{ lineHeight: 19 }}>
              {success
                ? "You're ready to send outreach, follow-ups and campaigns from your own inbox."
                : `Something interrupted the connection${params.reason ? ` (${String(params.reason).replace(/_/g, " ")})` : ""}. Try again from Settings.`}
            </AppText>
          </View>
          <Button
            label="Back to Settings"
            fullWidth
            onPress={() => router.replace("/(app)/(tabs)/settings")}
          />
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", padding: 20 },
  card: { gap: 16, alignItems: "center", paddingVertical: 28 },
  icon: {
    width: 58,
    height: 58,
    borderRadius: radius.xl,
    alignItems: "center",
    justifyContent: "center"
  }
});
