import { Redirect } from "expo-router";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import { useAuth } from "@/providers/auth";
import { colors } from "@/theme";

export default function Index() {
  const { user, initializing } = useAuth();

  if (initializing) {
    return (
      <View style={styles.wrap}>
        <ActivityIndicator color={colors.sageDeep} />
      </View>
    );
  }

  return <Redirect href={user ? "/(app)/(tabs)" : "/(auth)/sign-in"} />;
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.canvas }
});
