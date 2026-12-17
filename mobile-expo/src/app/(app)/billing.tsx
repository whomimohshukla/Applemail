import { Alert, Linking, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorMessage, WEB_ORIGIN } from "@/api/client";
import { billingApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import { useToast } from "@/providers/toast";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, toneForStatus } from "@/components/ui/badge";
import { ErrorState, SkeletonList } from "@/components/ui/states";
import { InlineNotice } from "@/components/notices";
import { colors, radius } from "@/theme";
import { dateTime } from "@/lib/format";

const defaultBenefits = [
  "Verified contact emails and phone numbers",
  "AI emails written from your resume and the company",
  "Automatic, single follow-ups",
  "Campaigns with per-recipient drafts",
  "Resume attachments and plain-text signatures"
];

export default function BillingScreen() {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const summaryQuery = useQuery({ queryKey: qk.billing, queryFn: billingApi.summary });
  const summary = summaryQuery.data;

  const checkout = useMutation({
    mutationFn: billingApi.checkout,
    onSuccess: async (result) => {
      if (result.demo) {
        await queryClient.invalidateQueries({ queryKey: qk.billing });
        notify("Full Access unlocked.", "success");
        return;
      }
      await Linking.openURL(`${WEB_ORIGIN}/billing`).catch(() => undefined);
      notify("Finish the payment in the browser, then come back and refresh.", "info");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const cancel = useMutation({
    mutationFn: billingApi.cancel,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.billing });
      notify("Subscription cancelled. Access continues until the period ends.", "info");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  function confirmCancel() {
    Alert.alert("Cancel Full Access?", "You keep access until the end of the current period, then move to the free plan.", [
      { text: "Keep it", style: "cancel" },
      { text: "Cancel plan", style: "destructive", onPress: () => cancel.mutate() }
    ]);
  }

  return (
    <Screen
      back
      title="Plan"
      eyebrow="Billing"
      subtitle="Simple access. No per-email fees."
      refreshing={summaryQuery.isRefetching}
      onRefresh={() => summaryQuery.refetch()}
    >
      {summaryQuery.isLoading ? (
        <SkeletonList rows={2} height={140} />
      ) : summaryQuery.isError ? (
        <ErrorState message={errorMessage(summaryQuery.error)} onRetry={() => summaryQuery.refetch()} />
      ) : !summary ? null : (
        <>
          <Card tone={summary.premium ? "sage" : "gold"} style={{ gap: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, gap: 3 }}>
                <AppText variant="eyebrow" color={summary.premium ? colors.sageDeep : colors.goldInk}>
                  Current plan
                </AppText>
                <AppText variant="title">{summary.planName}</AppText>
              </View>
              <Badge label={summary.status.toLowerCase()} tone={toneForStatus(summary.status)} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
              <AppText variant="display">${summary.priceUsd}</AppText>
              <AppText variant="caption" color={colors.textMuted} style={{ paddingBottom: 7 }}>
                / {summary.interval}
              </AppText>
            </View>
            {summary.currentPeriodEnd ? (
              <AppText variant="caption" color={colors.textMuted}>
                {summary.status === "CANCELED" ? "Access ends" : "Renews"} {dateTime(summary.currentPeriodEnd)}
              </AppText>
            ) : null}
            {summary.premium ? (
              <Button
                size="sm"
                variant="secondary"
                label={summary.status === "CANCELED" ? "Plan cancelled" : "Cancel plan"}
                disabled={summary.status === "CANCELED" || cancel.isPending}
                loading={cancel.isPending}
                onPress={confirmCancel}
              />
            ) : (
              <Button
                size="lg"
                fullWidth
                label={checkout.isPending ? "Starting…" : `Get Full Access · $${summary.priceUsd}/mo`}
                icon="sparkles"
                loading={checkout.isPending}
                onPress={() => checkout.mutate()}
              />
            )}
          </Card>

          {!summary.premium ? (
            <InlineNotice
              tone="gold"
              icon="lock-open-outline"
              title="What unlocks with Full Access"
              body="Everything you need from first search to follow-up."
            />
          ) : null}

          <Card style={{ gap: 11 }}>
            {(summary.benefits?.length ? summary.benefits : defaultBenefits).map((benefit) => (
              <View key={benefit} style={styles.benefit}>
                <View style={styles.check}>
                  <Ionicons name="checkmark" size={12} color={colors.sageInk} />
                </View>
                <AppText variant="caption" color={colors.text} style={{ flex: 1, lineHeight: 19 }}>
                  {benefit}
                </AppText>
              </View>
            ))}
          </Card>

          <Card tone="inset" style={{ gap: 6 }}>
            <AppText variant="caption" weight="700">
              Payments
            </AppText>
            <AppText variant="caption" color={colors.textMuted} style={{ lineHeight: 18 }}>
              {summary.checkoutMode === "razorpay"
                ? "Checkout runs in a secure browser with Razorpay. Card details never touch ApplyEmail."
                : "Payments are running in demo mode on this server, so activating Full Access is instant."}
            </AppText>
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  benefit: { flexDirection: "row", gap: 9, alignItems: "flex-start" },
  check: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
    backgroundColor: colors.sageSoft,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1
  }
});
