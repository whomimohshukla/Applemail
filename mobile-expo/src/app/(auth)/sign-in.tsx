import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { authApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import { useAuth } from "@/providers/auth";
import { useToast } from "@/providers/toast";
import { AppText, Wordmark, serifFamily } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { colors, radius, shadow, space } from "@/theme";

type Stage = "details" | "code";

export default function SignInScreen() {
  const router = useRouter();
  const { signIn } = useAuth();
  const { notify } = useToast();

  const [stage, setStage] = useState<Stage>("details");
  const [intent, setIntent] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    timer.current = setInterval(() => setResendIn((value) => Math.max(0, value - 1)), 1000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [resendIn]);

  const sendCode = useMutation({
    mutationFn: () =>
      authApi.sendCode({
        intent,
        email: email.trim().toLowerCase(),
        ...(intent === "signup" && name.trim() ? { name: name.trim() } : {})
      }),
    onSuccess: () => {
      setError(null);
      setStage("code");
      setResendIn(45);
      notify("Check your inbox for a six-digit code.", "success");
    },
    onError: (mutationError) => setError(errorMessage(mutationError))
  });

  const verify = useMutation({
    mutationFn: () => signIn({ email: email.trim().toLowerCase(), code }),
    onSuccess: () => router.replace("/(app)/(tabs)"),
    onError: (mutationError) => setError(errorMessage(mutationError))
  });

  const emailValid = /^\S+@\S+\.\S+$/.test(email.trim());
  const canSend = emailValid && (intent === "login" || name.trim().length > 0) && !sendCode.isPending;
  const canVerify = /^\d{6}$/.test(code) && !verify.isPending;

  function editEmail() {
    setStage("details");
    setCode("");
    setError(null);
  }

  return (
    <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brandRow}>
            <View style={styles.mark}>
              <Ionicons name="mail" size={20} color={colors.sageInk} />
            </View>
            <Wordmark size={27} />
          </View>

          <View style={styles.hero}>
            <AppText variant="display" style={{ lineHeight: 36 }}>
              Cold emails that{"\n"}
              <AppText variant="display" serif italic color={colors.sageDeep}>
                sound like you.
              </AppText>
            </AppText>
            <AppText variant="body" color={colors.textMuted} style={{ lineHeight: 22, maxWidth: 330 }}>
              Research companies, find the right person, and send a personal note in minutes — not hours.
            </AppText>
          </View>

          <View style={styles.card}>
            {stage === "details" ? (
              <>
                <View style={{ gap: 4 }}>
                  <AppText variant="headline">Welcome</AppText>
                  <AppText variant="caption" color={colors.textMuted}>
                    Sign in with a one-time code. No password to remember.
                  </AppText>
                </View>

                <Segmented
                  options={[
                    { value: "login", label: "Sign in" },
                    { value: "signup", label: "Create account" }
                  ]}
                  value={intent}
                  onChange={(value) => {
                    setIntent(value);
                    setError(null);
                  }}
                />

                {intent === "signup" ? (
                  <Field
                    label="Your name"
                    value={name}
                    onChangeText={setName}
                    placeholder="Mimoh Shukla"
                    autoCapitalize="words"
                    autoComplete="name"
                    textContentType="name"
                    returnKeyType="next"
                  />
                ) : null}

                <Field
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  keyboardType="email-address"
                  returnKeyType="done"
                  onSubmitEditing={() => canSend && sendCode.mutate()}
                  error={error}
                />

                <Button
                  label={intent === "signup" ? "Create account" : "Email me a code"}
                  onPress={() => sendCode.mutate()}
                  disabled={!canSend}
                  loading={sendCode.isPending}
                  fullWidth
                  size="lg"
                  iconRight="arrow-forward"
                />

                <View style={styles.finePrintRow}>
                  <Ionicons name="shield-checkmark-outline" size={14} color={colors.sageDeep} />
                  <AppText variant="caption" color={colors.textMuted} style={{ flex: 1 }}>
                    We only use your email to sign you in. Google sign-in and Gmail sending are available in the
                    web app with the same account.
                  </AppText>
                </View>
              </>
            ) : (
              <>
                <View style={{ gap: 4 }}>
                  <AppText variant="headline">Enter your code</AppText>
                  <AppText variant="caption" color={colors.textMuted}>
                    Sent to <AppText variant="caption" weight="600" color={colors.ink}>{email.trim().toLowerCase()}</AppText>
                  </AppText>
                </View>

                <Field
                  label="Six-digit code"
                  value={code}
                  onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  maxLength={6}
                  autoFocus
                  style={styles.codeInput}
                  error={error}
                  onSubmitEditing={() => canVerify && verify.mutate()}
                />

                <Button
                  label="Verify and continue"
                  onPress={() => verify.mutate()}
                  disabled={!canVerify}
                  loading={verify.isPending}
                  fullWidth
                  size="lg"
                  iconRight="arrow-forward"
                />

                <View style={styles.codeActions}>
                  <Pressable onPress={editEmail} hitSlop={8} style={styles.textButton}>
                    <AppText variant="caption" weight="600" color={colors.textMuted}>
                      Use a different email
                    </AppText>
                  </Pressable>
                  <Pressable
                    hitSlop={8}
                    disabled={resendIn > 0 || sendCode.isPending}
                    onPress={() => sendCode.mutate()}
                    style={styles.textButton}
                  >
                    <AppText variant="caption" weight="600" color={resendIn > 0 ? colors.textFaint : colors.sageDeep}>
                      {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
                    </AppText>
                  </Pressable>
                </View>
              </>
            )}
          </View>

          <View style={styles.quote}>
            <AppText variant="caption" color={colors.textMuted} align="center" style={{ lineHeight: 19 }}>
              <AppText variant="caption" serif italic color={colors.text} style={{ fontSize: 15 }}>
                “A short, specific email beats a perfect template.”
              </AppText>
              {"\n"}— the ApplyEmail rule
            </AppText>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {sendCode.isPending || verify.isPending ? (
        <View style={styles.blocking} pointerEvents="none">
          <ActivityIndicator color={colors.sageDeep} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: {
    paddingHorizontal: space.xl,
    paddingTop: space.lg,
    paddingBottom: space.xxl,
    gap: space.xxl
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  mark: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: colors.sage,
    alignItems: "center",
    justifyContent: "center"
  },
  hero: { gap: 12, marginTop: 4 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    padding: space.xl,
    gap: space.lg,
    ...shadow.card
  },
  codeInput: {
    fontSize: 26,
    fontWeight: "700",
    letterSpacing: 10,
    textAlign: "center",
    fontFamily: serifFamily
  },
  codeActions: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  textButton: { paddingVertical: 4 },
  finePrintRow: { flexDirection: "row", alignItems: "flex-start", gap: 7 },
  quote: { paddingHorizontal: space.lg, gap: 4 },
  blocking: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(247,245,240,0.55)",
    alignItems: "center",
    justifyContent: "center"
  }
});
