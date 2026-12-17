import { Pressable, StyleSheet, View } from "react-native";
import { colors, radius, shadow } from "@/theme";
import { AppText } from "./text";

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  style
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  style?: object;
}) {
  return (
    <View style={[styles.wrap, style]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            style={[styles.item, active && styles.itemActive]}
          >
            <AppText
              variant="caption"
              weight={active ? "700" : "500"}
              color={active ? colors.ink : colors.textMuted}
              numberOfLines={1}
              style={{ fontSize: 13 }}
            >
              {option.label}
              {option.count !== undefined ? (
                <AppText variant="caption" color={active ? colors.sageDeep : colors.textFaint} style={{ fontSize: 12.5 }}>
                  {`  ${option.count}`}
                </AppText>
              ) : null}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    padding: 4,
    gap: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSunken,
    borderWidth: 1,
    borderColor: colors.lineSoft
  },
  item: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    height: 38,
    borderRadius: radius.pill
  },
  itemActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    ...shadow.soft
  }
});
