import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import { colors, radius } from "@/theme";
import { initials } from "@/lib/format";
import { AppText } from "./text";

const palettes = [
  { background: colors.sageSoft, text: colors.sageDeep },
  { background: colors.goldSoft, text: colors.goldInk },
  { background: colors.orangeSoft, text: colors.orangeDeep },
  { background: "#EEEAE0", text: colors.text }
];

export function Avatar({
  name,
  size = 40,
  url
}: {
  name: string;
  size?: number;
  url?: string | null;
}) {
  const palette = palettes[(name.charCodeAt(0) || 0) % palettes.length]!;

  if (url) {
    return (
      <Image
        source={{ uri: url }}
        style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: colors.surfaceMuted }}
        contentFit="contain"
        transition={160}
      />
    );
  }

  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: Math.min(radius.md, size / 3),
          backgroundColor: palette.background
        }
      ]}
    >
      <AppText style={{ color: palette.text, fontWeight: "700", fontSize: size * 0.36 }}>{initials(name)}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: "center", justifyContent: "center" }
});
