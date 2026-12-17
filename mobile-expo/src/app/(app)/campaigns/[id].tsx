import { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "@/api/client";
import { campaignsApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import type { CampaignMessage } from "@/api/types";
import { useToast } from "@/providers/toast";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Badge, toneForStatus } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/states";
import { InlineNotice } from "@/components/notices";
import { colors, radius } from "@/theme";
import { dateTime, plural, truncate } from "@/lib/format";

type Editor = { subject: string; body: string };

export default function CampaignDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const campaignId = String(params.id ?? "");
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"recipients" | "email">("recipients");
  const [openContactId, setOpenContactId] = useState<string | null>(null);
  const [editors, setEditors] = useState<Record<string, Editor>>({});
  const [editTemplate, setEditTemplate] = useState(false);
  const [templateSubject, setTemplateSubject] = useState("");
  const [templateBody, setTemplateBody] = useState("");

  const query = useQuery({
    queryKey: qk.campaign(campaignId),
    queryFn: () => campaignsApi.detail(campaignId),
    enabled: Boolean(campaignId)
  });

  const campaign = query.data?.campaign;
  const stats = query.data?.stats;
  const messages = useMemo(() => campaign?.messages ?? [], [campaign?.messages]);

  const messagesByContact = useMemo(() => {
    const map = new Map<string, CampaignMessage>();
    for (const message of messages) map.set(message.contactId, message);
    return map;
  }, [messages]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: qk.campaign(campaignId) });
    void queryClient.invalidateQueries({ queryKey: qk.campaigns });
  };

  const action = useMutation({
    mutationFn: (kind: "start" | "pause" | "cancel" | "delete") => {
      if (kind === "start") return campaignsApi.start(campaignId);
      if (kind === "pause") return campaignsApi.pause(campaignId);
      if (kind === "cancel") return campaignsApi.cancel(campaignId);
      return campaignsApi.remove(campaignId);
    },
    onSuccess: (_result, kind) => {
      invalidate();
      if (kind === "delete") {
        notify("Campaign deleted.", "info");
        router.back();
      } else if (kind === "start") notify("Campaign started. Emails go out with a gap between each.", "success");
      else if (kind === "pause") notify("Campaign paused.", "info");
      else notify("Campaign cancelled.", "info");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const generate = useMutation({
    mutationFn: (contactId: string) => campaignsApi.generateRecipient(campaignId, contactId),
    onSuccess: (result, contactId) => {
      setEditors((current) => ({
        ...current,
        [contactId]: { subject: result.draft.subject, body: result.draft.body }
      }));
      setOpenContactId(contactId);
      notify("A fresh email for this person. Save it when you're happy.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const saveRecipient = useMutation({
    mutationFn: (input: { contactId: string; subject: string; body: string }) =>
      campaignsApi.saveRecipient(campaignId, input.contactId, {
        subject: input.subject,
        body: input.body
      }),
    onSuccess: (_result, input) => {
      invalidate();
      setEditors((current) => {
        const next = { ...current };
        delete next[input.contactId];
        return next;
      });
      notify("Email saved.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const saveTemplate = useMutation({
    mutationFn: () =>
      campaignsApi.update(campaignId, {
        subject: templateSubject.trim(),
        templateBody: templateBody.trim()
      }),
    onSuccess: () => {
      invalidate();
      setEditTemplate(false);
      notify("Campaign template updated.", "success");
    },
    onError: (error) => notify(errorMessage(error), "error")
  });

  const sendTest = useMutation({
    mutationFn: (messageId: string) => campaignsApi.sendTest(messageId),
    onSuccess: () => {
      invalidate();
      notify("Email sent now.", "success");
    },
    onError: (error) => {
      if (error instanceof ApiError && error.isPremiumRequired) {
        notify("Full Access is needed to send.", "info");
        return;
      }
      notify(errorMessage(error), "error");
    }
  });

  function confirmAction(kind: "start" | "pause" | "cancel" | "delete") {
    const copy = {
      start: ["Start campaign?", "Emails will send one at a time with your chosen delay. You can pause anytime."],
      pause: ["Pause campaign?", "No more emails will send until you start it again."],
      cancel: ["Cancel campaign?", "Scheduled sends will be cancelled. This cannot be undone."],
      delete: ["Delete campaign?", "The campaign and its drafts are removed. Sent emails stay in history."]
    } as const;
    Alert.alert(copy[kind][0], copy[kind][1], [
      { text: "Keep", style: "cancel" },
      {
        text: kind === "delete" || kind === "cancel" ? "Confirm" : "Start",
        style: kind === "delete" || kind === "cancel" ? "destructive" : "default",
        onPress: () => action.mutate(kind)
      }
    ]);
  }

  function startEditingTemplate() {
    if (!campaign) return;
    setTemplateSubject(campaign.subject);
    setTemplateBody(campaign.templateBody);
    setEditTemplate(true);
  }

  return (
    <Screen
      back
      eyebrow="Campaign"
      title={campaign?.name ?? "Campaign"}
      subtitle={campaign ? `${campaign.contacts?.length ?? 0} recipients · created ${dateTime(campaign.createdAt)}` : undefined}
      right={campaign ? <Badge label={campaign.status.toLowerCase()} tone={toneForStatus(campaign.status)} /> : undefined}
      refreshing={query.isRefetching}
      onRefresh={() => query.refetch()}
    >
      {query.isLoading ? (
        <>
          <SkeletonList rows={1} height={120} />
          <SkeletonList rows={3} height={80} />
        </>
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : !campaign ? (
        <EmptyState icon="paper-plane-outline" title="Campaign not found" />
      ) : (
        <>
          <Card style={{ gap: 14 }}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Stat label="Recipients" value={stats?.targetCount ?? 0} />
              <Stat label="Sent" value={stats?.sentCount ?? 0} />
              <Stat label="Pending" value={stats?.pendingCount ?? 0} />
              <Stat label="Replies" value={stats?.replyCount ?? 0} />
            </View>
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${stats && stats.targetCount ? Math.min(100, (stats.sentCount / stats.targetCount) * 100) : 0}%`
                  }
                ]}
              />
            </View>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {campaign.status === "DRAFT" || campaign.status === "PAUSED" ? (
                <Button
                  size="sm"
                  label={campaign.status === "PAUSED" ? "Continue" : "Start campaign"}
                  icon="play"
                  loading={action.isPending}
                  onPress={() => confirmAction("start")}
                />
              ) : null}
              {campaign.status === "RUNNING" ? (
                <Button
                  size="sm"
                  variant="secondary"
                  label="Pause"
                  icon="pause"
                  loading={action.isPending}
                  onPress={() => confirmAction("pause")}
                />
              ) : null}
              {campaign.status === "RUNNING" || campaign.status === "SCHEDULED" ? (
                <Button size="sm" variant="danger" label="Cancel" onPress={() => confirmAction("cancel")} />
              ) : null}
              {campaign.status !== "RUNNING" ? (
                <Button size="sm" variant="ghost" label="Delete" onPress={() => confirmAction("delete")} />
              ) : null}
            </View>
            <View style={styles.metaRow}>
              <AppText variant="caption" color={colors.textFaint}>
                {campaign.includeResume ? "Resume attached" : "No resume"}
              </AppText>
              <View style={styles.dot} />
              <AppText variant="caption" color={colors.textFaint}>
                {Math.round(campaign.delayBetweenEmails / 60)} min between sends
              </AppText>
              {campaign.followUpEnabled ? (
                <>
                  <View style={styles.dot} />
                  <AppText variant="caption" color={colors.textFaint}>
                    Follow-up after {campaign.followUpDays}d
                  </AppText>
                </>
              ) : null}
            </View>
          </Card>

          {campaign.status === "DRAFT" ? (
            <InlineNotice
              tone="sage"
              icon="create-outline"
              title="Review every email before starting"
              body="Each recipient gets their own copy. Generate, edit and save the ones you want to change, then start the campaign."
            />
          ) : null}

          {!query.data?.premium ? (
            <InlineNotice
              tone="gold"
              icon="lock-closed-outline"
              title="Emails are hidden on the free plan"
              body="Upgrade to Full Access to review recipient emails and send."
              action={<Button size="sm" label="See Full Access" onPress={() => router.push("/billing")} />}
            />
          ) : null}

          <Segmented
            options={[
              { value: "recipients", label: "Recipients", count: campaign.contacts?.length ?? 0 },
              { value: "email", label: "Template" }
            ]}
            value={tab}
            onChange={setTab}
          />

          {tab === "recipients" ? (
            !campaign.contacts?.length ? (
              <EmptyState icon="people-outline" title="No recipients" body="This campaign has no people attached." />
            ) : (
              <View style={{ gap: 10 }}>
                {campaign.contacts.map((item) => {
                  const message = messagesByContact.get(item.contact.id);
                  const editor = editors[item.contact.id] ?? (message ? { subject: message.subject, body: message.body } : null);
                  const open = openContactId === item.contact.id;
                  const draftMode = campaign.status === "DRAFT";
                  return (
                    <Card key={item.id} style={{ gap: 10 }}>
                      <Pressable
                        onPress={() => setOpenContactId(open ? null : item.contact.id)}
                        style={styles.personRow}
                      >
                        <Avatar name={item.contact.fullName} size={36} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <AppText variant="label" weight="600" numberOfLines={1}>
                            {item.contact.fullName}
                          </AppText>
                          <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
                            {[item.contact.position, item.contact.email ?? "Email hidden"].filter(Boolean).join(" · ")}
                          </AppText>
                        </View>
                        <Badge label={item.status.toLowerCase()} tone={toneForStatus(item.status)} />
                        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={14} color={colors.textFaint} />
                      </Pressable>

                      {message && !open ? (
                        <AppText variant="caption" color={colors.textFaint} numberOfLines={1}>
                          {truncate(message.subject, 80)}
                        </AppText>
                      ) : null}

                      {open ? (
                        <View style={{ gap: 10, paddingTop: 4 }}>
                          {editor ? (
                            draftMode ? (
                              <>
                                <Field
                                  label="Subject"
                                  value={editor.subject}
                                  onChangeText={(value) =>
                                    setEditors((current) => ({
                                      ...current,
                                      [item.contact.id]: { ...editor, subject: value }
                                    }))
                                  }
                                  maxLength={200}
                                />
                                <Field
                                  label="Email body"
                                  value={editor.body}
                                  onChangeText={(value) =>
                                    setEditors((current) => ({
                                      ...current,
                                      [item.contact.id]: { ...editor, body: value }
                                    }))
                                  }
                                  multiline
                                  minHeight={220}
                                />
                                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                                  <Button
                                    size="sm"
                                    label="Save email"
                                    icon="checkmark"
                                    loading={saveRecipient.isPending}
                                    disabled={!editor.subject.trim() || !editor.body.trim()}
                                    onPress={() =>
                                      saveRecipient.mutate({
                                        contactId: item.contact.id,
                                        subject: editor.subject.trim(),
                                        body: editor.body.trim()
                                      })
                                    }
                                  />
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    label="Rewrite with AI"
                                    icon="sparkles-outline"
                                    loading={generate.isPending && generate.variables === item.contact.id}
                                    onPress={() => generate.mutate(item.contact.id)}
                                  />
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    label="Send now"
                                    icon="paper-plane-outline"
                                    disabled={!message}
                                    onPress={() =>
                                      message
                                        ? Alert.alert(
                                            "Send this email now?",
                                            `To ${item.contact.fullName} ${item.contact.email ?? ""}`,
                                            [
                                              { text: "Cancel", style: "cancel" },
                                              { text: "Send", onPress: () => sendTest.mutate(message.id) }
                                            ]
                                          )
                                        : undefined
                                    }
                                  />
                                </View>
                              </>
                            ) : (
                              <View style={{ gap: 6 }}>
                                <AppText variant="caption" weight="700">
                                  {editor.subject}
                                </AppText>
                                <AppText variant="caption" color={colors.text} style={{ lineHeight: 19 }}>
                                  {truncate(editor.body, 2000)}
                                </AppText>
                                {message?.sentAt ? (
                                  <AppText variant="caption" color={colors.textFaint}>
                                    Sent {dateTime(message.sentAt)}
                                  </AppText>
                                ) : null}
                              </View>
                            )
                          ) : (
                            <View style={{ gap: 10 }}>
                              <AppText variant="caption" color={colors.textMuted}>
                                No email has been written for this person yet.
                              </AppText>
                              {draftMode ? (
                                <Button
                                  size="sm"
                                  label="Write with AI"
                                  icon="sparkles-outline"
                                  loading={generate.isPending && generate.variables === item.contact.id}
                                  onPress={() => generate.mutate(item.contact.id)}
                                />
                              ) : null}
                            </View>
                          )}

                          {message?.followUps?.length ? (
                            <View style={{ gap: 3, paddingTop: 7, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.lineSoft }}>
                              {message.followUps.map((followUp) => (
                                <AppText key={followUp.id} variant="caption" color={colors.textMuted} style={{ fontSize: 10.5 }}>
                                  Follow-up · {followUp.status.toLowerCase()} · {dateTime(followUp.scheduledFor)}
                                </AppText>
                              ))}
                            </View>
                          ) : null}
                        </View>
                      ) : null}
                    </Card>
                  );
                })}
              </View>
            )
          ) : (
            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <AppText variant="label" weight="700" style={{ flex: 1 }}>
                  Campaign template
                </AppText>
                {campaign.status === "DRAFT" && !editTemplate ? (
                  <Button size="sm" variant="ghost" label="Edit" icon="create-outline" onPress={startEditingTemplate} />
                ) : null}
              </View>
              {editTemplate ? (
                <>
                  <Field label="Subject" value={templateSubject} onChangeText={setTemplateSubject} />
                  <Field label="Body" value={templateBody} onChangeText={setTemplateBody} multiline minHeight={240} />
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Button
                      size="sm"
                      label="Save"
                      loading={saveTemplate.isPending}
                      onPress={() => saveTemplate.mutate()}
                    />
                    <Button size="sm" variant="ghost" label="Cancel" onPress={() => setEditTemplate(false)} />
                  </View>
                </>
              ) : (
                <View style={{ gap: 8 }}>
                  <AppText variant="caption" weight="700">
                    {campaign.subject}
                  </AppText>
                  <AppText variant="caption" color={colors.text} style={{ lineHeight: 20 }}>
                    {campaign.templateBody}
                  </AppText>
                </View>
              )}
              <View style={{ gap: 4, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.lineSoft }}>
                <AppText variant="caption" color={colors.textMuted}>
                  Placeholders: {"{{firstName}}"}, {"{{companyName}}"}, {"{{myName}}"}
                </AppText>
                <AppText variant="caption" color={colors.textFaint}>
                  {plural(campaign.includeResume ? 1 : 0, "attachment")} · follow-up{" "}
                  {campaign.followUpEnabled ? `after ${campaign.followUpDays} days` : "off"}
                </AppText>
              </View>
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <AppText variant="headline">{value}</AppText>
      <AppText variant="caption" color={colors.textMuted} style={{ fontSize: 10.5 }}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  stat: {
    flex: 1,
    alignItems: "center",
    gap: 1,
    paddingVertical: 9,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted
  },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceMuted, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.sage },
  metaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  dot: { width: 2.5, height: 2.5, borderRadius: 2, backgroundColor: colors.textFaint },
  personRow: { flexDirection: "row", alignItems: "center", gap: 9 }
});
