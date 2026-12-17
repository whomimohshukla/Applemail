import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ViewStyle
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, space } from "@/theme";
import { AppText } from "./text";

export function Screen({
  children,
  title,
  eyebrow,
  subtitle,
  back,
  right,
  scroll = true,
  refreshing,
  onRefresh,
  contentStyle,
  footer,
  keyboard = false,
  edges = ["top"]
}: {
  children: ReactNode;
  title?: string;
  eyebrow?: string;
  subtitle?: string;
  back?: boolean;
  right?: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: ViewStyle;
  footer?: ReactNode;
  keyboard?: boolean;
  edges?: ("top" | "bottom" | "left" | "right")[];
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const hasHeader = Boolean(title || back || eyebrow);

  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: footer ? 150 : 120 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={Boolean(refreshing)}
            onRefresh={onRefresh}
            tintColor={colors.sageDeep}
            colors={[colors.sageDeep]}
            progressBackgroundColor={colors.surface}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, contentStyle]}>{children}</View>
  );

  return (
    <SafeAreaView edges={edges} style={styles.root}>
      {hasHeader ? (
        <View style={[styles.header, back ? null : styles.headerNoBack]}>
          {back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={10}
              onPress={() => (router.canGoBack() ? router.back() : router.replace("/(app)/(tabs)"))}
              style={({ pressed }) => [styles.backButton, pressed && { opacity: 0.65 }]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.ink} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1, gap: 3 }}>
            {eyebrow ? (
              <AppText variant="eyebrow" color={colors.sageDeep}>
                {eyebrow}
              </AppText>
            ) : null}
            {title ? (
              <AppText variant="title" numberOfLines={1} style={styles.title}>
                {title}
              </AppText>
            ) : null}
            {subtitle ? (
              <AppText variant="caption" color={colors.textMuted} numberOfLines={2}>
                {subtitle}
              </AppText>
            ) : null}
          </View>
          {right}
        </View>
      ) : null}

      {keyboard ? (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
        >
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}

      {footer ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 18) + (edges.includes("bottom") ? 0 : 8) }]}>
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: space.xl,
    paddingTop: 4,
    paddingBottom: 14
  },
  headerNoBack: { paddingTop: 8 },
  title: { fontSize: 30, lineHeight: 36 },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
    ...shadow.soft
  },
  content: {
    paddingHorizontal: space.xl,
    paddingTop: 6,
    gap: 18
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.xl,
    paddingTop: 14,
    backgroundColor: colors.canvas,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    ...shadow.up
  }
});
