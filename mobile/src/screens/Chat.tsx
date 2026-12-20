import { useFocusEffect, useIsFocused, useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, FlatList, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { readingInsets } from "../readingInsets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CallPanel } from "../components/CallPanel";
import { CardView } from "../components/Cards";
import { ActivityLine, DayDivider, EventRow, MessageBubble, NoticeRow, StepGroup } from "../components/Chat";
import { Character, useCharacterState } from "../components/Character";
import { Composer } from "../components/Composer";
import { ModelHealthBanner } from "../components/ModelHealthBanner";
import { TaskLanes } from "../components/TaskLanes";
import { Icon } from "../components/Icon";
import { Button, Empty, ErrorNote, Loading, tap } from "../components/ui";
import { useT } from "../i18n";
import { buildItems, type Item } from "../state/items";
import { useStore } from "../state/store";
import { useTheme } from "../theme";
import { callsAvailable, startCall, useCall } from "../voice/call";
import type { RootStack } from "./types";

export function ChatScreen() {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const layout = readingInsets(useWindowDimensions().width, insets, 760);
  const nav = useNavigation<NativeStackNavigationProp<RootStack>>();
  const { botId } = useRoute<RouteProp<RootStack, "Chat">>().params;
  const bot = useStore((s) => s.bots[botId]);
  const live = useStore((s) => s.live[botId]);
  const characterState = useCharacterState(botId);
  const thread = useStore((s) => s.threads[botId]);
  const user = useStore((s) => s.user);
  const inCall = useCall((s) => s.call?.botId === botId);
  const focused = useIsFocused();
  const scope = JSON.stringify([user?.id ?? "", botId, bot?.generation ?? 0]);
  const [typingScope, setTypingScope] = useState("");
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setTyping = useCallback((active: boolean) => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    if (!active || !focused || inCall) { setTypingScope(""); return; }
    setTypingScope(scope);
    typingTimer.current = setTimeout(() => setTypingScope(""), 1200);
  }, [scope, focused, inCall]);
  useEffect(() => {
    setTypingScope("");
    return () => { if (typingTimer.current) clearTimeout(typingTimer.current); };
  }, [scope, focused, inCall]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", state => { if (state !== "active") setTyping(false); });
    return () => sub.remove();
  }, [setTyping]);
  const typing = focused && !inCall && typingScope === scope;

  useFocusEffect(useCallback(() => {
    const s = useStore.getState();
    s.setOpenBot(botId);
    void s.loadRows(botId, true);
    void s.loadBundle(botId);
    if (s.bots[botId]?.unread) void s.markRead(botId);
    return () => { if (useStore.getState().openBotId === botId) useStore.getState().setOpenBot(null); };
  }, [botId]));
  useEffect(() => { if (bot?.unread && useStore.getState().openBotId === botId) void useStore.getState().markRead(botId); }, [bot?.unread, botId]);

  const blocked = useStore((s) => s.blocked);
  const hidden = useMemo(() => new Set(blocked), [blocked]);
  const items = useMemo(() => buildItems(thread?.rows ?? [], !!live?.running, bot?.access ? user?.id : undefined, hidden).reverse(), [thread?.rows, live?.running, bot?.access, user?.id, hidden]);

  if (!bot) return <View style={{ ...layout, flex: 1, backgroundColor: c.bg }}><Empty icon="bots" text={t("common.removedBot")} action={<Button label={t("common.back")} onPress={() => nav.goBack()} />} /></View>;

  const renderItem = ({ item }: { item: Item }) => {
    switch (item.t) {
      case "day": return <DayDivider at={item.at} />;
      case "msg": return <MessageBubble bot={bot} row={item.row} body={item.body} mine={item.mine} first={item.first} />;
      case "steps": return <StepGroup rows={item.rows} live={item.live} />;
      case "row": {
        const b = item.row.body;
        if (b.kind === "card") return <CardView card={b.card} bot={bot} seq={item.row.seq} />;
        if (b.kind === "notice") return <NoticeRow body={b} botId={bot.id} seq={item.row.seq} />;
        if (b.kind === "event" && b.quiet) return null; // a technical line (routine started, nothing new): never shown in the chat
        if (b.kind === "event") return <EventRow body={b} />;
        return null;
      }
    }
  };

  return (
    <View style={{ ...layout, flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.header, { paddingTop: insets.top + 6, backgroundColor: c.surface, borderColor: c.border }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("common.back")} onPress={() => nav.goBack()} hitSlop={8} style={styles.headerBtn}>
          <Icon name="back" size={24} color={c.text} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`${bot.name}, ${t("chat.details")}`} onPress={() => { tap(); nav.navigate("Details", { botId }); }} style={styles.headerMain}>
          <Character bot={bot} size={36} state={characterState} liveFace typing={typing} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{bot.name}</Text>
            {live?.awaiting || live?.running || (bot.label && bot.label !== bot.name) ? (
              <Text numberOfLines={1} style={{ color: live?.awaiting ? c.warn : c.text3, fontSize: 14 }}>{live?.awaiting ? t("bots.status.attention") : live?.running ? t("bots.status.working") : bot.label}</Text>
            ) : null}
          </View>
        </Pressable>
        {callsAvailable && bot.kind === "agent" && (!bot.access || bot.access.canTalk) && !inCall ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("call.start")} onPress={() => { tap(); void startCall(botId); }} hitSlop={8} style={styles.headerBtn}>
            <Icon name="call" size={22} color={c.text2} />
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t("chat.details")} onPress={() => { tap(); nav.navigate("Details", { botId }); }} hitSlop={8} style={styles.headerBtn}>
          <Icon name="info" size={22} color={c.text2} />
        </Pressable>
      </View>
      {/* Android edge-to-edge can keep the window full-height even with adjustResize. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }} keyboardVerticalOffset={0}>
        {!thread?.loaded && thread?.error ? (
          <View style={{ padding: 16, gap: 12 }}><ErrorNote>{thread.error}</ErrorNote><Button variant="ghost" label={t("common.tryAgain")} onPress={() => void useStore.getState().loadRows(botId, true)} /></View>
        ) : !thread?.loaded ? <View style={{ flex: 1 }}><Loading /></View> : items.length === 0 ? (
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }} keyboardShouldPersistTaps="handled">
            <View style={{ alignItems: "center", padding: 24, gap: 12 }}>
              <Character bot={bot} size={88} state={characterState} typing={typing} />
              <Text style={{ color: c.text, fontSize: 20, fontWeight: "700" }}>{bot.name}</Text>
              <Text style={{ color: c.text2, textAlign: "center", lineHeight: 21, fontSize: 15 }}>{bot.description || t(bot.kind === "room" ? "chat.emptyRoom" : "chat.empty")}</Text>
            </View>
            <ActivityLine live={live} />
          </ScrollView>
        ) : (
          <FlatList
            inverted
            data={items}
            keyExtractor={(i) => i.key}
            renderItem={renderItem}
            onEndReached={() => void useStore.getState().loadEarlier(botId)}
            onEndReachedThreshold={0.3}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={{ paddingVertical: 8, flexGrow: 1 }}
            ListHeaderComponent={<ActivityLine live={live} rows={thread?.rows} />}
            ListFooterComponent={thread.loadingEarlier ? <ActivityIndicator style={{ margin: 12 }} color={c.text3} /> : undefined}
          />
        )}
        <View style={{ paddingBottom: insets.bottom }}>
          {inCall ? <CallPanel bot={bot} /> : <><ModelHealthBanner bot={bot} /><TaskLanes bot={bot} live={live} rows={thread?.rows} /><Composer bot={bot} live={live} onTyping={setTyping} /></>}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  headerBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
});
