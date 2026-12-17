import { useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMutation } from "@tanstack/react-query";
import { errorMessage } from "@/api/client";
import { assistantApi } from "@/api/endpoints";
import { useAuth } from "@/providers/auth";
import { Screen } from "@/components/ui/screen";
import { AppText } from "@/components/ui/text";
import { colors, radius, space } from "@/theme";

type Message = { id: string; role: "user" | "assistant"; content: string };

const suggestions = [
  "What should I do first?",
  "How do follow-ups work?",
  "Why is my email locked?",
  "How do I connect Gmail?"
];

const greeting =
  "Hi, I'm Ava. I can explain how ApplyEmail works and point you to the next step. Ask me anything about research, contacts, drafts or sending.";

export default function AssistantScreen() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([{ id: "hello", role: "assistant", content: greeting }]);
  const [input, setInput] = useState("");
  const listRef = useRef<FlatList<Message>>(null);

  const chat = useMutation({
    mutationFn: (history: Message[]) =>
      assistantApi.chat(history.map(({ role, content }) => ({ role, content }))),
    onSuccess: (result) => {
      setMessages((current) => [
        ...current,
        { id: `a-${Date.now()}`, role: "assistant", content: result.reply }
      ]);
    },
    onError: (error) => {
      setMessages((current) => [
        ...current,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: `I couldn't answer that just now. ${errorMessage(error)}`
        }
      ]);
    }
  });

  const typing = chat.isPending;
  const canSend = input.trim().length > 0 && !typing;

  function send(text?: string) {
    const content = (text ?? input).trim();
    if (!content || typing) return;
    const next: Message[] = [...messages, { id: `u-${messages.length + 1}`, role: "user", content }];
    setMessages(next);
    setInput("");
    chat.mutate(next.filter((message) => message.id !== "hello").slice(-18));
  }

  return (
    <Screen
      back
      title="Ask Ava"
      eyebrow="Assistant"
      subtitle={user?.name ? `Here to help, ${user.name.split(" ")[0]}.` : undefined}
      scroll={false}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
      >
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) =>
            item.role === "assistant" ? (
              <View style={styles.assistantRow}>
                <View style={styles.avatar}>
                  <Ionicons name="sparkles" size={14} color={colors.sageInk} />
                </View>
                <View style={styles.assistantBubble}>
                  <AppText variant="caption" color={colors.text} style={{ lineHeight: 20 }}>
                    {item.content}
                  </AppText>
                </View>
              </View>
            ) : (
              <View style={styles.userRow}>
                <View style={styles.userBubble}>
                  <AppText variant="caption" color={colors.textOnDark} style={{ lineHeight: 20 }}>
                    {item.content}
                  </AppText>
                </View>
              </View>
            )
          }
          ListFooterComponent={
            typing ? (
              <View style={styles.assistantRow}>
                <View style={styles.avatar}>
                  <Ionicons name="sparkles" size={14} color={colors.sageInk} />
                </View>
                <View style={styles.assistantBubble}>
                  <ActivityIndicator size="small" color={colors.sageDeep} />
                </View>
              </View>
            ) : undefined
          }
        />

        {messages.length <= 1 ? (
          <View style={styles.suggestions}>
            {suggestions.map((suggestion) => (
              <Pressable key={suggestion} onPress={() => send(suggestion)} style={styles.suggestion}>
                <AppText variant="caption" color={colors.sageDeep} weight="600">
                  {suggestion}
                </AppText>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.composer}>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Ask about ApplyEmail…"
            placeholderTextColor={colors.textFaint}
            selectionColor={colors.sageDeep}
            style={styles.input}
            multiline
            maxLength={2000}
            onSubmitEditing={() => send()}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            disabled={!canSend}
            onPress={() => send()}
            style={[styles.send, { backgroundColor: canSend ? colors.sage : colors.surfaceMuted }]}
          >
            <Ionicons name="arrow-up" size={18} color={canSend ? colors.sageInk : colors.textFaint} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: space.lg, paddingTop: 6, paddingBottom: 16, gap: 12 },
  assistantRow: { flexDirection: "row", alignItems: "flex-end", gap: 8, maxWidth: "92%" },
  userRow: { alignItems: "flex-end" },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: 9,
    backgroundColor: colors.sage,
    alignItems: "center",
    justifyContent: "center"
  },
  assistantBubble: {
    flexShrink: 1,
    padding: 12,
    borderRadius: radius.lg,
    borderBottomLeftRadius: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.lineSoft
  },
  userBubble: {
    maxWidth: "88%",
    padding: 12,
    borderRadius: radius.lg,
    borderBottomRightRadius: 5,
    backgroundColor: colors.ink
  },
  suggestions: { paddingHorizontal: space.lg, gap: 7, paddingBottom: 10 },
  suggestion: {
    alignSelf: "flex-start",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.sageSoft,
    borderWidth: 1,
    borderColor: "#DDE6CC"
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: space.lg,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    backgroundColor: colors.canvas
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    fontSize: 14,
    color: colors.ink
  },
  send: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center"
  }
});
