import * as Application from "expo-application";
import * as WebBrowser from "expo-web-browser";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Linking, Modal, ScrollView, Switch, Text, View } from "react-native";
import { useWindowDimensions } from "react-native";
import { readingInsets } from "../readingInsets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { checkHealth, serverBuildLabel } from "../api/client";
import { Logo } from "../components/Character";
import { LanguageChoice } from "../components/LanguageChoice";
import { Icon } from "../components/Icon";
import { Button, Card, ErrorNote, Field, Row, Segmented, SectionTitle, tap, text } from "../components/ui";
import { errText, useT } from "../i18n";
import { ensurePermission, setBackgroundCheck } from "../notify";
import { NativePushSettings } from "../notify/NativePushSettings";
import { PushPreferences } from "../notify/PushPreferences";
import { announcementsAvailable } from "../notify/voiceAnnouncements";
import { setNativePushEnabled } from "../notify/nativePush";
import { liveAvailable, liveDisable, liveEnable, liveSetOnBoot, useLive } from "../live";
import { openRelay, relayAvailable } from "../relay";
import { loadToken } from "../state/session";
import { usePrefs, type ThemePref } from "../state/prefs";
import { useStore } from "../state/store";
import { useTheme } from "../theme";
import { loadBotTheme, useBotTheme } from "../theme/botTheme";
import type { RootStack } from "./types";

