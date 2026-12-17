import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, space } from "@/theme";
import { AppText } from "@/components/ui/text";

const toastTones: Record<ToastTone, { background: string; border: string; text: string; icon: keyof typeof Ionicons.glyphMap }> = {
  success: { background: colors.successSoft, border: "#DDE9C8", text: colors.success, icon: "checkmark-circle-outline" },
  error: { background: colors.dangerSoft, border: "#F1CFC5", text: colors.danger, icon: "alert-circle-outline" },
  info: { background: colors.ink, border: colors.ink, text: colors.textOnDark, icon: "information-circle-outline" }
};

type ToastTone = "success" | "error" | "info";

type Toast = { id: number; message: string; tone: ToastTone };

const ToastContext = createContext<{
  notify: (message: string, tone?: ToastTone) => void;
} | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const [translate] = useState(() => new Animated.Value(14));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();

  const hide = useCallback(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }),
      Animated.timing(translate, { toValue: 10, duration: 160, useNativeDriver: true })
    ]).start(() => setToast(null));
  }, [opacity, translate]);

  const notify = useCallback(
    (message: string, tone: ToastTone = "info") => {
      if (timer.current) clearTimeout(timer.current);
      setToast({ id: Date.now(), message, tone });
      opacity.setValue(0);
      translate.setValue(14);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.spring(translate, { toValue: 0, damping: 18, stiffness: 220, useNativeDriver: true })
      ]).start();
      timer.current = setTimeout(hide, 3400);
    },
    [hide, opacity, translate]
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const value = useMemo(() => ({ notify }), [notify]);
  const tone = toast ? toastTones[toast.tone] : toastTones.info;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.wrap,
            {
              bottom: insets.bottom + 78,
              opacity,
              transform: [{ translateY: translate }],
              backgroundColor: tone.background,
              borderColor: tone.border
            }
          ]}
        >
          <Ionicons name={tone.icon} size={17} color={tone.text} />
          <AppText variant="caption" weight="600" color={tone.text} style={{ flex: 1, lineHeight: 18 }}>
            {toast.message}
          </AppText>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context;
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: space.lg,
    right: space.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    ...shadow.card
  }
});
