import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius } from "@/theme";
import { AppText } from "./text";

type Props = TextInputProps & {
  label?: string;
  helper?: string;
  error?: string | null;
  right?: ReactNode;
  containerStyle?: object;
  minHeight?: number;
};

export function Field({
  label,
  helper,
  error,
  right,
  containerStyle,
  minHeight,
  secureTextEntry,
  multiline,
  style,
  ...rest
}: Props) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(Boolean(secureTextEntry));

  return (
    <View style={[{ gap: 7 }, containerStyle]}>
      {label ? (
        <View style={styles.labelRow}>
          <AppText style={styles.label}>{label}</AppText>
          {error ? (
            <AppText variant="caption" color={colors.danger} numberOfLines={1} style={{ flexShrink: 1 }}>
              {error}
            </AppText>
          ) : null}
        </View>
      ) : null}
      <View
        style={[
          styles.ring,
          {
            backgroundColor: error ? colors.dangerSoft : focused ? colors.sageSoft : "transparent"
          }
        ]}
      >
        <View
          style={[
            styles.shell,
            {
              borderColor: error ? "#DDA08E" : focused ? colors.sageDeep : colors.line,
              minHeight: minHeight ?? (multiline ? 110 : 50)
            }
          ]}
        >
          <TextInput
            {...rest}
            multiline={multiline}
            secureTextEntry={hidden}
            placeholderTextColor={colors.textFaint}
            selectionColor={colors.sageDeep}
            onFocus={(event) => {
              setFocused(true);
              rest.onFocus?.(event);
            }}
            onBlur={(event) => {
              setFocused(false);
              rest.onBlur?.(event);
            }}
            style={[
              styles.input,
              multiline ? styles.multiline : null,
              { textAlignVertical: multiline ? "top" : "center" },
              style
            ]}
          />
          {secureTextEntry ? (
            <Pressable hitSlop={10} onPress={() => setHidden((value) => !value)} style={styles.side}>
              <Ionicons name={hidden ? "eye-outline" : "eye-off-outline"} size={18} color={colors.textMuted} />
            </Pressable>
          ) : right ? (
            <View style={styles.side}>{right}</View>
          ) : null}
        </View>
      </View>
      {helper ? (
        <AppText variant="caption" color={colors.textFaint} style={{ lineHeight: 17 }}>
          {helper}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  labelRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { fontSize: 12.5, fontWeight: "600", color: colors.textMuted, letterSpacing: 0.1 },
  ring: { borderRadius: radius.md + 3, padding: 3 },
  shell: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    overflow: "hidden"
  },
  input: {
    flex: 1,
    fontSize: 15.5,
    color: colors.ink,
    paddingVertical: 12,
    letterSpacing: -0.1
  },
  multiline: { paddingTop: 13, paddingBottom: 13, lineHeight: 23 },
  side: { paddingLeft: 10, alignSelf: "center" }
});
