import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type ViewStyle
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow } from "@/theme";
import { AppText } from "./text";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "dark" | "gold";
type Size = "sm" | "md" | "lg";

type Props = Omit<PressableProps, "children" | "style"> & {
  label?: string;
  children?: ReactNode;
  variant?: Variant;
  size?: Size;
  icon?: keyof typeof Ionicons.glyphMap;
  iconRight?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  fullWidth?: boolean;
  style?: ViewStyle;
};

const heights: Record<Size, number> = { sm: 38, md: 48, lg: 54 };
const fontSizes: Record<Size, number> = { sm: 12.5, md: 14.5, lg: 15.5 };
const paddings: Record<Size, number> = { sm: 16, md: 20, lg: 22 };

export function Button({
  label,
  children,
  variant = "primary",
  size = "md",
  icon,
  iconRight,
  loading,
  disabled,
  fullWidth,
  style,
  ...rest
}: Props) {
  const palette = palettes[variant];
  const isDisabled = disabled || loading;
  const content = children ?? label;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        {
          height: heights[size],
          backgroundColor: pressed && !isDisabled ? palette.pressed : palette.background,
          borderColor: palette.border,
          opacity: isDisabled ? 0.45 : 1,
          alignSelf: fullWidth ? "stretch" : "flex-start",
          paddingHorizontal: paddings[size],
          transform: [{ scale: pressed && !isDisabled ? 0.985 : 1 }]
        },
        variant === "primary" && !isDisabled ? shadow.lift : null,
        variant === "secondary" && !isDisabled ? shadow.soft : null,
        style
      ]}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.text} />
      ) : (
        <View style={styles.content}>
          {icon ? <Ionicons name={icon} size={fontSizes[size] + 3} color={palette.text} /> : null}
          {typeof content === "string" ? (
            <AppText
              style={{
                fontSize: fontSizes[size],
                fontWeight: "600",
                color: palette.text,
                letterSpacing: -0.15
              }}
              numberOfLines={1}
            >
              {content}
            </AppText>
          ) : (
            content
          )}
          {iconRight ? <Ionicons name={iconRight} size={fontSizes[size] + 2} color={palette.text} /> : null}
        </View>
      )}
    </Pressable>
  );
}

const palettes: Record<Variant, { background: string; pressed: string; border: string; text: string }> = {
  primary: {
    background: colors.sageDark,
    pressed: "#33402A",
    border: colors.sageDeep,
    text: colors.textOnDark
  },
  secondary: {
    background: colors.surface,
    pressed: colors.surfaceMuted,
    border: colors.line,
    text: colors.ink
  },
  ghost: { background: "transparent", pressed: colors.sageSoft, border: "transparent", text: colors.inkSoft },
  danger: { background: colors.dangerSoft, pressed: "#F6DAD2", border: "#EFC6BB", text: colors.danger },
  dark: { background: colors.ink, pressed: "#2C2820", border: colors.ink, text: colors.textOnDark },
  gold: { background: colors.gold, pressed: "#F5DC8E", border: colors.goldDeep, text: colors.goldInk }
};

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  content: { flexDirection: "row", alignItems: "center", gap: 8 }
});
