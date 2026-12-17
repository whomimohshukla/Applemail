import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "@/api/client";
import { contactsApi, quickSendApi, researchApi } from "@/api/endpoints";
import { qk } from "@/api/keys";
import type { QuickDraftResult, QuickPostAnalysis } from "@/api/types";
import { useToast } from "@/providers/toast";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { InlineNotice } from "@/components/notices";
import { EmailComposer } from "@/components/email-composer";
import { colors, radius } from "@/theme";
import { hostOf } from "@/lib/format";
import { whatsappUrl } from "@/lib/whatsapp";

type Phase = "paste" | "review" | "compose";

export default function QuickSendScreen() {
  const router = useRouter();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const modelsQuery = useQuery({ queryKey: qk.models, queryFn: researchApi.models });
  const modelId = modelsQuery.data?.models[0]?.id;

  const [phase, setPhase] = useState<Phase>("paste");
  const [postText, setPostText] = useState("");
  const [analysis, setAnalysis] = useState<QuickPostAnalysis | null>(null);
  const [showEvidence, setShowEvidence] = useState(false);
  const [premiumBlocked, setPremiumBlocked] = useState(false);

  const [personName, setPersonName] = useState("");
  const [personPosition, setPersonPosition] = useState("");
  const [personLinkedin, setPersonLinkedin] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [website, setWebsite] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [hiringRole, setHiringRole] = useState("");
  const [description, setDescription] = useState("");

  const [result, setResult] = useState<QuickDraftResult | null>(null);
  const [editedEmail, setEditedEmail] = useState("");
  const [emailSaving, setEmailSaving] = useState(false);

  const analyze = useMutation({
    mutationFn: () => quickSendApi.analyze(postText.trim(), modelId),
    onSuccess: ({ analysis: next }) => {
      setAnalysis(next);
      setPersonName(next.person.fullName ?? "");
      setPersonPosition(next.person.position ?? "");
      setPersonLinkedin(next.person.linkedinUrl ?? "");
      setEmail(next.primaryEmail ?? next.emails[0] ?? "");
      setPhone(next.phone ?? "");
      setCompanyName(next.company.name ?? "");
      setWebsite(next.company.website ?? "");
      setIndustry(next.company.industry ?? "");
      setLocation(next.company.location ?? "");
      setHiringRole(next.hiringRole ?? "");
      setDescription(next.company.description ?? "");
      setPhase("review");
      setPremiumBlocked(false);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.isPremiumRequired) {
        setPremiumBlocked(true);
        return;
      }
      notify(errorMessage(error), "error");
    }
  });

  const draft = useMutation({
    mutationFn: () =>
      quickSendApi.draft({
        personName: personName.trim(),
        personPosition: personPosition.trim(),
        personLinkedinUrl: personLinkedin.trim(),
        email: email.trim(),
        phone: phone.trim(),
        companyName: companyName.trim(),
        website: website.trim(),
        industry: industry.trim(),
        description: description.trim(),
        location: location.trim(),
        hiringRole: hiringRole.trim(),
        postSummary: analysis?.postSummary ?? "",
        postText: postText.trim(),
        evidence: analysis?.evidence ?? [],
        ...(modelId ? { modelId } : {})
      }),
    onSuccess: (next) => {
      setResult(next);
      setEditedEmail(next.contact.email ?? email.trim());
      setPhase("compose");
      void queryClient.invalidateQueries({ queryKey: qk.leads });
      void queryClient.invalidateQueries({ queryKey: qk.contacts({}) });
      notify("Draft ready. Read it once, then send.", "success");
    },
    onError: (error) => {
      if (error instanceof ApiError && error.isPremiumRequired) {
        setPremiumBlocked(true);
        return;
      }
      notify(errorMessage(error), "error");
    }
  });

  const emailValid = /^\S+@\S+\.\S+$/.test(email.trim());
  const canAnalyze = postText.trim().length >= 20 && !analyze.isPending;
  const canDraft = companyName.trim().length > 0 && emailValid && !draft.isPending;

  const chosenModel = modelsQuery.data?.models.find((model) => model.id === modelId);

  const evidenceCount = analysis?.evidence?.length ?? 0;

  function reset() {
    setPhase("paste");
    setPostText("");
    setAnalysis(null);
    setResult(null);
    setPremiumBlocked(false);
  }

  async function saveEditedEmail() {
    if (!result || !/^\S+@\S+\.\S+$/.test(editedEmail.trim())) return;
    setEmailSaving(true);
    try {
      await contactsApi.setPrimaryEmail(result.contactId, editedEmail.trim());
      setResult({
        ...result,
        contact: { ...result.contact, email: editedEmail.trim() }
      });
      notify("Recipient email updated.", "success");
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setEmailSaving(false);
    }
  }

  const changedEmail = Boolean(result && editedEmail.trim() && editedEmail.trim() !== result.contact.email);

  const reviewWhatsAppUrl = whatsappUrl(phone);
  const composeWhatsAppUrl = whatsappUrl(result?.contact.phoneNumber ?? phone);

  async function openWhatsApp(url: string) {
    try {
      // A wa.me universal link opens the WhatsApp app when installed and
      // WhatsApp Web in the browser otherwise.
      await Linking.openURL(url);
    } catch {
      notify("Couldn't open WhatsApp. Check the number and try again.", "error");
    }
  }

  const stepIndex = phase === "paste" ? 0 : phase === "review" ? 1 : 2;

  return (
    <Screen
      title="Quick Send"
      subtitle="Paste a post. We find the person, verify the company, and write the note."
      right={
        phase !== "paste" ? (
          <Button size="sm" variant="ghost" label="Start over" onPress={reset} />
        ) : undefined
      }
    >
      <View style={styles.steps}>
        {["Paste", "Review", "Send"].map((label, index) => {
          const active = index === stepIndex;
          const done = index < stepIndex;
          return (
            <View key={label} style={styles.step}>
              <View style={[styles.stepDot, active && styles.stepDotActive, done && styles.stepDotDone]}>
                {done ? (
                  <Ionicons name="checkmark" size={12} color={colors.sageInk} />
                ) : (
                  <AppText style={{ fontSize: 10, fontWeight: "700", color: active ? colors.sageInk : colors.textMuted }}>
                    {index + 1}
                  </AppText>
                )}
              </View>
              <AppText variant="caption" weight={active ? "700" : "500"} color={active ? colors.ink : colors.textMuted}>
                {label}
              </AppText>
              {index < 2 ? <View style={[styles.stepLine, done && { backgroundColor: colors.sage }]} /> : null}
            </View>
          );
        })}
      </View>

      {premiumBlocked ? (
        <Card tone="gold" style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
            <Ionicons name="lock-closed-outline" size={20} color={colors.goldInk} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label" weight="700" color={colors.goldInk}>
                Quick Send needs Full Access
              </AppText>
              <AppText variant="caption" color={colors.text}>
                Unlock contact finding, AI drafts and sending.
              </AppText>
            </View>
          </View>
          <Button size="sm" label="See Full Access" icon="arrow-forward" onPress={() => router.push("/billing")} />
        </Card>
      ) : null}

      {phase === "paste" ? (
        <>
          <Card style={{ gap: 12 }}>
            <View style={{ gap: 3 }}>
              <AppText variant="headline">Paste the post</AppText>
              <AppText variant="caption" color={colors.textMuted}>
                A hiring post, a LinkedIn update, a job description — anything with an email or a reachable person.
              </AppText>
            </View>
            <Field
              value={postText}
              onChangeText={setPostText}
              multiline
              minHeight={220}
              placeholder={"We're hiring a founding engineer at Acme…\n\nReach me at jane@acme.com\nWhatsApp: +91 98765 43210"}
              autoCapitalize="sentences"
            />
            <View style={styles.hintRow}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.sageDeep} />
              <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
                Emails and phone numbers come only from the pasted text. We never invent either.
              </AppText>
            </View>
            <Button
              size="lg"
              fullWidth
              label={analyze.isPending ? "Reading the post…" : "Analyse post"}
              icon="sparkles"
              loading={analyze.isPending}
              disabled={!canAnalyze}
              onPress={() => analyze.mutate()}
            />
            {analyze.isPending ? (
              <View style={styles.analyzing}>
                <ActivityIndicator size="small" color={colors.sageDeep} />
                <AppText variant="caption" color={colors.sageDeep} style={{ flex: 1 }}>
                  Extracting the person, email and company, then checking live sources…
                </AppText>
              </View>
            ) : null}
            {chosenModel ? (
              <AppText variant="caption" color={colors.textFaint} align="center">
                Using {chosenModel.label}
              </AppText>
            ) : null}
          </Card>

          <Card tone="inset" style={{ gap: 10 }}>
            <AppText variant="label" weight="700">
              What makes a good paste
            </AppText>
            {[
              ["Person", "A name, role or LinkedIn profile so we know who to write to."],
              ["Email", "Any address in the post. Only pasted addresses are used."],
              ["Phone / WhatsApp", "If the post includes a number, it appears below and opens WhatsApp on this phone."],
              ["Company", "A company name or website so facts stay grounded in real sources."]
            ].map(([title, body]) => (
              <View key={title} style={styles.tip}>
                <Ionicons name="checkmark-circle-outline" size={15} color={colors.sageDeep} />
                <AppText variant="caption" color={colors.textMuted} style={{ flex: 1, lineHeight: 18 }}>
                  <AppText variant="caption" weight="700" color={colors.text}>
                    {title}.{" "}
                  </AppText>
                  {body}
                </AppText>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {phase === "review" && analysis ? (
        <>
          {analysis.warnings?.length ? (
            <InlineNotice
              tone="gold"
              icon="alert-circle-outline"
              title="Check these before writing"
              body={analysis.warnings.join(" ")}
            />
          ) : null}

          <Card style={{ gap: 12 }}>
            <View style={styles.reviewHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="headline" numberOfLines={1}>
                  {companyName || analysis.company.name || "Company"}
                </AppText>
                <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
                  {[industry, location].filter(Boolean).join(" · ") || hostOf(website) || "From the post"}
                </AppText>
              </View>
              {website ? <Badge label="Website verified" tone="success" /> : <Badge label="No website found" tone="neutral" />}
            </View>

            <View style={styles.fieldGrid}>
              <Field
                label="Person"
                value={personName}
                onChangeText={setPersonName}
                placeholder="Jane Doe"
                autoCapitalize="words"
                containerStyle={{ flex: 1, minWidth: 150 }}
              />
              <Field
                label="Role"
                value={personPosition}
                onChangeText={setPersonPosition}
                placeholder="Engineering manager"
                containerStyle={{ flex: 1, minWidth: 150 }}
              />
            </View>

            <Field
              label="Recipient email"
              value={email}
              onChangeText={setEmail}
              placeholder="jane@acme.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              error={email.length > 0 && !emailValid ? "Enter a valid email address." : null}
              helper="Only addresses found in the pasted post are accepted."
            />

            <View style={styles.fieldGrid}>
              <Field
                label="Company"
                value={companyName}
                onChangeText={setCompanyName}
                placeholder="Acme"
                containerStyle={{ flex: 1, minWidth: 150 }}
              />
              <Field
                label="Website"
                value={website}
                onChangeText={setWebsite}
                placeholder="https://acme.com"
                autoCapitalize="none"
                keyboardType="url"
                containerStyle={{ flex: 1, minWidth: 150 }}
              />
            </View>

            <View style={styles.fieldGrid}>
              <Field
                label="Industry"
                value={industry}
                onChangeText={setIndustry}
                placeholder="Developer tools"
                containerStyle={{ flex: 1, minWidth: 150 }}
              />
              <Field
                label="Location"
                value={location}
                onChangeText={setLocation}
                placeholder="Remote"
                containerStyle={{ flex: 1, minWidth: 150 }}
              />
            </View>

            <Field
              label="Hiring role"
              value={hiringRole}
              onChangeText={setHiringRole}
              placeholder="Founding full-stack engineer"
            />

            <Field
              label="Company description"
              value={description}
              onChangeText={setDescription}
              multiline
              minHeight={86}
              placeholder="One or two grounded sentences about what the company does."
            />

            <Field
              label="Phone (optional)"
              value={phone}
              onChangeText={setPhone}
              placeholder="+91 …"
              keyboardType="phone-pad"
            />

            {reviewWhatsAppUrl ? (
              <Button
                size="sm"
                variant="secondary"
                icon="logo-whatsapp"
                label="Chat on WhatsApp"
                accessibilityLabel={`Chat with ${personName || "this person"} on WhatsApp`}
                onPress={() => void openWhatsApp(reviewWhatsAppUrl)}
              />
            ) : phone.trim() ? (
              <AppText variant="caption" color={colors.textMuted}>
                Add the country code (e.g. +91) so WhatsApp can open this chat.
              </AppText>
            ) : null}
          </Card>

          <Card style={{ gap: 10 }}>
            <Pressable onPress={() => setShowEvidence((value) => !value)} style={styles.evidenceHeader}>
              <Ionicons name="link-outline" size={16} color={colors.sageDeep} />
              <AppText variant="label" weight="600" style={{ flex: 1 }}>
                Evidence · {evidenceCount}
              </AppText>
              <AppText variant="caption" color={colors.textMuted}>
                {showEvidence ? "Hide" : "Show"}
              </AppText>
              <Ionicons name={showEvidence ? "chevron-up" : "chevron-down"} size={14} color={colors.textFaint} />
            </Pressable>
            {showEvidence
              ? analysis.evidence?.length
                ? analysis.evidence.map((source) => (
                    <View key={source.url} style={styles.evidenceRow}>
                      <AppText variant="caption" weight="600" numberOfLines={2}>
                        {source.title}
                      </AppText>
                      <AppText variant="caption" color={colors.sageDeep} numberOfLines={1}>
                        {hostOf(source.url)}
                      </AppText>
                      {source.content ? (
                        <AppText variant="caption" color={colors.textMuted} numberOfLines={3} style={{ lineHeight: 18 }}>
                          {source.content}
                        </AppText>
                      ) : null}
                    </View>
                  ))
                : (
                    <AppText variant="caption" color={colors.textMuted}>
                      No public evidence was attached. The draft will only use the pasted text.
                    </AppText>
                  )
              : null}
          </Card>

          <View style={{ gap: 8, paddingBottom: 8 }}>
            <Button
              size="lg"
              fullWidth
              label={draft.isPending ? "Writing the email…" : "Write email"}
              icon="create-outline"
              loading={draft.isPending}
              disabled={!canDraft}
              onPress={() => draft.mutate()}
            />
            <Button variant="ghost" label="Back to the post" onPress={() => setPhase("paste")} />
          </View>
        </>
      ) : null}

      {phase === "compose" && result ? (
        <>
          <Card tone="sage" style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="checkmark-circle" size={18} color={colors.sageDeep} />
              <AppText variant="label" weight="600" style={{ flex: 1 }}>
                Saved to {result.company.name}
              </AppText>
              <Button
                size="sm"
                variant="ghost"
                label="Open"
                onPress={() => router.push(`/company/${result.leadId}?contactId=${result.contactId}`)}
              />
            </View>
            <AppText variant="caption" color={colors.textMuted}>
              The person and company are now in your list. You can edit or rewrite this email any time.
            </AppText>
          </Card>

          <Card style={{ gap: 10 }}>
            <AppText variant="label" weight="600">
              Recipient email
            </AppText>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
              <Field
                value={editedEmail}
                onChangeText={setEditedEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                containerStyle={{ flex: 1 }}
                helper="Edits sync to the contact before you send."
              />
              <Button
                size="sm"
                variant="secondary"
                label="Update"
                disabled={!changedEmail || emailSaving}
                loading={emailSaving}
                onPress={saveEditedEmail}
              />
            </View>
            {composeWhatsAppUrl ? (
              <Button
                size="sm"
                variant="secondary"
                icon="logo-whatsapp"
                label="Chat on WhatsApp"
                accessibilityLabel={`Chat with ${result.contact.fullName || personName || "this person"} on WhatsApp`}
                onPress={() => void openWhatsApp(composeWhatsAppUrl)}
              />
            ) : null}
          </Card>

          <EmailComposer
            leadId={result.leadId}
            contactId={result.contactId}
            recipientName={result.contact.fullName || personName || "the recipient"}
            recipientEmail={result.contact.email ?? editedEmail}
            companyName={result.company.name}
            draft={result.draft}
            onSent={() => {
              void queryClient.invalidateQueries({ queryKey: qk.sent });
              void queryClient.invalidateQueries({ queryKey: qk.leads });
            }}
            onClose={reset}
          />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  steps: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 2 },
  step: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center"
  },
  stepDotActive: { backgroundColor: colors.sageSoft, borderColor: colors.sage },
  stepDotDone: { backgroundColor: colors.sage, borderColor: colors.sage },
  stepLine: { width: 22, height: 1.5, backgroundColor: colors.line, marginHorizontal: 2 },
  hintRow: { flexDirection: "row", gap: 6, alignItems: "flex-start" },
  analyzing: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 11,
    borderRadius: radius.md,
    backgroundColor: colors.sageSoft
  },
  tip: { flexDirection: "row", gap: 7, alignItems: "flex-start" },
  reviewHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  fieldGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  evidenceHeader: { flexDirection: "row", alignItems: "center", gap: 7 },
  evidenceRow: {
    gap: 2,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.lineSoft
  }
});
