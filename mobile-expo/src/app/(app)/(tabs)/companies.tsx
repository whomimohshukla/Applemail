import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { errorMessage } from "@/api/client";
import { contactsApi, leadsApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import type { CompanyLead, Contact } from "@/api/types";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/states";
import { CompanyCard } from "@/components/company-card";
import { colors, radius } from "@/theme";
import { plural } from "@/lib/format";

const statusFilters = ["ALL", "NEW", "WATCHING", "CONTACTED", "DISMISSED"] as const;

export default function CompaniesScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<"companies" | "people">("companies");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("ALL");

  const leadsQuery = useQuery({ queryKey: qk.leads, queryFn: leadsApi.list });
  const contactsQuery = useQuery({
    queryKey: qk.contacts({ all: true }),
    queryFn: () => contactsApi.list(),
    enabled: mode === "people"
  });

  const leads = useMemo(() => leadsQuery.data?.leads ?? [], [leadsQuery.data?.leads]);
  const contacts = useMemo(() => contactsQuery.data?.contacts ?? [], [contactsQuery.data?.contacts]);

  const filteredLeads = useMemo(() => {
    const term = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (status !== "ALL" && lead.status !== status) return false;
      if (!term) return true;
      return [lead.name, lead.industry, lead.location, lead.website]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [leads, search, status]);

  const filteredContacts = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return contacts;
    return contacts.filter((contact) =>
      [contact.fullName, contact.position, contact.email, contact.companyLead?.name]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term))
    );
  }, [contacts, search]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: leads.length };
    for (const lead of leads) map[lead.status] = (map[lead.status] ?? 0) + 1;
    return map;
  }, [leads]);

  return (
    <Screen
      refreshing={(leadsQuery.isRefetching || contactsQuery.isRefetching) && !leadsQuery.isLoading}
      onRefresh={async () => {
        await leadsQuery.refetch();
        if (mode === "people") await contactsQuery.refetch();
      }}
    >
      <View style={styles.heading}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="title">Companies</AppText>
          <AppText variant="caption" color={colors.textMuted}>
            {leadsQuery.isLoading
              ? "Loading your companies…"
              : leads.length
                ? `${plural(leads.length, "company", "companies")} from your research${
                    contacts.length ? ` · ${plural(contacts.length, "person", "people")}` : ""
                  }`
                : "Run a search and the companies you keep show up here"}
          </AppText>
        </View>
        <Pressable onPress={() => router.push("/(app)/(tabs)/quick-send")} style={styles.flash} hitSlop={6}>
          <Ionicons name="flash" size={18} color={colors.goldInk} />
        </Pressable>
      </View>

      <Segmented
        options={[
          { value: "companies", label: "Companies", count: leads.length },
          { value: "people", label: "People", count: contacts.length || undefined }
        ]}
        value={mode}
        onChange={setMode}
      />

      <Field
        value={search}
        onChangeText={setSearch}
        placeholder={mode === "companies" ? "Search company, industry, place" : "Search name, role, company"}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        right={
          search ? (
            <Pressable onPress={() => setSearch("")} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={colors.textFaint} />
            </Pressable>
          ) : (
            <Ionicons name="search" size={16} color={colors.textFaint} />
          )
        }
      />

      {mode === "companies" ? (
        <View style={styles.chips}>
          {statusFilters.map((option) => {
            const active = option === status;
            const count = counts[option] ?? 0;
            if (option !== "ALL" && count === 0) return null;
            return (
              <Pressable
                key={option}
                onPress={() => setStatus(option)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <AppText
                  variant="caption"
                  weight={active ? "700" : "500"}
                  color={active ? colors.sageInk : colors.textMuted}
                  style={{ fontSize: 11 }}
                >
                  {option === "ALL" ? "All" : option.toLowerCase()} · {count}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {mode === "companies" ? (
        leadsQuery.isLoading ? (
          <SkeletonList rows={4} height={128} />
        ) : leadsQuery.isError ? (
          <ErrorState message={errorMessage(leadsQuery.error)} onRetry={() => leadsQuery.refetch()} />
        ) : filteredLeads.length === 0 ? (
          <EmptyState
            icon="briefcase-outline"
            title={leads.length ? "Nothing matches" : "No companies yet"}
            body={
              leads.length
                ? "Try a different search or status filter."
                : "Run a search and every company you keep will live here."
            }
            action={leads.length ? undefined : { label: "Start a search", onPress: () => router.push("/(app)/(tabs)") }}
          />
        ) : (
          <View style={{ gap: 10 }}>
            {filteredLeads.map((lead: CompanyLead) => (
              <CompanyCard
                key={lead.id}
                name={lead.name}
                website={lead.website}
                industry={lead.industry}
                location={lead.location}
                description={lead.description ?? lead.fitReason}
                teamSize={lead.teamSize}
                remoteFriendly={lead.remoteFriendly}
                score={lead.score}
                status={lead.status}
                logoUrl={lead.enrichment?.logoUrl}
                onPress={() => router.push(`/company/${lead.id}`)}
              />
            ))}
          </View>
        )
      ) : contactsQuery.isLoading ? (
        <SkeletonList rows={4} height={78} />
      ) : contactsQuery.isError ? (
        <ErrorState message={errorMessage(contactsQuery.error)} onRetry={() => contactsQuery.refetch()} />
      ) : filteredContacts.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title={contacts.length ? "Nothing matches" : "No people yet"}
          body={
            contacts.length
              ? "Try searching by name or company."
              : "Open a company and find the right person to write to."
          }
          action={
            contacts.length
              ? undefined
              : { label: "Browse companies", onPress: () => setMode("companies") }
          }
        />
      ) : (
        <View style={{ gap: 10 }}>
          {filteredContacts.map((contact: Contact) => (
            <Card
              key={contact.id}
              onPress={() =>
                contact.companyLeadId
                  ? router.push(`/company/${contact.companyLeadId}?contactId=${contact.id}`)
                  : undefined
              }
              style={styles.person}
            >
              <Avatar name={contact.fullName} size={38} />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="label" weight="600" numberOfLines={1}>
                  {contact.fullName}
                </AppText>
                <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
                  {[contact.position, contact.companyLead?.name].filter(Boolean).join(" · ") || "Contact"}
                </AppText>
              </View>
              {contact.email && !contact.emailLocked ? (
                <Badge label="Email" tone="success" dot />
              ) : (
                <Badge label="Locked" tone="neutral" />
              )}
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: "row", alignItems: "center", gap: 10 },
  flash: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    alignItems: "center",
    justifyContent: "center"
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line
  },
  chipActive: { backgroundColor: colors.sageSoft, borderColor: colors.sage },
  person: { flexDirection: "row", alignItems: "center", gap: 11 }
});
