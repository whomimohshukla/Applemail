import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { errorMessage } from "@/api/client";
import { researchApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, toneForStatus } from "@/components/ui/badge";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/states";
import { CompanyCard } from "@/components/company-card";
import { InlineNotice } from "@/components/notices";
import { colors, radius } from "@/theme";
import { dateTime, plural } from "@/lib/format";

export default function RunScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const runId = String(params.id ?? "");

  const runQuery = useQuery({
    queryKey: qk.run(runId),
    queryFn: () => researchApi.runById(runId),
    enabled: Boolean(runId),
    refetchInterval: (query) => (query.state.data?.run.status === "PENDING" ? 5000 : false)
  });

  const run = runQuery.data?.run;

  return (
    <Screen
      back
      eyebrow="Search"
      title={run ? plural(run.companies.length, "company", "companies") : "Search"}
      subtitle={run ? `${run.modelId.split("/").slice(-1)[0]} · ${dateTime(run.createdAt)}` : undefined}
      refreshing={runQuery.isRefetching}
      onRefresh={() => runQuery.refetch()}
    >
      {runQuery.isLoading ? (
        <SkeletonList rows={4} height={130} />
      ) : runQuery.isError ? (
        <ErrorState message={errorMessage(runQuery.error)} onRetry={() => runQuery.refetch()} />
      ) : !run ? (
        <EmptyState icon="compass-outline" title="Search not found" />
      ) : (
        <>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <AppText variant="label" weight="700" style={{ flex: 1 }}>
                Your prompt
              </AppText>
              <Badge label={run.status.toLowerCase()} tone={toneForStatus(run.status)} />
            </View>
            <AppText variant="caption" color={colors.text} style={{ lineHeight: 20 }}>
              {run.prompt}
            </AppText>
            <View style={styles.metaRow}>
              <Meta icon="layers-outline" label={`${run.filters.resultLimit} results`} />
              {run.filters.remoteFriendly ? <Meta icon="globe-outline" label="Remote" /> : null}
              {run.filters.maxTeamSize ? <Meta icon="people-outline" label={`≤ ${run.filters.maxTeamSize}`} /> : null}
              {run.filters.industries.length ? (
                <Meta icon="briefcase-outline" label={run.filters.industries.slice(0, 2).join(", ")} />
              ) : null}
            </View>
          </Card>

          {run.status === "PENDING" ? (
            <Card tone="gold" style={{ gap: 10, alignItems: "center", paddingVertical: 26 }}>
              <ActivityIndicator color={colors.goldInk} />
              <AppText variant="label" weight="600">
                Still researching…
              </AppText>
              <AppText variant="caption" color={colors.textMuted} align="center" style={{ maxWidth: 290 }}>
                This page refreshes every few seconds. You can go back and keep using the app.
              </AppText>
            </Card>
          ) : null}

          {run.status === "FAILED" ? (
            <InlineNotice
              tone="danger"
              icon="alert-circle-outline"
              title="This search didn't finish"
              body={run.error ?? "Try again with a slightly shorter prompt."}
              action={
                <Button size="sm" variant="secondary" label="Run another search" onPress={() => router.back()} />
              }
            />
          ) : null}

          {run.status === "COMPLETED" && run.companies.length === 0 ? (
            <EmptyState
              icon="search-outline"
              title="No companies matched"
              body="Try a broader prompt, or loosen the filters and run it again."
              action={{ label: "Back to research", onPress: () => router.back() }}
            />
          ) : null}

          {run.companies.length ? (
            <View style={{ gap: 10 }}>
              {run.companies.map((company) => (
                <CompanyCard
                  key={company.id}
                  name={company.name}
                  website={company.website}
                  industry={company.industry}
                  location={company.location}
                  description={company.fitReason || company.description}
                  teamSize={company.teamSize}
                  remoteFriendly={company.remoteFriendly}
                  score={company.score}
                  status={company.lead?.status}
                  logoUrl={company.enrichment?.logoUrl}
                  inList={Boolean(company.leadId)}
                  onPress={() => {
                    if (company.leadId) router.push(`/company/${company.leadId}`);
                  }}
                />
              ))}
            </View>
          ) : null}
        </>
      )}
    </Screen>
  );
}

function Meta({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  return (
    <View style={styles.meta}>
      <Ionicons name={icon} size={11} color={colors.textMuted} />
      <AppText variant="caption" color={colors.textMuted} style={{ fontSize: 10.5 }}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted
  }
});
