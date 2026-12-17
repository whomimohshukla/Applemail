import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  View
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@/api/client";
import { researchApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import type { ResearchFilters, ResearchModel } from "@/api/types";
import { useAuth } from "@/providers/auth";
import { useToast } from "@/providers/toast";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card, SectionHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/states";
import { InlineNotice } from "@/components/notices";
import { RunCard } from "@/components/run-card";
import { pickResume } from "@/lib/pick-resume";
import { colors, radius, space } from "@/theme";
import { plural } from "@/lib/format";

const stages = [
  "Reading your resume…",
  "Searching the web…",
  "Checking company websites…",
  "Scoring the best matches…",
  "Sealing duplicates…",
  "Writing the shortlist…"
];

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

const defaultFilters: ResearchFilters = {
  maxTeamSize: null,
  industries: [],
  locations: [],
  remoteFriendly: false,
  resultLimit: 8
};

export default function ResearchScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const modelsQuery = useQuery({ queryKey: qk.models, queryFn: researchApi.models });
  const resumeQuery = useQuery({ queryKey: qk.resume, queryFn: researchApi.resume });
  const prefsQuery = useQuery({ queryKey: qk.preferences, queryFn: researchApi.preferences });
  const runsQuery = useQuery({ queryKey: qk.runs, queryFn: researchApi.runs });

  const [prompt, setPrompt] = useState("");
  const [promptTouched, setPromptTouched] = useState(false);
  const [modelId, setModelId] = useState<string | null>(null);
  const [filterEdits, setFilterEdits] = useState<Partial<ResearchFilters>>({});
  const [showFilters, setShowFilters] = useState(false);
  const [industryText, setIndustryText] = useState<string | null>(null);
  const [locationText, setLocationText] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [stage, setStage] = useState(0);

  const resume = resumeQuery.data?.resume ?? null;
  const models = modelsQuery.data?.models ?? [];
  const aiReady = modelsQuery.data?.aiConfigured ?? true;
  const searchReady = modelsQuery.data?.searchConfigured ?? true;

  // Derived state keeps the form in sync with the server without extra renders.
  const savedFilters = prefsQuery.data?.preferences;
  const filters = useMemo<ResearchFilters>(
    () => ({ ...(savedFilters ?? defaultFilters), ...filterEdits }),
    [savedFilters, filterEdits]
  );
  const industryValue = industryText ?? (savedFilters?.industries ?? []).join(", ");
  const locationValue = locationText ?? (savedFilters?.locations ?? []).join(", ");
  const effectivePrompt = promptTouched ? prompt : prompt || resume?.suggestedPrompt || "";
  const effectiveModelId = modelId ?? models[0]?.id ?? null;

  const effectiveFilters = useMemo<ResearchFilters>(
    () => ({
      ...filters,
      industries: industryValue
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
      locations: locationValue
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    }),
    [filters, industryValue, locationValue]
  );

  const runMutation = useMutation({
    onMutate: () => {
      setElapsed(0);
      setStage(0);
    },
    mutationFn: async () => {
      if (!effectiveModelId) throw new Error("Choose a model first.");
      await researchApi.savePreferences(effectiveFilters);
      return researchApi.run({
        prompt: effectivePrompt.trim(),
        modelId: effectiveModelId,
        filters: effectiveFilters
      });
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: qk.runs });
      void queryClient.invalidateQueries({ queryKey: qk.leads });
      void queryClient.invalidateQueries({ queryKey: qk.preferences });
      notify(`Found ${plural(result.run.companies.length, "company", "companies")}.`, "success");
      router.push(`/runs/${result.run.id}`);
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  useEffect(() => {
    if (!runMutation.isPending) return;
    const started = Date.now();
    const ticker = setInterval(() => {
      const seconds = Math.floor((Date.now() - started) / 1000);
      setElapsed(seconds);
      setStage(Math.min(stages.length - 1, Math.floor(seconds / 14)));
    }, 1000);
    return () => clearInterval(ticker);
  }, [runMutation.isPending]);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      const asset = await pickResume();
      if (!asset) return null;
      const model = effectiveModelId;
      if (!model) throw new Error("Add an AI model key on the server before uploading a resume.");
      return researchApi.uploadResume(asset, model);
    },
    onSuccess: (result) => {
      if (!result) return;
      void queryClient.invalidateQueries({ queryKey: qk.resume });
      setPromptTouched(false);
      notify("Resume analysed and saved.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const canRun =
    effectivePrompt.trim().length >= 12 && Boolean(effectiveModelId) && aiReady && searchReady && !runMutation.isPending;

  return (
    <Screen
      onRefresh={async () => {
        await Promise.all([
          resumeQuery.refetch(),
          runsQuery.refetch(),
          modelsQuery.refetch()
        ]);
      }}
      refreshing={
        (resumeQuery.isRefetching || runsQuery.isRefetching) && !runMutation.isPending
      }
    >
      <View style={styles.hero}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="eyebrow" color={colors.sageDeep}>
            {greeting()}
          </AppText>
          <AppText variant="title" numberOfLines={1}>
            {user?.name?.split(" ")[0] ?? "there"}
          </AppText>
          <AppText variant="caption" color={colors.textMuted}>
            Let’s find companies worth writing to.
          </AppText>
        </View>
        <Pressable onPress={() => router.push("/assistant")} style={styles.iconButton} hitSlop={6}>
          <Ionicons name="chatbubble-ellipses-outline" size={19} color={colors.ink} />
        </Pressable>
        <Pressable onPress={() => router.push("/(app)/(tabs)/settings")} hitSlop={6}>
          <Avatar name={user?.name ?? "You"} size={38} />
        </Pressable>
      </View>

      {resumeQuery.isLoading ? (
        <SkeletonList rows={1} height={104} />
      ) : resumeQuery.isError ? (
        <ErrorState message={errorMessage(resumeQuery.error)} onRetry={() => resumeQuery.refetch()} />
      ) : resume ? (
        <Card tone="sage" style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", gap: 11, alignItems: "center" }}>
            <View style={styles.fileIcon}>
              <Ionicons name="document-text-outline" size={19} color={colors.sageDeep} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label" weight="600" numberOfLines={1}>
                {resume.profile.fullName || resume.fileName}
              </AppText>
              <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
                {resume.profile.currentRole || resume.profile.headline || resume.fileName}
              </AppText>
            </View>
            <Badge label="Resume ready" tone="sage" />
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button
              size="sm"
              variant="secondary"
              label="Edit profile"
              icon="create-outline"
              onPress={() => router.push("/resume")}
            />
            <Button
              size="sm"
              variant="ghost"
              label="Replace file"
              icon="cloud-upload-outline"
              loading={uploadMutation.isPending}
              onPress={() => uploadMutation.mutate()}
            />
          </View>
        </Card>
      ) : (
        <InlineNotice
          tone="gold"
          icon="document-attach-outline"
          title="Add your resume to start"
          body="We read it once to learn your role, skills and links, then tailor every email from it. PDF or DOCX, up to 8 MB."
          action={
            <Button
              size="sm"
              label="Upload resume"
              icon="cloud-upload-outline"
              loading={uploadMutation.isPending}
              onPress={() => uploadMutation.mutate()}
            />
          }
        />
      )}

      {!aiReady || !searchReady ? (
        <InlineNotice
          tone="danger"
          icon="construct-outline"
          title="Research isn’t configured yet"
          body="Add an AI key and a search key to server/.env, then restart the API."
        />
      ) : null}

      <Card style={{ gap: space.md }}>
        <View style={{ gap: 3 }}>
          <AppText variant="headline">Find companies</AppText>
          <AppText variant="caption" color={colors.textMuted}>
            Describe the kind of team and role you want. Be specific about stage, industry and location.
          </AppText>
        </View>

        <Field
          value={effectivePrompt}
          onChangeText={(value) => {
            setPrompt(value);
            setPromptTouched(true);
          }}
          placeholder="Seed-stage fintechs in Bangalore hiring full-stack engineers…"
          multiline
          minHeight={148}
          editable={!runMutation.isPending}
        />

        <View style={{ gap: 7 }}>
          <AppText variant="caption" weight="600" color={colors.textMuted}>
            Model
          </AppText>
          <View style={styles.chips}>
            {models.length === 0 ? (
              <AppText variant="caption" color={colors.textFaint}>
                No models configured on the server.
              </AppText>
            ) : (
              models.map((model: ResearchModel) => {
                const active = model.id === effectiveModelId;
                return (
                  <Pressable
                    key={model.id}
                    onPress={() => setModelId(model.id)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <AppText variant="caption" weight={active ? "700" : "500"} color={active ? colors.sageInk : colors.textMuted}>
                      {model.label}
                    </AppText>
                    <AppText variant="caption" color={active ? colors.sageDeep : colors.textFaint} style={{ fontSize: 10 }}>
                      {model.provider}
                    </AppText>
                  </Pressable>
                );
              })
            )}
          </View>
        </View>

        <Pressable onPress={() => setShowFilters((value) => !value)} style={styles.filterToggle} hitSlop={6}>
          <Ionicons name="options-outline" size={15} color={colors.sageDeep} />
          <AppText variant="caption" weight="600" color={colors.sageDeep} style={{ flex: 1 }}>
            {showFilters ? "Hide filters" : "Filters"}
          </AppText>
          <AppText variant="caption" color={colors.textMuted}>
            {effectiveFilters.resultLimit} results
            {effectiveFilters.remoteFriendly ? " · remote" : ""}
          </AppText>
          <Ionicons name={showFilters ? "chevron-up" : "chevron-down"} size={14} color={colors.textFaint} />
        </Pressable>

        {showFilters ? (
          <View style={{ gap: space.md }}>
            <Field
              label="Industries"
              value={industryValue}
              onChangeText={setIndustryText}
              placeholder="Fintech, Developer tools"
              helper="Comma separated. Leave blank for any."
            />
            <Field
              label="Locations"
              value={locationValue}
              onChangeText={setLocationText}
              placeholder="Bangalore, Remote (India)"
              helper="Comma separated."
            />
            <Field
              label="Max team size"
              value={filters.maxTeamSize ? String(filters.maxTeamSize) : ""}
              onChangeText={(value) =>
                setFilterEdits((current) => ({
                  ...current,
                  maxTeamSize: value.replace(/\D/g, "") ? Number(value.replace(/\D/g, "")) : null
                }))
              }
              placeholder="150"
              keyboardType="number-pad"
              helper="Counts everyone, not just engineers."
            />
            <View style={styles.switchRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="label" weight="600">
                  Remote friendly
                </AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  Prefer teams that hire remotely.
                </AppText>
              </View>
              <Switch
                value={filters.remoteFriendly}
                onValueChange={(value) =>
                  setFilterEdits((current) => ({ ...current, remoteFriendly: value }))
                }
                trackColor={{ false: colors.line, true: colors.sage }}
                thumbColor={colors.surface}
                ios_backgroundColor={colors.line}
              />
            </View>
            <View style={styles.switchRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="label" weight="600">
                  Results
                </AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  How many companies to shortlist.
                </AppText>
              </View>
              <View style={styles.stepper}>
                <Pressable
                  hitSlop={8}
                  onPress={() =>
                    setFilterEdits((current) => ({
                      ...current,
                      resultLimit: Math.max((current.resultLimit ?? filters.resultLimit) - 1, 3)
                    }))
                  }
                  style={styles.stepButton}
                >
                  <Ionicons name="remove" size={15} color={colors.ink} />
                </Pressable>
                <AppText variant="label" weight="700" style={{ minWidth: 26, textAlign: "center" }}>
                  {filters.resultLimit}
                </AppText>
                <Pressable
                  hitSlop={8}
                  onPress={() =>
                    setFilterEdits((current) => ({
                      ...current,
                      resultLimit: Math.min((current.resultLimit ?? filters.resultLimit) + 1, 20)
                    }))
                  }
                  style={styles.stepButton}
                >
                  <Ionicons name="add" size={15} color={colors.ink} />
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}

        <Button
          label={runMutation.isPending ? "Researching…" : "Find companies"}
          icon="search"
          size="lg"
          fullWidth
          disabled={!canRun}
          loading={runMutation.isPending}
          onPress={() => runMutation.mutate()}
        />
        <AppText variant="caption" color={colors.textFaint} align="center">
          Usually takes 1–3 minutes. You can leave this screen while it runs.
        </AppText>

        {runMutation.isPending ? (
          <View style={styles.progress}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <ActivityIndicator size="small" color={colors.sageDeep} />
              <AppText variant="caption" weight="600" color={colors.sageDeep} style={{ flex: 1 }}>
                {stages[stage]}
              </AppText>
              <AppText variant="caption" color={colors.textMuted}>
                {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
              </AppText>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.min(92, 8 + elapsed * 0.9)}%` }]} />
            </View>
          </View>
        ) : null}
      </Card>

      <SectionHeader
        title="Recent runs"
        caption="Every search keeps the companies it found."
        action={
          runsQuery.data?.runs.length ? (
            <Button
              size="sm"
              variant="ghost"
              label="Refresh"
              icon="refresh"
              onPress={() => runsQuery.refetch()}
            />
          ) : undefined
        }
      />

      {runsQuery.isLoading ? (
        <SkeletonList rows={3} />
      ) : runsQuery.isError ? (
        <ErrorState message={errorMessage(runsQuery.error)} onRetry={() => runsQuery.refetch()} />
      ) : !runsQuery.data?.runs.length ? (
        <EmptyState
          compact
          icon="compass-outline"
          title="No searches yet"
          body="Your first search will appear here with everyone it found."
        />
      ) : (
        <View style={{ gap: 10 }}>
          {runsQuery.data.runs.slice(0, 6).map((run) => (
            <RunCard key={run.id} run={run} onPress={() => router.push(`/runs/${run.id}`)} />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center"
  },
  fileIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center"
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceMuted,
    gap: 1
  },
  chipActive: { borderColor: colors.sage, backgroundColor: colors.sageSoft },
  filterToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.lineSoft
  },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: 3
  },
  stepButton: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceMuted
  },
  progress: {
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.sageSoft,
    borderWidth: 1,
    borderColor: "#DDE6CC"
  },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: "#DDE6CC", overflow: "hidden" },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: colors.sageDeep }
});
