import { Redirect, Stack } from "expo-router";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useAuth } from "@/providers/auth";
import { colors } from "@/theme";

export default function AppLayout() {
  const { user, initializing } = useAuth();

  if (initializing) {
    return (
      <View style={styles.wrap}>
        <ActivityIndicator color={colors.sageDeep} />
      </View>
    );
  }

  if (!user) return <Redirect href="/(auth)/sign-in" />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.canvas },
        animation: "slide_from_right"
      }}
    >
      <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
      <Stack.Screen name="company/[id]" />
      <Stack.Screen name="runs/[id]" />
      <Stack.Screen name="campaigns/new" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
      <Stack.Screen name="campaigns/[id]" />
      <Stack.Screen name="resume" />
      <Stack.Screen name="billing" />
      <Stack.Screen name="assistant" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
      <Stack.Screen name="gmail-connected" options={{ animation: "fade" }} />
    </Stack>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.canvas }
});
