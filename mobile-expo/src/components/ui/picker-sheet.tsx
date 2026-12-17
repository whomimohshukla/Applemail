import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, radius, space } from "@/theme";
import { AppText } from "./text";
import { Field } from "./field";
import { Button } from "./button";
import { EmptyState } from "./states";

export type PickerItem = { id: string; title: string; subtitle?: string; disabled?: boolean };

export function PickerSheet({
  visible,
  title,
  items,
  selectedId,
  onSelect,
  onClose,
  searchable = true
}: {
  visible: boolean;
  title: string;
  items: PickerItem[];
  selectedId?: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  searchable?: boolean;
}) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(term) ||
        (item.subtitle ? item.subtitle.toLowerCase().includes(term) : false)
    );
  }, [items, search]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <AppText variant="headline" style={{ flex: 1 }} numberOfLines={1}>
            {title}
          </AppText>
          <Button size="sm" variant="ghost" label="Close" onPress={onClose} />
        </View>
        {searchable ? (
          <View style={{ paddingHorizontal: space.lg, paddingBottom: 10 }}>
            <Field
              value={search}
              onChangeText={setSearch}
              placeholder="Search"
              autoCapitalize="none"
              autoCorrect={false}
              right={<Ionicons name="search" size={16} color={colors.textFaint} />}
            />
          </View>
        ) : null}
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 30, gap: 8 }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => {
            const active = item.id === selectedId;
            return (
              <Pressable
                disabled={item.disabled}
                onPress={() => {
                  onSelect(item.id);
                  onClose();
                }}
                style={[styles.row, active && styles.rowActive, item.disabled ? { opacity: 0.45 } : null]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="label" weight={active ? "700" : "500"} numberOfLines={1}>
                    {item.title}
                  </AppText>
                  {item.subtitle ? (
                    <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
                      {item.subtitle}
                    </AppText>
                  ) : null}
                </View>
                {active ? <Ionicons name="checkmark-circle" size={18} color={colors.sageDeep} /> : null}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <EmptyState compact icon="search-outline" title="Nothing found" body="Try a different search." />
          }
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: space.lg,
    paddingVertical: 12
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 13,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    backgroundColor: colors.surface
  },
  rowActive: { borderColor: colors.sage, backgroundColor: colors.sageSoft }
});
