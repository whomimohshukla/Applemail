import { useMemo, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@/api/client";
import { researchApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import type { ResumeProfile } from "@/api/types";
import { useToast } from "@/providers/toast";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card, SectionHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/states";
import { pickResume } from "@/lib/pick-resume";
import { colors } from "@/theme";

const emptyProfile: ResumeProfile = {
  fullName: "",
  headline: "",
  currentRole: "",
  email: "",
  phone: "",
  summary: "",
  skills: [],
  roles: [],
  industries: [],
  achievements: [],
  projects: [],
  location: "",
  yearsExperience: null,
  links: { portfolio: "", github: "", linkedin: "", website: "" }
};

const list = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const lines = (value: string[]) => value.join("\n");

type Draft = {
  version: string;
  profile: ResumeProfile;
  skillText: string;
  roleText: string;
  industryText: string;
  achievementText: string;
  projectText: string;
  dirty: boolean;
};

export default function ResumeScreen() {
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const resumeQuery = useQuery({ queryKey: qk.resume, queryFn: researchApi.resume });
  const modelsQuery = useQuery({ queryKey: qk.models, queryFn: researchApi.models });
  const resume = resumeQuery.data?.resume ?? null;

  const [draft, setDraft] = useState<Draft | null>(null);

  const version = resume ? `${resume.fileName}:${resume.updatedAt}` : "";
  const hydrated = useMemo<Draft | null>(() => {
    if (!resume) return null;
    const next = {
      ...emptyProfile,
      ...resume.profile,
      links: { ...emptyProfile.links, ...resume.profile.links }
    };
    return {
      version,
      profile: next,
      skillText: next.skills.join(", "),
      roleText: next.roles.join(", "),
      industryText: next.industries.join(", "),
      achievementText: lines(next.achievements),
      projectText: lines(next.projects),
      dirty: false
    };
  }, [resume, version]);

  // Server data is the source of truth until the person edits a field.
  const form = draft && draft.version === version ? draft : hydrated;

  function update(change: Partial<Draft>) {
    if (!form) return;
    setDraft({ ...form, ...change, dirty: true });
  }

  function patch(profileUpdate: Partial<ResumeProfile>) {
    if (!form) return;
    setDraft({ ...form, profile: { ...form.profile, ...profileUpdate }, dirty: true });
  }

  const save = useMutation({
    mutationFn: () => {
      if (!form) throw new Error("Add a resume first.");
      return researchApi.saveProfile({
        ...form.profile,
        skills: list(form.skillText),
        roles: list(form.roleText),
        industries: list(form.industryText),
        achievements: form.achievementText
          .split("\n")
          .map((item) => item.trim())
          .filter(Boolean),
        projects: form.projectText
          .split("\n")
          .map((item) => item.trim())
          .filter(Boolean)
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.resume });
      setDraft((current) => (current ? { ...current, dirty: false } : current));
      notify("Profile saved. Future emails will use it.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const upload = useMutation({
    mutationFn: async () => {
      const asset = await pickResume();
      if (!asset) return null;
      const model = modelsQuery.data?.models[0]?.id;
      if (!model) throw new Error("No AI model is configured on the server.");
      return researchApi.uploadResume(asset, model);
    },
    onSuccess: (result) => {
      if (!result) return;
      void queryClient.invalidateQueries({ queryKey: qk.resume });
      notify("Resume analysed. Check the details below.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  function confirmReplace() {
    Alert.alert("Replace your resume?", "The new file is analysed and becomes the source of truth for emails.", [
      { text: "Cancel", style: "cancel" },
      { text: "Choose file", onPress: () => upload.mutate() }
    ]);
  }

  return (
    <Screen
      back
      title="Resume profile"
      eyebrow="Your foundation"
      subtitle="Accurate details here mean accurate signatures and grounded emails."
      footer={
        form ? (
          <Button
            size="lg"
            fullWidth
            label={save.isPending ? "Saving…" : form.dirty ? "Save changes" : "Saved"}
            icon={form.dirty ? "checkmark" : "cloud-done-outline"}
            loading={save.isPending}
            disabled={!form.dirty || !form.profile.fullName.trim()}
            onPress={() => save.mutate()}
          />
        ) : (
          <Button
            size="lg"
            fullWidth
            label="Upload resume"
            icon="cloud-upload-outline"
            loading={upload.isPending}
            onPress={() => upload.mutate()}
          />
        )
      }
      keyboard
    >
      {resumeQuery.isLoading ? (
        <SkeletonList rows={4} height={80} />
      ) : resumeQuery.isError ? (
        <ErrorState message={errorMessage(resumeQuery.error)} onRetry={() => resumeQuery.refetch()} />
      ) : !resume ? (
        <EmptyState
          icon="document-attach-outline"
          title="Upload a resume first"
          body="We read your PDF or DOCX once, then you can fine-tune every field here."
          action={{ label: upload.isPending ? "Uploading…" : "Choose a file", onPress: () => upload.mutate() }}
        />
      ) : !form ? (
        <SkeletonList rows={3} height={80} />
      ) : (
        <>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="label" weight="600" numberOfLines={1}>
                  {resume.fileName}
                </AppText>
                <AppText variant="caption" color={colors.textMuted}>
                  Edited details win over the parsed file.
                </AppText>
              </View>
              <Badge label="Parsed" tone="sage" />
            </View>
            <Button
              size="sm"
              variant="secondary"
              label="Replace file"
              icon="swap-horizontal-outline"
              loading={upload.isPending}
              onPress={confirmReplace}
            />
          </Card>

          <SectionHeader title="Identity" />
          <Card style={{ gap: 12 }}>
            <Field
              label="Full name"
              value={form.profile.fullName}
              onChangeText={(value) => patch({ fullName: value })}
              placeholder="Mimoh Shukla"
              maxLength={120}
            />
            <Field
              label="Headline"
              value={form.profile.headline}
              onChangeText={(value) => patch({ headline: value })}
              placeholder="Full-stack engineer building thoughtful products"
              maxLength={200}
            />
            <Field
              label="Current role"
              value={form.profile.currentRole}
              onChangeText={(value) => patch({ currentRole: value })}
              placeholder="Founding Full Stack Engineer"
              helper="Used in your signature. Keep it exactly as you'd write it."
              maxLength={160}
            />
            <View style={styles.two}>
              <Field
                label="Email"
                value={form.profile.email}
                onChangeText={(value) => patch({ email: value })}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="you@example.com"
                containerStyle={{ flex: 1 }}
              />
              <Field
                label="Phone"
                value={form.profile.phone}
                onChangeText={(value) => patch({ phone: value })}
                keyboardType="phone-pad"
                placeholder="+91…"
                containerStyle={{ flex: 1 }}
              />
            </View>
            <View style={styles.two}>
              <Field
                label="Location"
                value={form.profile.location}
                onChangeText={(value) => patch({ location: value })}
                placeholder="Bengaluru, India"
                containerStyle={{ flex: 1 }}
              />
              <Field
                label="Years experience"
                value={form.profile.yearsExperience === null ? "" : String(form.profile.yearsExperience)}
                onChangeText={(value) =>
                  patch({ yearsExperience: value.replace(/\D/g, "") ? Number(value.replace(/\D/g, "")) : null })
                }
                keyboardType="number-pad"
                placeholder="4"
                containerStyle={{ width: 130 }}
              />
            </View>
          </Card>

          <SectionHeader title="Summary" caption="Two or three sentences in your own voice." />
          <Card>
            <Field
              value={form.profile.summary}
              onChangeText={(value) => patch({ summary: value })}
              multiline
              minHeight={140}
              placeholder="What you build, where you've done it, and what you're looking for next."
              maxLength={1200}
            />
          </Card>

          <SectionHeader title="Skills" />
          <Card style={{ gap: 12 }}>
            <Field
              label="Skills"
              value={form.skillText}
              onChangeText={(value) => {
                update({ skillText: value });
              }}
              placeholder="TypeScript, React, Node.js, Postgres"
              helper="Comma separated."
            />
            <Field
              label="Roles"
              value={form.roleText}
              onChangeText={(value) => {
                update({ roleText: value });
              }}
              placeholder="Full-stack engineer, Founding engineer"
              helper="Comma separated."
            />
            <Field
              label="Industries"
              value={form.industryText}
              onChangeText={(value) => {
                update({ industryText: value });
              }}
              placeholder="Developer tools, Fintech"
              helper="Comma separated."
            />
          </Card>

          <SectionHeader title="Proof" caption="One achievement or project per line." />
          <Card style={{ gap: 12 }}>
            <Field
              label="Achievements"
              value={form.achievementText}
              onChangeText={(value) => {
                update({ achievementText: value });
              }}
              multiline
              minHeight={110}
              placeholder={"Cut checkout latency by 38%\nGrew a side project to 4k users"}
            />
            <Field
              label="Projects"
              value={form.projectText}
              onChangeText={(value) => {
                update({ projectText: value });
              }}
              multiline
              minHeight={110}
              placeholder={"ApplyEmail — cold outreach that stays human\nLedger — open-source double-entry accounting"}
            />
          </Card>

          <SectionHeader title="Links" caption="Included in your signature exactly once." />
          <Card style={{ gap: 12 }}>
            {(
              [
                ["portfolio", "Portfolio", "https://your-site.com"],
                ["github", "GitHub", "https://github.com/you"],
                ["linkedin", "LinkedIn", "https://linkedin.com/in/you"],
                ["website", "Website", "https://…"]
              ] as const
            ).map(([key, label, placeholder]) => (
              <Field
                key={key}
                label={label}
                value={form.profile.links?.[key] ?? ""}
                onChangeText={(value) =>
                  patch({ links: { ...(form.profile.links ?? emptyProfile.links), [key]: value } })
                }
                placeholder={placeholder}
                autoCapitalize="none"
                keyboardType="url"
              />
            ))}
          </Card>

          <Card tone="inset">
            <AppText variant="caption" color={colors.textMuted} style={{ lineHeight: 18 }}>
              Your signature is generated on the server at send time: Best regards, your full name, current role, then
              email, phone, GitHub, LinkedIn and portfolio — each exactly once.
            </AppText>
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  two: { flexDirection: "row", gap: 10 }
});
