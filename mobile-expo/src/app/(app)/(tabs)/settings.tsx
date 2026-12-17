import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import Constants from "expo-constants";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "@/api/client";
import { billingApi, integrationsApi, researchApi, userApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import { useAuth } from "@/providers/auth";
import { useToast } from "@/providers/toast";
import { Screen } from "@/components/ui/screen";
import { AppText, Wordmark } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card, ListRow, SectionHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { InlineNotice } from "@/components/notices";
import { pickResume } from "@/lib/pick-resume";
import { colors, radius, space } from "@/theme";
import { dateTime } from "@/lib/format";

export default function SettingsScreen() {
  const router = useRouter();
  const { user, signOut, updateUser } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [name, setName] = useState(user?.name ?? "");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [contactOutKey, setContactOutKey] = useState("");

  const emailQuery = useQuery({ queryKey: qk.emailAccount, queryFn: integrationsApi.email });
  const billingQuery = useQuery({ queryKey: qk.billing, queryFn: billingApi.summary });
  const resumeQuery = useQuery({ queryKey: qk.resume, queryFn: researchApi.resume });
  const modelsQuery = useQuery({ queryKey: qk.models, queryFn: researchApi.models });
  const contactOutQuery = useQuery({
    queryKey: qk.contactOutKey,
    queryFn: integrationsApi.contactOutKey,
    enabled: showAdvanced
  });

  const saveName = useMutation({
    mutationFn: () => userApi.updateName(name.trim()),
    onSuccess: (result) => {
      updateUser(result.user);
      notify("Name updated.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const connectGmail = useMutation({
    mutationFn: async () => {
      const { authUrl } = await integrationsApi.gmailAuthUrl();
      return WebBrowser.openAuthSessionAsync(authUrl, "applyemail://gmail-connected");
    },
    onSuccess: async (result) => {
      if (result.type !== "success") {
        notify("Gmail connection was closed before it finished.", "info");
        return;
      }
      const callback = result.url ?? "";
      await queryClient.invalidateQueries({ queryKey: qk.emailAccount });
      if (callback.includes("status=success")) {
        notify("Gmail connected.", "success");
        return;
      }
      const reason = /[?&]reason=([^&]+)/.exec(callback)?.[1]?.replace(/_/g, " ");
      notify(
        reason ? `Gmail didn't connect: ${decodeURIComponent(reason)}.` : "Gmail didn't connect. Try again.",
        "error"
      );
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const disconnect = useMutation({
    mutationFn: integrationsApi.disconnect,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.emailAccount });
      notify("Gmail disconnected.", "info");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const refresh = useMutation({
    mutationFn: integrationsApi.refresh,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.emailAccount });
      notify("Connection refreshed.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const uploadResume = useMutation({
    mutationFn: async () => {
      const asset = await pickResume();
      if (!asset) return null;
      const model = modelsQuery.data?.models[0]?.id;
      if (!model) throw new Error("No AI model is configured on the server.");
      return researchApi.uploadResume(asset, model);
    },
    onSuccess: async (result) => {
      if (!result) return;
      await queryClient.invalidateQueries({ queryKey: qk.resume });
      notify("Resume replaced.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const saveContactOut = useMutation({
    mutationFn: () => integrationsApi.saveContactOutKey(contactOutKey.trim()),
    onSuccess: async () => {
      setContactOutKey("");
      await queryClient.invalidateQueries({ queryKey: qk.contactOutKey });
      notify("ContactOut key saved.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const deleteAccount = useMutation({
    mutationFn: userApi.deleteAccount,
    onSuccess: async () => {
      notify("Account deleted.", "info");
      await signOut();
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const account = emailQuery.data?.account;
  const billing = billingQuery.data;
  const resume = resumeQuery.data?.resume;

  function confirmDisconnect() {
    Alert.alert("Disconnect Gmail?", "You can reconnect any time. Campaigns will pause until you do.", [
      { text: "Cancel", style: "cancel" },
      { text: "Disconnect", style: "destructive", onPress: () => disconnect.mutate() }
    ]);
  }

  function confirmDelete() {
    Alert.alert(
      "Delete your account?",
      "This removes your resume, companies, contacts, campaigns and sent history. It cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete everything", style: "destructive", onPress: () => deleteAccount.mutate() }
      ]
    );
  }

  return (
    <Screen
      title="You"
      subtitle={user?.email}
      refreshing={emailQuery.isRefetching || billingQuery.isRefetching}
      onRefresh={async () => {
        await Promise.all([emailQuery.refetch(), billingQuery.refetch(), resumeQuery.refetch()]);
      }}
    >
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Avatar name={user?.name ?? "You"} size={48} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="subtitle" numberOfLines={1}>
              {user?.name}
            </AppText>
            <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
              {user?.email}
            </AppText>
          </View>
          {billing?.premium ? <Badge label="Full Access" tone="gold" /> : <Badge label="Free plan" tone="neutral" />}
        </View>
        <Field label="Display name" value={name} onChangeText={setName} placeholder="Your name" />
        <Button
          size="sm"
          variant="secondary"
          label="Save name"
          disabled={!name.trim() || name.trim() === user?.name || saveName.isPending}
          loading={saveName.isPending}
          onPress={() => saveName.mutate()}
        />
      </Card>

      <SectionHeader title="Sending" caption="Outreach goes out from your own Gmail account." />
      <Card style={{ gap: 12 }}>
        <View style={styles.connectionRow}>
          <View style={[styles.connectionIcon, { backgroundColor: account ? colors.sageSoft : colors.goldSoft }]}>
            <Ionicons name="mail-outline" size={19} color={account ? colors.sageDeep : colors.goldInk} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label" weight="600">
              {account?.email ?? "Gmail not connected"}
            </AppText>
            <AppText variant="caption" color={colors.textMuted}>
              {account
                ? account.needsRefresh
                  ? "The token needs a refresh — reconnect if sending fails."
                  : "Ready to send."
                : "Connect to send emails, follow-ups and campaigns."}
            </AppText>
          </View>
          {account ? <Badge label="Connected" tone="success" dot /> : <Badge label="Action needed" tone="gold" />}
        </View>

        {emailQuery.isError ? (
          <InlineNotice tone="danger" title="Couldn't check your mailbox" body={errorMessage(emailQuery.error)} />
        ) : null}

        {account ? (
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Button
              size="sm"
              variant="secondary"
              label="Reconnect"
              icon="link-outline"
              loading={connectGmail.isPending}
              onPress={() => connectGmail.mutate()}
            />
            <Button
              size="sm"
              variant="ghost"
              label="Refresh token"
              icon="refresh"
              loading={refresh.isPending}
              onPress={() => refresh.mutate()}
            />
            <Button size="sm" variant="danger" label="Disconnect" onPress={confirmDisconnect} />
          </View>
        ) : (
          <>
            <Button
              size="lg"
              fullWidth
              label={connectGmail.isPending ? "Opening Google…" : "Connect Gmail"}
              icon="logo-google"
              loading={connectGmail.isPending}
              onPress={() => connectGmail.mutate()}
            />
            <AppText variant="caption" color={colors.textFaint}>
              Google may show a “this app isn’t verified” screen while the OAuth app is in testing. Choose Advanced →
              continue, then allow Gmail access.
            </AppText>
          </>
        )}

        {emailQuery.data?.oauth?.clientId ? (
          <Pressable onPress={() => setShowAdvanced((value) => !value)} style={styles.advancedToggle}>
            <Ionicons name="construct-outline" size={14} color={colors.textMuted} />
            <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
              OAuth client · {emailQuery.data.oauth.clientId.slice(0, 18)}…
            </AppText>
            <Ionicons name={showAdvanced ? "chevron-up" : "chevron-down"} size={13} color={colors.textFaint} />
          </Pressable>
        ) : null}
        {showAdvanced ? (
          <AppText variant="caption" color={colors.textFaint} style={{ lineHeight: 18 }}>
            Redirect URI: {emailQuery.data?.oauth?.redirectUri}
          </AppText>
        ) : null}
      </Card>

      <SectionHeader title="Resume" caption="Used for grounding every email and your signature." />
      <Card style={{ gap: 10 }}>
        <ListRow
          icon="document-text-outline"
          title={resume?.fileName ?? "No resume yet"}
          subtitle={
            resume
              ? `${resume.profile.currentRole || resume.profile.headline || "Profile ready"} · updated ${dateTime(resume.updatedAt)}`
              : "Upload a PDF or DOCX to unlock research and drafting."
          }
          onPress={() => router.push("/resume")}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button
            size="sm"
            variant="secondary"
            label={resume ? "Replace file" : "Upload resume"}
            icon="cloud-upload-outline"
            loading={uploadResume.isPending}
            onPress={() => uploadResume.mutate()}
          />
          {resume ? (
            <Button
              size="sm"
              variant="ghost"
              label="Edit details"
              icon="create-outline"
              onPress={() => router.push("/resume")}
            />
          ) : null}
        </View>
      </Card>

      <SectionHeader title="Plan" caption="Full Access unlocks contacts and sending." />
      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="subtitle">{billing?.planName ?? (billingQuery.isLoading ? "Loading…" : "Plan")}</AppText>
            <AppText variant="caption" color={colors.textMuted}>
              {billing?.premium
                ? billing.currentPeriodEnd
                  ? `Renews ${dateTime(billing.currentPeriodEnd)}`
                  : "Active"
                : "Contact emails and sending are limited."}
            </AppText>
          </View>
          <Button size="sm" label={billing?.premium ? "Manage" : "Upgrade"} onPress={() => router.push("/billing")} />
        </View>
        {billing?.benefits?.length ? (
          <View style={{ gap: 5 }}>
            {billing.benefits.slice(0, 3).map((benefit) => (
              <View key={benefit} style={styles.benefit}>
                <Ionicons name="checkmark" size={13} color={colors.sageDeep} />
                <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
                  {benefit}
                </AppText>
              </View>
            ))}
          </View>
        ) : null}
      </Card>

      <SectionHeader title="Tools" />
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        <ListRow
          icon="sparkles-outline"
          title="Ask Ava"
          subtitle="Product help and next-step suggestions."
          onPress={() => router.push("/assistant")}
        />
        <ListRow
          icon="flash-outline"
          title="Quick Send"
          subtitle="Paste a post and send a grounded reply."
          onPress={() => router.push("/(app)/(tabs)/quick-send")}
        />
        <ListRow
          icon="people-outline"
          title="Contact finding"
          subtitle={
            contactOutQuery.data?.apiKey
              ? "ContactOut key connected."
              : "Optional ContactOut key for emails and phones."
          }
          onPress={() => setShowAdvanced((value) => !value)}
          last
        />
      </Card>

      {showAdvanced ? (
        <Card style={{ gap: 10 }}>
          <View style={{ gap: 2 }}>
            <AppText variant="label" weight="600">
              ContactOut API key
            </AppText>
            <AppText variant="caption" color={colors.textMuted}>
              Stored encrypted for your account only. Leave blank to keep the current key.
            </AppText>
          </View>
          {contactOutQuery.data?.apiKey ? (
            <AppText variant="caption" color={colors.textFaint}>
              Current key · ••••{contactOutQuery.data.apiKey.slice(-4)}
            </AppText>
          ) : null}
          <Field
            value={contactOutKey}
            onChangeText={setContactOutKey}
            placeholder="Paste a ContactOut key"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
          <Button
            size="sm"
            variant="secondary"
            label="Save key"
            disabled={contactOutKey.trim().length < 8}
            loading={saveContactOut.isPending}
            onPress={() => saveContactOut.mutate()}
          />
        </Card>
      ) : null}

      <SectionHeader title="Account" />
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        <ListRow icon="log-out-outline" title="Sign out" onPress={() => void signOut()} />
        <ListRow
          icon="trash-outline"
          title="Delete account"
          subtitle="Permanently remove your data."
          danger
          onPress={confirmDelete}
          last
        />
      </Card>

      <View style={styles.footer}>
        <Wordmark size={20} color={colors.textFaint} />
        <AppText variant="caption" color={colors.textFaint}>
          v{Constants.expoConfig?.version ?? "1.0.0"} · Built for people, not spam.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  connectionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  connectionIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center"
  },
  advancedToggle: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 },
  benefit: { flexDirection: "row", alignItems: "center", gap: 7 },
  footer: { alignItems: "center", gap: 5, paddingVertical: 16 }
});
