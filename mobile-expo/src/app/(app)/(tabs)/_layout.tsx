import { Tabs } from "expo-router";
import { StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/theme";

const icons = {
  index: ["sparkles-outline", "sparkles"] as const,
  companies: ["briefcase-outline", "briefcase"] as const,
  "quick-send": ["flash-outline", "flash"] as const,
  outreach: ["paper-plane-outline", "paper-plane"] as const,
  settings: ["person-circle-outline", "person-circle"] as const
};

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.sageDeep,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: styles.bar,
        tabBarLabelStyle: styles.label,
        sceneStyle: { backgroundColor: colors.canvas }
      }}
    >
      {(
        [
          ["index", "Research"],
          ["companies", "Companies"],
          ["quick-send", "Quick Send"],
          ["outreach", "Outreach"],
          ["settings", "You"]
        ] as const
      ).map(([name, label]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: label,
            tabBarIcon: ({ color, focused, size }) => {
              const pair = icons[name];
              return <Ionicons name={focused ? pair[1] : pair[0]} size={size ?? 22} color={color as string} />;
            }
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    paddingTop: 6
  },
  label: { fontSize: 10, fontWeight: "600", letterSpacing: -0.1 }
});
