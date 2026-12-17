import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { errorMessage } from "@/api/client";
import { campaignsApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import type { Campaign, SentCompany, SentMessage } from "@/api/types";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, toneForStatus } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/states";
import { colors, radius } from "@/theme";
import { dateTime, plural, relativeTime, truncate } from "@/lib/format";

export default function OutreachScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<"campaigns" | "sent">("campaigns");

  const campaignsQuery = useQuery({ queryKey: qk.campaigns, queryFn: () => campaignsApi.list() });
  const sentQuery = useQuery({ queryKey: qk.sent, queryFn: campaignsApi.sent, enabled: mode === "sent" });

  const campaigns = campaignsQuery.data?.campaigns ?? [];
  const sent = sentQuery.data;
  const running = campaigns.filter((campaign) => campaign.status === "RUNNING").length;

  return (
    <Screen
      title="Outreach"
      subtitle={
        campaigns.length
          ? `${plural(campaigns.length, "campaign")}${running ? ` · ${running} running` : ""}`
          : "Campaigns and everything you've sent."
      }
      right={
        <Button
          size="sm"
          label="New"
          icon="add"
          onPress={() => router.push("/campaigns/new")}
        />
      }
      refreshing={(campaignsQuery.isRefetching || sentQuery.isRefetching) && !campaignsQuery.isLoading}
      onRefresh={async () => {
        await campaignsQuery.refetch();
        if (mode === "sent") await sentQuery.refetch();
      }}
    >
      <Segmented
        options={[
          { value: "campaigns", label: "Campaigns", count: campaigns.length },
          { value: "sent", label: "Sent", count: sent?.totals.messages }
        ]}
        value={mode}
        onChange={setMode}
      />

      {mode === "campaigns" ? (
        campaignsQuery.isLoading ? (
          <SkeletonList rows={4} height={104} />
        ) : campaignsQuery.isError ? (
          <ErrorState message={errorMessage(campaignsQuery.error)} onRetry={() => campaignsQuery.refetch()} />
        ) : campaigns.length === 0 ? (
          <EmptyState
            icon="paper-plane-outline"
            title="No campaigns yet"
            body="Group a few contacts into a campaign, review every email, then let ApplyEmail space out the sends."
            action={{ label: "Create a campaign", onPress: () => router.push("/campaigns/new") }}
          />
        ) : (
          <View style={{ gap: 10 }}>
            {campaigns.map((campaign: Campaign) => (
              <CampaignCard
                key={campaign.id}
                campaign={campaign}
                onPress={() => router.push(`/campaigns/${campaign.id}`)}
              />
            ))}
          </View>
        )
      ) : sentQuery.isLoading ? (
        <SkeletonList rows={3} height={110} />
      ) : sentQuery.isError ? (
        <ErrorState message={errorMessage(sentQuery.error)} onRetry={() => sentQuery.refetch()} />
      ) : !sent || sent.companies.length === 0 ? (
        <EmptyState
          icon="send-outline"
          title="Nothing sent yet"
          body="When you send an email, it appears here with any follow-up that's scheduled or already sent."
          action={{ label: "Find companies", onPress: () => router.push("/(app)/(tabs)") }}
        />
      ) : (
        <>
          <View style={styles.totals}>
            <Total label="Emails" value={sent.totals.messages} />
            <Total label="Companies" value={sent.totals.companies} />
            <Total label="People" value={sent.totals.people} />
            <Total label="Resumes" value={sent.totals.resumes} />
          </View>
          <View style={{ gap: 10 }}>
            {sent.companies.map((company) => (
              <SentCompanyCard key={company.id} company={company} onOpen={() => router.push(`/company/${company.id}`)} />
            ))}
          </View>
        </>
      )}
    </Screen>
  );
}

