/** Same authenticated bell history as the web (notifyrules.ts), not a second notification store. */
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BellItem, HeldReason } from "../../../server/src/clientshared/notificationHistory";
import { Character } from "../components/Character";
import { Icon } from "../components/Icon";
import { Button, Card, Empty, ErrorNote, Loading, text } from "../components/ui";
import { errText, useT, type Key } from "../i18n";
import { relTime } from "../lib/format";
import { useStore } from "../state/store";
import { useTheme } from "../theme";
import type { RootStack } from "./types";

type Bell = { items: BellItem[]; unread: number };
const reasonKey: Record<HeldReason, Key> = {
  "": "notify.history.held", atDesk: "notify.history.atDesk", quick: "notify.history.quick",
  quiet: "notify.history.quiet", kindOff: "notify.history.kindOff", muted: "notify.history.muted",
  noDevice: "notify.history.noDevice", repeat: "notify.history.repeat", inCall: "notify.history.inCall",
};
export function NotificationCenterScreen() {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const nav = useNavigation<NativeStackNavigationProp<RootStack>>();
  const user = useStore(s => s.user);
  const origin = useStore(s => s.origin);
  const bots = useStore(s => s.bots);
  const [history, setHistory] = useState<Bell | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [marking, setMarking] = useState(false);
  const focused = useRef(false);
  const seq = useRef(0);
  const current = useCallback(() => {
    const s = useStore.getState();
    return focused.current && !!user && s.boot === "ready" && s.user?.id === user.id && s.origin === origin;
  }, [user, origin]);
  const load = useCallback(async () => {
    if (!current()) return;
    const id = ++seq.current;
    try {
      const r = await useStore.getState().call<Bell>("GET", "/bell?limit=50");
      if (current() && id === seq.current) { setHistory(r); setError(null); }
    } catch (e) { if (current() && id === seq.current) setError(errText(e)); }
  }, [current]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    setHistory(null); setError(null); setRefreshing(false); setMarking(false);
    void load();
    const timer = setInterval(() => void load(), 30_000);
    return () => { focused.current = false; seq.current++; clearInterval(timer); };
  }, [load]));
  const mark = async () => {
    if (!current() || marking) return;
    setMarking(true);
    try {
      await useStore.getState().call("POST", "/bell/read");
      if (current()) await load();
    } catch (e) { if (current()) setError(errText(e)); }
    finally { if (current()) setMarking(false); }
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ padding: 16, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("common.back")} onPress={() => nav.canGoBack() ? nav.goBack() : nav.navigate("Main", { screen: "Bots" })} style={{ minWidth: 44, minHeight: 44, justifyContent: "center" }}>
            <Icon name="back" color={c.text} />
          </Pressable>
          <Text accessibilityRole="header" style={[text.h1, { color: c.text, flex: 1 }]}>{t("notify.history.title")}</Text>
        </View>
        <Text style={{ color: c.text2 }}>{t("notify.history.hint")}</Text>
        {history && <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ color: c.text, flex: 1 }}>{t("notify.history.unread", { n: history.unread })}</Text>
          <Button small variant="ghost" label={t("notify.history.markRead")} disabled={!history.unread} busy={marking} onPress={() => void mark()} />
        </View>}
        <ErrorNote>{error}</ErrorNote>
      </View>
      {!history && !error ? <Loading /> : <FlatList
        data={history?.items ?? []}
        keyExtractor={i => String(i.id)}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={c.text2} colors={[c.brand]} onRefresh={async () => { setRefreshing(true); await load(); if (current()) setRefreshing(false); }} />}
        contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: insets.bottom + 24, gap: 10, flexGrow: 1 }}
        ListEmptyComponent={error ? undefined : <Empty icon="bell" title={t("notify.history.empty")} />}
        renderItem={({ item }) => {
          const bot = item.botId ? bots[item.botId] : undefined;
          return <Card style={{ padding: 12, borderColor: item.read ? c.border : c.brand }}>
            <Pressable accessibilityRole={bot ? "button" : undefined} disabled={!bot} onPress={() => {
              if (bot && current() && useStore.getState().bots[bot.id]) nav.navigate("Chat", { botId: bot.id });
            }} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
              {bot ? <Character bot={bot} size={44} state="idle" /> : <Icon name="bell" color={c.text2} size={30} />}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontSize: 16, fontWeight: item.read ? "500" : "700", color: c.text }}>{item.title}</Text>
                <Text style={{ fontSize: 14, color: c.text2 }}>{item.body}</Text>
                <Text style={{ fontSize: 12, color: c.text3 }}>{item.sent ? t("notify.history.attempted") : t(reasonKey[item.reason] ?? "notify.history.held")} · {relTime(item.at, t.locale)}</Text>
              </View>
              {bot && <Icon name="chevron" color={c.text3} size={16} />}
            </Pressable>
          </Card>;
        }}
      />}
    </View>
  );
}