function DeleteAccount({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try { await useStore.getState().deleteAccount(password); onClose(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.scrim, justifyContent: "center", padding: 20 }}>
        <View style={{ backgroundColor: c.surface, borderRadius: 20, padding: 18, gap: 14 }}>
          <Text accessibilityRole="header" style={{ color: c.text, fontSize: 19, fontWeight: "700" }}>{t("account.delete")}</Text>
          <Text style={{ color: c.text2, fontSize: 15, lineHeight: 21 }}>{t("account.deleteHint")}</Text>
          <Field label={t("account.deletePassword")} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
          <ErrorNote>{error}</ErrorNote>
          <View style={{ flexDirection: "row", gap: 10, justifyContent: "flex-end" }}>
            <Button variant="ghost" label={t("common.cancel")} onPress={onClose} disabled={busy} />
            <Button variant="danger" label={t("account.deleteConfirm")} busy={busy} disabled={!password} onPress={go} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SettingsScreen() {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const layout = readingInsets(useWindowDimensions().width, insets, 760);
  const user = useStore((s) => s.user);
  const origin = useStore((s) => s.origin);
  const prefs = usePrefs();
  const [denied, setDenied] = useState(false);
  const [notifyError, setNotifyError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const nav = useNavigation<NativeStackNavigationProp<RootStack>>();
  const botTheme = useBotTheme((s) => s.applied);
  useFocusEffect(useCallback(() => { void loadBotTheme(useStore.getState().call); }, [])); // L184: a theme applied on the web shows here
  useEffect(() => { if (prefs.notify) void ensurePermission(false).then((s) => setDenied(s === "blocked")); }, [prefs.notify]);
  const toggleNotify = async (on: boolean) => {
    tap();
    if (on) {
      const s = await ensurePermission(true);
      setDenied(s === "blocked");
      if (s !== "granted") return;
    }
    if (!on && prefs.nativeNotify) {
      const client = useStore.getState().client;
      if (!client) return;
      try { await setNativePushEnabled(client, false); } catch (e) { setNotifyError(errText(e)); return; }
      if (useStore.getState().client !== client || useStore.getState().boot !== "ready") return;
    }
    setNotifyError(null);
    prefs.set({ notify: on, ...(!on ? { nativeNotify: false } : {}) });
    if (!on) liveDisable();
    await setBackgroundCheck(on && !usePrefs.getState().nativeNotify && !useLive.getState().enabled);
  };
  const live = useLive();
  const toggleLive = async (on: boolean) => {
    tap();
    if (!on) { liveDisable(); await setBackgroundCheck(prefs.notify && !prefs.nativeNotify); return; }
    if (prefs.nativeNotify) return;
    const s = await ensurePermission(true);
    setDenied(s === "blocked");
    if (s !== "granted" || !origin) return;
    const token = await loadToken(origin);
    if (!token) return;
    if (!prefs.notify) prefs.set({ notify: true });
    liveEnable(origin, token, live.onBoot);
    // The service notifies at once: the ~15 min check would only repeat it.
    await setBackgroundCheck(false);
  };
  const version = `${Application.nativeApplicationVersion ?? "1.0.0"} (${Application.nativeBuildVersion ?? "1"})`;
  // The server's own version and commit next to the app's (GET /api/health, server/src/buildinfo.ts; docs/RECETTE.md).
  const [serverBuild, setServerBuild] = useState<string | null>(null);
  useEffect(() => { if (origin) void checkHealth(origin).then((r) => setServerBuild(r.ok && r.build ? serverBuildLabel(r.build) : null)); }, [origin]);
  return (
    <View style={{ ...layout, flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 10, paddingHorizontal: 16, paddingBottom: 32 }}>
      <Text accessibilityRole="header" style={[text.h1, { color: c.text, marginBottom: 4 }]}>{t("settings.title")}</Text>

      <SectionTitle>{t("settings.account")}</SectionTitle>
      <Card style={{ padding: 0 }}>
        <Row icon="user" title={user?.name || user?.email || ""} subtitle={user?.name ? user.email : undefined} />
        <Row icon="globe" title={t("settings.server")} subtitle={origin ?? ""} onPress={() => Alert.alert(t("server.change"), t("settings.changeServerConfirm"), [
          { text: t("common.cancel"), style: "cancel" },
          { text: t("common.continue"), onPress: async () => { await useStore.getState().signOut(); await useStore.getState().forgetServer(); } },
        ])} />
      </Card>

      <SectionTitle>{t("settings.language")}</SectionTitle>
      <LanguageChoice label={t("settings.language")} value={t.locale} onChange={(l) => prefs.set({ locale: l })} />

      <SectionTitle>{t("settings.theme")}</SectionTitle>
      <Segmented<ThemePref> label={t("settings.theme")} value={prefs.theme} onChange={(v) => prefs.set({ theme: v })} options={[{ id: "system", label: t("settings.theme.system") }, { id: "light", label: t("settings.theme.light") }, { id: "dark", label: t("settings.theme.dark") }]} />
      {botTheme ? (
        <Card style={{ padding: 0, marginTop: 10 }}>
          <Row title={t("settings.botTheme")} subtitle={t("settings.botThemeHint")} right={<Switch value={prefs.botTheme} onValueChange={(v) => { tap(); prefs.set({ botTheme: v }); }} accessibilityLabel={t("settings.botTheme")} />} />
        </Card>
      ) : null}

      <SectionTitle>{t("dash.title")}</SectionTitle>
      <Card style={{ padding: 0 }}>
        <Row icon="chart" title={t("dash.open")} subtitle={t("dash.openHint")} onPress={() => { tap(); nav.navigate("Dashboard"); }} right={<Icon name="chevron" size={18} color={c.text3} />} />
      </Card>

      <SectionTitle>{t("settings.notifications")}</SectionTitle>
      <Card style={{ padding: 0 }}>
        <Row icon="bell" title={t("notify.history.title")} subtitle={t("notify.history.hint")} onPress={() => nav.navigate("Notifications")} />
        <Row title={t("settings.notifyOn")} subtitle={t("settings.notifyHint")} right={<Switch value={prefs.notify && !denied} onValueChange={(v) => void toggleNotify(v)} accessibilityLabel={t("settings.notifyOn")} />} />
        {denied && prefs.notify ? <Row icon="alert" title={t("settings.notifyDenied")} subtitle={t("settings.openSystem")} onPress={() => void Linking.openSettings()} /> : null}
        {liveAvailable && !prefs.nativeNotify ? <Row title={t("settings.bgLive")} subtitle={t("settings.bgLiveHint")} right={<Switch value={live.enabled} onValueChange={(v) => void toggleLive(v)} accessibilityLabel={t("settings.bgLive")} />} /> : null}
        {liveAvailable && live.enabled && !prefs.nativeNotify ? <Row title={t("settings.bgLiveBoot")} subtitle={t("settings.bgLiveBootHint")} right={<Switch value={live.onBoot} onValueChange={(v) => { tap(); liveSetOnBoot(v); }} accessibilityLabel={t("settings.bgLiveBoot")} />} /> : null}
      </Card>

      <ErrorNote>{notifyError}</ErrorNote>
      <NativePushSettings />
      {announcementsAvailable && <Card style={{ padding: 0, marginTop: 10 }}>
        <Row title={t("notify.voice.title")} subtitle={t("notify.voice.hint")} right={<Switch value={prefs.voiceAnnouncements} disabled={!prefs.nativeNotify || !prefs.notify} accessibilityLabel={t("notify.voice.title")} onValueChange={on=>prefs.set({voiceAnnouncements:on})} />} />
      </Card>}
      <PushPreferences />

      {relayAvailable ? (
        <>
          <SectionTitle>{t("settings.phone")}</SectionTitle>
          <Card style={{ padding: 0 }}>
            <Row icon="phone" title={t("settings.phoneOpen")} subtitle={t("settings.phoneHint")} onPress={() => openRelay()} />
          </Card>
        </>
      ) : null}

      <SectionTitle>{t("settings.web")}</SectionTitle>
      <Card style={{ padding: 0 }}>
        <Row icon="external" title={t("settings.openWeb")} subtitle={t("settings.webHint")} onPress={() => origin && void WebBrowser.openBrowserAsync(origin)} />
      </Card>

      <SectionTitle>{t("settings.about")}</SectionTitle>
      <Card style={{ padding: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}>
          <Logo size={40} />
          <View>
            <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>Sklubot</Text>
            <Text style={{ color: c.text3, fontSize: 13 }}>{t("settings.version", { v: version })}</Text>
            {serverBuild && <Text style={{ color: c.text3, fontSize: 13 }}>{t("settings.serverVersion", { v: serverBuild })}</Text>}
          </View>
        </View>
        <Row icon="info" title={t("settings.privacy")} onPress={() => origin && void WebBrowser.openBrowserAsync(`${origin}/confidentialite`)} />
      </Card>

      <View style={{ height: 18 }} />
      <Card style={{ padding: 0 }}>
        <Row icon="logout" danger title={t("settings.signOut")} right={<Icon name="chevron" size={18} color={c.text3} />} onPress={() => Alert.alert(t("settings.signOut"), t("settings.signOutConfirm"), [
          { text: t("common.cancel"), style: "cancel" },
          { text: t("settings.signOut"), style: "destructive", onPress: () => void useStore.getState().signOut() },
        ])} />
        <Row icon="close" danger title={t("account.delete")} subtitle={t("account.deleteHint")} onPress={() => setDeleting(true)} />
      </Card>
      <DeleteAccount open={deleting} onClose={() => setDeleting(false)} />
    </ScrollView>
    </View>
  );
}