function CampaignCard({ campaign, onPress }: { campaign: Campaign; onPress: () => void }) {
  const total = campaign.targetCount || campaign._count?.contacts || 0;
  const sent = campaign.sentCount || 0;
  const progress = total > 0 ? Math.min(1, sent / total) : 0;

  return (
    <Card onPress={onPress} style={{ gap: 10 }}>
      <View style={styles.cardTop}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="subtitle" numberOfLines={1}>
            {campaign.name}
          </AppText>
          <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
            {campaign.company?.name ? `${campaign.company.name} · ` : ""}
            {campaign.subject}
          </AppText>
        </View>
        <Badge label={campaign.status.toLowerCase()} tone={toneForStatus(campaign.status)} />
      </View>
      <View style={styles.progressRow}>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
        <AppText variant="caption" color={colors.textMuted}>
          {sent}/{total}
        </AppText>
      </View>
      <View style={styles.metaRow}>
        <AppText variant="caption" color={colors.textFaint}>
          Created {relativeTime(campaign.createdAt)}
        </AppText>
        {campaign.followUpEnabled ? (
          <>
            <View style={styles.dot} />
            <AppText variant="caption" color={colors.textFaint}>
              Follow-up after {campaign.followUpDays}d
            </AppText>
          </>
        ) : null}
        {campaign.includeResume ? (
          <>
            <View style={styles.dot} />
            <AppText variant="caption" color={colors.textFaint}>
              Resume attached
            </AppText>
          </>
        ) : null}
      </View>
    </Card>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.total}>
      <AppText variant="headline">{value}</AppText>
      <AppText variant="caption" color={colors.textMuted} style={{ fontSize: 11 }}>
        {label}
      </AppText>
    </View>
  );
}

function SentCompanyCard({ company, onOpen }: { company: SentCompany; onOpen: () => void }) {
  const [open, setOpen] = useState(true);

  return (
    <Card style={{ gap: 4 }}>
      <Pressable onPress={() => setOpen((value) => !value)} style={styles.companyRow}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="subtitle" numberOfLines={1}>
            {company.name}
          </AppText>
          <AppText variant="caption" color={colors.textMuted}>
            {plural(company.messageCount, "email")} · last {relativeTime(company.lastSentAt)}
          </AppText>
        </View>
        <Button size="sm" variant="ghost" label="Open" onPress={onOpen} />
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={15} color={colors.textFaint} />
      </Pressable>

      {open ? (
        <View style={{ gap: 10, paddingTop: 6 }}>
          {company.contacts.map((contact) => (
            <View key={contact.id} style={{ gap: 8 }}>
              <View style={styles.personRow}>
                <View style={{ flex: 1 }}>
                  <AppText variant="caption" weight="700">
                    {contact.fullName}
                  </AppText>
                  <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
                    {[contact.position, contact.email].filter(Boolean).join(" · ")}
                  </AppText>
                </View>
              </View>
              {contact.messages.map((message) => (
                <SentMessageRow key={message.id} message={message} />
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

function SentMessageRow({ message }: { message: SentMessage }) {
  const [open, setOpen] = useState(false);
  const followUpTone = message.followUp
    ? message.followUp.status === "SENT"
      ? "success"
      : message.followUp.status === "CANCELLED" || message.followUp.status === "SKIPPED"
        ? "neutral"
        : "sage"
    : null;

  return (
    <Pressable onPress={() => setOpen((value) => !value)} style={styles.message}>
      <View style={{ flex: 1, gap: 3 }}>
        <AppText variant="caption" weight="600" numberOfLines={open ? 3 : 1}>
          {message.subject}
        </AppText>
        <View style={styles.metaRow}>
          <AppText variant="caption" color={colors.textFaint} style={{ fontSize: 10.5 }}>
            {dateTime(message.sentAt)}
          </AppText>
          {message.resumeAttached ? (
            <>
              <View style={styles.dot} />
              <AppText variant="caption" color={colors.textFaint} style={{ fontSize: 10.5 }}>
                Resume
              </AppText>
            </>
          ) : null}
          {message.followUp ? (
            <>
              <View style={styles.dot} />
              <AppText variant="caption" color={colors.textFaint} style={{ fontSize: 10.5 }}>
                Follow-up {message.followUp.status.toLowerCase()}
              </AppText>
            </>
          ) : null}
        </View>
        {open ? (
          <AppText variant="caption" color={colors.text} style={{ lineHeight: 19, marginTop: 4 }}>
            {truncate(message.body, 1400)}
          </AppText>
        ) : null}
      </View>
      {followUpTone ? <Badge label="Follow-up" tone={followUpTone} /> : null}
      <Ionicons name={open ? "chevron-up" : "chevron-down"} size={13} color={colors.textFaint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  totals: { flexDirection: "row", gap: 8 },
  total: {
    flex: 1,
    alignItems: "center",
    gap: 2,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.lineSoft
  },
  cardTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  progressRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  track: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.surfaceMuted, overflow: "hidden" },
  fill: { height: 5, borderRadius: 3, backgroundColor: colors.sage },
  metaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  dot: { width: 2.5, height: 2.5, borderRadius: 2, backgroundColor: colors.textFaint },
  companyRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  personRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 4 },
  message: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 11,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.lineSoft
  }
});
