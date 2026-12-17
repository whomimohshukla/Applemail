import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "@/api/client";
import { campaignsApi, contactsApi, integrationsApi, leadsApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import type { Contact } from "@/api/types";
import { useToast } from "@/providers/toast";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card, SectionHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { PickerSheet } from "@/components/ui/picker-sheet";
import { InlineNotice } from "@/components/notices";
import { colors, radius } from "@/theme";
import { plural } from "@/lib/format";

export default function NewCampaignScreen() {
  const router = useRouter();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const leadsQuery = useQuery({ queryKey: qk.leads, queryFn: leadsApi.list });
  const emailQuery = useQuery({ queryKey: qk.emailAccount, queryFn: integrationsApi.email });

  const [companyId, setCompanyId] = useState<string | null>(null);
  const [showCompanies, setShowCompanies] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [includeResume, setIncludeResume] = useState(true);
  const [followUpEnabled, setFollowUpEnabled] = useState(false);
  const [followUpDays, setFollowUpDays] = useState(7);
  const [followUpTemplate, setFollowUpTemplate] = useState("");
  const [error, setError] = useState<string | null>(null);

  const leads = leadsQuery.data?.leads ?? [];
  // With a single company saved there is nothing to choose, so default to it.
  const activeCompanyId = companyId ?? (leads.length === 1 ? leads[0]!.id : null);
  const company = leads.find((lead) => lead.id === activeCompanyId) ?? null;
  const name = nameDraft ?? (company ? `${company.name} outreach` : "");

  const contactsQuery = useQuery({
    queryKey: qk.contacts({ companyLeadId: activeCompanyId }),
    queryFn: () => contactsApi.list({ companyLeadId: activeCompanyId ?? undefined }),
    enabled: Boolean(activeCompanyId)
  });

  const contacts = useMemo(() => contactsQuery.data?.contacts ?? [], [contactsQuery.data?.contacts]);
  const selectedContacts = useMemo(
    () => contacts.filter((contact: Contact) => selectedIds.has(contact.id)),
    [contacts, selectedIds]
  );
  const primary = selectedContacts[0] ?? null;

  const generate = useMutation({
    mutationFn: () => {
      if (!activeCompanyId || !primary) throw new Error("Choose a company and at least one person first.");
      return campaignsApi.draftTemplate({ leadId: activeCompanyId, contactId: primary.id });
    },
    onSuccess: (result) => {
      setSubject(result.draft.subject);
      setBody(result.draft.body);
      if (result.draft.followUpBody) {
        setFollowUpTemplate(result.draft.followUpBody);
      }
      notify(`Written for ${result.companyName}. Every selected person gets their own copy.`, "success");
    },
    onError: (mutationError) => {
      if (mutationError instanceof ApiError && mutationError.isPremiumRequired) {
        notify("Full Access is needed to write campaign emails.", "info");
        return;
      }
      notify(errorMessage(mutationError), "error");
    }
  });

  const create = useMutation({
    mutationFn: () =>
      campaignsApi.create({
        name: name.trim(),
        subject: subject.trim(),
        templateBody: body.trim(),
        includeResume,
        followUpEnabled,
        followUpDays,
        ...(followUpEnabled && followUpTemplate.trim() ? { followUpTemplate: followUpTemplate.trim() } : {}),
        contactIds: selectedContacts.map((contact) => contact.id)
      }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: qk.campaigns });
      notify("Campaign created. Review each email before starting.", "success");
      router.replace(`/campaigns/${result.campaign.id}`);
    },
    onError: (mutationError) => setError(errorMessage(mutationError))
  });

  const missingEmail = selectedContacts.some((contact) => !contact.email);

  function toggleContact(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function submit() {
    setError(null);
    if (!activeCompanyId) return setError("Choose the company this campaign is for.");
    if (!name.trim()) return setError("Give the campaign a name.");
    if (selectedContacts.length === 0) return setError("Select at least one person to email.");
    if (missingEmail) return setError("One or more selected people have no email. Find their email first.");
    if (!subject.trim()) return setError("Add a subject line.");
    if (!body.trim()) return setError("Write the email body.");
    create.mutate();
  }

  const canGenerate = Boolean(activeCompanyId) && Boolean(primary) && !generate.isPending;

  return (
    <Screen
      back
      title="New campaign"
      eyebrow="Outreach"
      subtitle="Every recipient gets their own copy, spaced out over time."
      footer={
        <Button
          size="lg"
          fullWidth
          label={create.isPending ? "Creating…" : "Create campaign"}
          icon="arrow-forward"
          loading={create.isPending}
          onPress={submit}
        />
      }
      keyboard
    >
      {!emailQuery.data?.connected && !emailQuery.isLoading ? (
        <InlineNotice
          tone="orange"
          icon="mail-unread-outline"
          title="Gmail isn't connected"
          body="Connect Gmail in Settings before starting the campaign. You can still build and review it now."
        />
      ) : null}

      <SectionHeader title="1 · Who" caption="Campaigns are scoped to one company at a time." />
      <Card style={{ gap: 12 }}>
        <Pressable onPress={() => setShowCompanies(true)} style={styles.pickerRow}>
          <View style={styles.pickerIcon}>
            <Ionicons name="briefcase-outline" size={18} color={colors.sageDeep} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="caption" color={colors.textMuted}>
              Company
            </AppText>
            <AppText variant="label" weight="600" numberOfLines={1}>
              {company?.name ?? "Choose a company"}
            </AppText>
          </View>
          <Ionicons name="chevron-down" size={16} color={colors.textFaint} />
        </Pressable>

        {activeCompanyId ? (
          contactsQuery.isLoading ? (
            <AppText variant="caption" color={colors.textMuted}>
              Loading people…
            </AppText>
          ) : contacts.length === 0 ? (
            <View style={{ gap: 8 }}>
              <AppText variant="caption" color={colors.textMuted}>
                No saved people at this company yet.
              </AppText>
              <Button
                size="sm"
                variant="secondary"
                label="Find people"
                icon="people-outline"
                onPress={() => router.push(`/company/${activeCompanyId}`)}
              />
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <AppText variant="caption" weight="600" color={colors.textMuted} style={{ flex: 1 }}>
                  Recipients
                </AppText>
                <Badge label={`${selectedContacts.length} selected`} tone="sage" />
              </View>
              {contacts.map((contact) => {
                const active = selectedIds.has(contact.id);
                return (
                  <Pressable key={contact.id} onPress={() => toggleContact(contact.id)} style={styles.checkRow}>
                    <View style={[styles.checkbox, active && styles.checkboxActive]}>
                      {active ? <Ionicons name="checkmark" size={13} color={colors.sageInk} /> : null}
                    </View>
                    <Avatar name={contact.fullName} size={32} />
                    <View style={{ flex: 1, gap: 1 }}>
                      <AppText variant="caption" weight="600" numberOfLines={1}>
                        {contact.fullName}
                      </AppText>
                      <AppText variant="caption" color={contact.email ? colors.textMuted : colors.orangeDeep} numberOfLines={1}>
                        {contact.email ?? "No email yet"}
                        {contact.position ? ` · ${contact.position}` : ""}
                      </AppText>
                    </View>
                  </Pressable>
                );
              })}
              <Pressable onPress={() => router.push(`/company/${activeCompanyId}`)} style={styles.linkRow}>
                <Ionicons name="add-circle-outline" size={14} color={colors.sageDeep} />
                <AppText variant="caption" weight="600" color={colors.sageDeep}>
                  Add or find more people
                </AppText>
              </Pressable>
            </View>
          )
        ) : null}
      </Card>

      <SectionHeader title="2 · Message" caption="Use {{firstName}}, {{companyName}} and {{myName}}." />
      <Card style={{ gap: 12 }}>
        <Field label="Campaign name" value={name} onChangeText={setNameDraft} placeholder="Acme outreach" maxLength={100} />
        <Button
          size="sm"
          variant="secondary"
          label={generate.isPending ? "Writing…" : "Write with AI"}
          icon="sparkles-outline"
          loading={generate.isPending}
          disabled={!canGenerate}
          onPress={() => generate.mutate()}
        />
        {primary ? (
          <AppText variant="caption" color={colors.textFaint}>
            Drafts from your profile and {company?.name}, greeting {primary.fullName.split(/\s+/)[0]} by name.
          </AppText>
        ) : (
          <AppText variant="caption" color={colors.textFaint}>
            Pick a recipient to enable the AI draft.
          </AppText>
        )}
        <Field
          label="Subject"
          value={subject}
          onChangeText={setSubject}
          placeholder="Quick question about {{companyName}}"
          maxLength={200}
        />
        <Field
          label="Email body"
          value={body}
          onChangeText={setBody}
          placeholder={"Hi {{firstName}},\n\nI'm a full-stack engineer…"}
          multiline
          minHeight={260}
        />
        <AppText variant="caption" color={colors.textFaint}>
          Plain text. Your signature is added once at send time.
        </AppText>
      </Card>

      <SectionHeader title="3 · Sending" />
      <Card style={{ gap: 14 }}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label" weight="600">
              Attach resume
            </AppText>
            <AppText variant="caption" color={colors.textMuted}>
              Only the resume file is attached; the email body stays plain text.
            </AppText>
          </View>
          <Switch
            value={includeResume}
            onValueChange={setIncludeResume}
            trackColor={{ false: colors.line, true: colors.sage }}
            thumbColor={colors.surface}
            ios_backgroundColor={colors.line}
          />
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="label" weight="600">
              Automatic follow-up
            </AppText>
            <AppText variant="caption" color={colors.textMuted}>
              One follow-up per person, sent once if they haven’t replied.
            </AppText>
          </View>
          <Switch
            value={followUpEnabled}
            onValueChange={setFollowUpEnabled}
            trackColor={{ false: colors.line, true: colors.sage }}
            thumbColor={colors.surface}
            ios_backgroundColor={colors.line}
          />
        </View>

        {followUpEnabled ? (
          <>
            <View style={styles.switchRow}>
              <AppText variant="label" weight="600" style={{ flex: 1 }}>
                Wait
              </AppText>
              <View style={styles.stepper}>
                <Pressable
                  hitSlop={8}
                  onPress={() => setFollowUpDays((value) => Math.max(1, value - 1))}
                  style={styles.stepButton}
                >
                  <Ionicons name="remove" size={15} color={colors.ink} />
                </Pressable>
                <AppText variant="label" weight="700" style={{ minWidth: 52, textAlign: "center" }}>
                  {followUpDays} days
                </AppText>
                <Pressable
                  hitSlop={8}
                  onPress={() => setFollowUpDays((value) => Math.min(30, value + 1))}
                  style={styles.stepButton}
                >
                  <Ionicons name="add" size={15} color={colors.ink} />
                </Pressable>
              </View>
            </View>
            <Field
              label="Follow-up template"
              value={followUpTemplate}
              onChangeText={setFollowUpTemplate}
              placeholder={"Hi {{firstName}},\n\nJust following up on my note — happy to share more context.\n\n{{myName}}"}
              multiline
              minHeight={120}
              helper="No links, no resume, no repeated pitch."
            />
          </>
        ) : null}
      </Card>

      {error ? <InlineNotice tone="danger" icon="alert-circle-outline" title="Check the campaign" body={error} /> : null}

      <View style={{ height: 8 }} />

      <PickerSheet
        visible={showCompanies}
        title="Choose a company"
        items={leads.map((lead) => ({
          id: lead.id,
          title: lead.name,
          subtitle: [lead.industry, lead.location].filter(Boolean).join(" · ") || lead.website || undefined
        }))}
        selectedId={activeCompanyId}
        onSelect={(id) => {
          setCompanyId(id);
          setSelectedIds(new Set());
          setNameDraft(null);
        }}
        onClose={() => setShowCompanies(false)}
      />

      {selectedContacts.length > 0 ? (
        <AppText variant="caption" color={colors.textFaint} align="center">
          {plural(selectedContacts.length, "recipient")} ready
        </AppText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    backgroundColor: colors.surfaceMuted
  },
  pickerIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center"
  },
  checkRow: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 5 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center"
  },
  checkboxActive: { backgroundColor: colors.sage, borderColor: colors.sageDeep },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 5, paddingTop: 4 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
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
  }
});
