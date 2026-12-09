/**
 * Settings → Notifications: which kinds of notification reach this account's phones and browsers, and quiet hours (the
 * server decides for every device: server/src/push.ts pushSettings, PUT /api/push/settings), and Settings → « Personnes
 * bloquées » (server/src/moderation.ts). The Android channels of each kind are tuned in the phone's own settings too.
 */
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PushSettings } from "../api/types";
import { errText, useT, type Key } from "../i18n";
import { useStore } from "../state/store";
import { useTheme } from "../theme";
import { Button, Card, ErrorNote, Field, Loading, Row, SectionTitle, tap } from "./ui";

/** The kinds shown, in this order (server shared.ts PUSH_KINDS; « nudge » follows « reply »). */
export const PREF_KINDS = ["needs", "reply", "call", "gem", "routine", "computer", "announce"] as const;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const deviceZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Text accessibilityRole="header" style={{ color: c.text, fontSize: 20, fontWeight: "700", flex: 1 }}>{title}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8}><Text style={{ color: c.info, fontSize: 16, fontWeight: "600" }}>{t("common.close")}</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24 }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

export function NotifyPrefsSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const call = useStore((s) => s.call);
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [start, setStart] = useState("22:00");
  const [end, setEnd] = useState("07:00");
  useEffect(() => {
    call<{ settings: PushSettings }>("GET", "/push").then((r) => { setSettings(r.settings); setStart(r.settings.quiet.start); setEnd(r.settings.quiet.end); }, (e) => setError(errText(e)));
  }, [call]);
  const save = async (patch: Partial<Pick<PushSettings, "kinds" | "quiet">>) => {
    if (!settings) return;
    const next = { ...settings, ...patch, kinds: { ...settings.kinds, ...(patch.kinds ?? {}) }, quiet: { ...settings.quiet, ...(patch.quiet ?? {}) } };
    setSettings(next);
    setError(null);
    try { const r = await call<{ settings: PushSettings }>("PUT", "/push/settings", { kinds: next.kinds, quiet: next.quiet }); setSettings(r.settings); }
    catch (e) { setError(errText(e)); }
  };
  const saveHours = () => { if (HHMM.test(start) && HHMM.test(end)) void save({ quiet: { ...settings!.quiet, start, end, timezone: deviceZone() } }); else setError(t("push.quiet.bad")); };
  return (
    <Sheet title={t("push.prefs")} onClose={onClose}>
      {!settings ? (error ? <ErrorNote>{error}</ErrorNote> : <Loading />) : (
        <>
          <SectionTitle>{t("push.what")}</SectionTitle>
          <Card style={{ padding: 0 }}>
            {PREF_KINDS.map((k) => (
              <Row key={k} title={t(`push.kind.${k}` as Key)} subtitle={t(`push.kind.${k}Hint` as Key)} right={<Switch value={settings.kinds[k] !== false} onValueChange={(v) => { tap(); void save({ kinds: { ...settings.kinds, [k]: v } }); }} accessibilityLabel={t(`push.kind.${k}` as Key)} />} />
            ))}
          </Card>
          <SectionTitle>{t("push.quiet")}</SectionTitle>
          <Card style={{ padding: 0 }}>
            <Row title={t("push.quiet.on")} subtitle={t("push.quiet.hint")} right={<Switch value={settings.quiet.enabled} onValueChange={(v) => { tap(); void save({ quiet: { ...settings.quiet, enabled: v, timezone: deviceZone() } }); }} accessibilityLabel={t("push.quiet.on")} />} />
          </Card>
          {settings.quiet.enabled ? (
            <View style={{ gap: 10, marginTop: 10 }}>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}><Field label={t("push.quiet.start")} value={start} onChangeText={setStart} keyboardType="numbers-and-punctuation" maxLength={5} placeholder="22:00" /></View>
                <View style={{ flex: 1 }}><Field label={t("push.quiet.end")} value={end} onChangeText={setEnd} keyboardType="numbers-and-punctuation" maxLength={5} placeholder="07:00" /></View>
              </View>
              <Button small variant="ghost" label={t("push.quiet.save")} onPress={saveHours} />
            </View>
          ) : null}
          <ErrorNote>{error}</ErrorNote>
        </>
      )}
    </Sheet>
  );
}

interface Blocked { userId: string; name: string; createdAt: number }

export function BlockedSheet({ onClose }: { onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const call = useStore((s) => s.call);
  const [list, setList] = useState<Blocked[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { call<{ blocks: Blocked[] }>("GET", "/blocks").then((r) => setList(r.blocks), (e) => setError(errText(e))); }, [call]);
  const unblock = async (id: string) => {
    try { const r = await call<{ blocks: Blocked[] }>("DELETE", `/blocks/${encodeURIComponent(id)}`); setList(r.blocks); useStore.getState().setBlocked(r.blocks.map((b) => b.userId)); }
    catch (e) { setError(errText(e)); }
  };
  return (
    <Sheet title={t("block.list")} onClose={onClose}>
      <Text style={{ color: c.text2, fontSize: 14, lineHeight: 20, marginBottom: 10 }}>{t("block.listHint")}</Text>
      {!list ? (error ? null : <Loading />) : list.length === 0 ? <Text style={{ color: c.text3 }}>{t("block.none")}</Text> : (
        <Card style={{ padding: 0 }}>
          {list.map((b) => <Row key={b.userId} icon="user" title={b.name || b.userId} right={<Button small variant="ghost" label={t("block.unblock")} onPress={() => void unblock(b.userId)} />} />)}
        </Card>
      )}
      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  );
}
