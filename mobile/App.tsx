import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { DarkTheme, DefaultTheme, NavigationContainer, createNavigationContainerRef } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo } from "react";
import { Alert, Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Icon } from "./src/components/Icon";
import { ErrorBoundary } from "./src/components/ErrorBoundary";
import { parseSignInLink } from "./src/lib/qrSignIn";
import { t, useT } from "./src/i18n";
import { ensurePermission, setBackgroundCheck } from "./src/notify";
import { needsPolling, registerPush, runIntent, unregisterPush } from "./src/notify/push";
import { ACTION, intentOf, parseCallUrl, pushData } from "./src/notify/pushRules";
import { useLive } from "./src/live";
import { liveActivities } from "./src/liveActivity";
import { parseStopUrl } from "../server/src/clientshared/taskactivity";
import { openRelay } from "./src/relay";
import { BotsScreen } from "./src/screens/Bots";
import { ChatScreen } from "./src/screens/Chat";
import { ComputerScreen } from "./src/screens/Computer";
import { DetailsScreen } from "./src/screens/Details";
import { SettingsScreen } from "./src/screens/Settings";
import { TasksScreen } from "./src/screens/Tasks";
import { InboxScreen, useInbox } from "./src/screens/Inbox";
import { ChantiersScreen } from "./src/screens/Chantiers";
import { DashboardScreen } from "./src/screens/Dashboard";
import { clearBotTheme, loadBotTheme } from "./src/theme/botTheme";
import type { RootStack } from "./src/screens/types";
import { ServerScreen, SignInScreen } from "./src/screens/Welcome";
import { usePrefs } from "./src/state/prefs";
import { useStore } from "./src/state/store";
import { useTheme } from "./src/theme";
import { endCall, startCall } from "./src/voice/call";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const Stack = createNativeStackNavigator<RootStack & { Server: undefined; SignIn: undefined }>();
const Tabs = createBottomTabNavigator();
const navRef = createNavigationContainerRef<RootStack>();
let initialUrlHandled = false;

function MainTabs() {
  const { c } = useTheme();
  const t = useT();
  const waiting = useStore((s) => Object.values(s.bots).reduce((n, b) => n + (b.unread > 0 || s.live[b.id]?.awaiting ? 1 : 0), 0));
  const openTasks = useStore((s) => s.tasks?.filter((x) => x.state === "needs_input").length ?? 0);
  const inbox = useInbox().items?.length ?? 0; // « À toi » (L139 on the phone)
  return (
    <Tabs.Navigator screenLayout={({ children, route }) => <ErrorBoundary area={route.name}>{children}</ErrorBoundary>} screenOptions={{ headerShown: false, tabBarActiveTintColor: c.text, tabBarInactiveTintColor: c.text3, tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border }, tabBarLabelStyle: { fontSize: 12, fontWeight: "600" } }}>
      <Tabs.Screen name="Bots" component={BotsScreen} options={{ title: t("tabs.bots"), tabBarIcon: ({ color }) => <Icon name="bots" color={color} />, tabBarBadge: waiting || undefined, tabBarBadgeStyle: { backgroundColor: c.brand } }} />
      <Tabs.Screen name="Inbox" component={InboxScreen} options={{ title: t("tabs.inbox"), tabBarIcon: ({ color }) => <Icon name="hand" color={color} />, tabBarBadge: inbox || undefined, tabBarBadgeStyle: { backgroundColor: c.warn } }} />
      <Tabs.Screen name="Tasks" component={TasksScreen} options={{ title: t("tabs.tasks"), tabBarIcon: ({ color }) => <Icon name="tasks" color={color} />, tabBarBadge: openTasks || undefined, tabBarBadgeStyle: { backgroundColor: c.warn } }} />
      <Tabs.Screen name="Settings" component={SettingsScreen} options={{ title: t("tabs.settings"), tabBarIcon: ({ color }) => <Icon name="settings" color={color} /> }} />
    </Tabs.Navigator>
  );
}

/** sklubot://relay (the web app's "Link this phone") opens the phone-control screen; sklubot://bot/<id> a chat. */
function handleUrl(url: string | null) {
  if (!url) return;
  const parsed = Linking.parse(url);
  if (parsed.scheme !== "sklubot") return;
  if (parsed.hostname === "relay") { openRelay(); return; }
  // Platform item 2: the web app's « Connecter mon téléphone » QR code — asks before signing in to that server.
  const qr = parseSignInLink(url);
  if (qr) { askQrSignIn(qr.server, qr.code); return; }
  // L177: « Stop » on the iPhone Live Activity — opens the chat and asks before stopping (never stops on the tap alone).
  const stop = parseStopUrl(url);
  if (stop) { askStop(stop.botId, stop.thread); return; }
  // A bot's incoming call answered (IncomingCall.kt full-screen notification): open its chat and start the call.
  const caller = parseCallUrl(url);
  if (caller) { answerCall(caller); return; }
  const id = parsed.hostname === "bot" ? parsed.path?.split("/")[0] : null;
  if (id && navRef.isReady() && useStore.getState().bots[id]) navRef.navigate("Chat", { botId: id });
}

function answerCall(botId: string) {
  if (!navRef.isReady() || !useStore.getState().bots[botId]) return;
  navRef.navigate("Chat", { botId });
  void startCall(botId).catch(() => undefined);
}

function askQrSignIn(server: string, code: string) {
  Alert.alert(t("qr.askTitle"), t("qr.askBody", { server }), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("qr.askYes"), onPress: () => void useStore.getState().qrSignIn(server, code).then((r) => { if (!r.ok) Alert.alert(t("qr.failed"), t(r.reason === "expired" ? "qr.expired" : "qr.unreachable")); }) },
  ]);
}

function askStop(botId: string, thread: number) {
  const bot = useStore.getState().bots[botId];
  if (!bot || !navRef.isReady()) return;
  navRef.navigate("Chat", { botId });
  Alert.alert(t("liveActivity.stopTitle", { name: bot.name }), t("liveActivity.stopBody"), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("liveActivity.stop"), style: "destructive", onPress: () => void useStore.getState().stop(botId, thread).catch(() => undefined) },
  ]);
}

/** L177: the iPhone Live Activities follow the bots' live state (src/liveActivity.ts; off unless built and enabled). */
function useLiveActivities(boot: string) {
  useEffect(() => {
    if (boot !== "ready") { void liveActivities.reset(); return; }
    const texts = { stop: t("liveActivity.stop"), running: t("liveActivity.running"), waiting: t("activity.waiting"), label: (k: string) => t(`activity.${k}` as Parameters<typeof t>[0]) };
    let alive = true;
    void liveActivities.connect(useStore.getState().call).then((on) => {
      if (!alive || !on) return;
      void liveActivities.sync(useStore.getState().bots, useStore.getState().live, texts);
    });
    const unsub = useStore.subscribe((s, prev) => { if (s.live !== prev.live || s.bots !== prev.bots) void liveActivities.sync(s.bots, s.live, texts); });
    return () => { alive = false; unsub(); };
  }, [boot]);
}

export default function App() {
  const { c, dark } = useTheme();
  const boot = useStore((s) => s.boot);
  const notify = usePrefs((p) => p.notify);
  const liveOn = useLive((l) => l.enabled);
  useLiveActivities(boot);

  useEffect(() => { void useStore.getState().init(); }, []);
  useEffect(() => { if (boot !== "loading") SplashScreen.hideAsync().catch(() => undefined); }, [boot]);
  // Signed out (or the session lost): a call in progress ends.
  useEffect(() => { if (boot !== "ready") endCall(); }, [boot]);
  // L184: the owner's applied bot theme (a theme belongs to an account: cleared when signed out).
  useEffect(() => { if (boot === "ready") void loadBotTheme(useStore.getState().call); else clearBotTheme(); }, [boot]);
  useEffect(() => { if (boot === "ready") void useStore.getState().loadBlocked(); else useStore.getState().setBlocked([]); }, [boot]); // « Bloquer »
  useEffect(() => {
    if (boot !== "ready") return;
    void (async () => {
      const s = useStore.getState();
      // Asked once, after sign-in, while notifications are on (Android 13+ POST_NOTIFICATIONS / iOS show the system prompt).
      if (notify) await ensurePermission(true);
      // Real push first (src/notify/push.ts); turned off in the app, the server forgets this phone.
      if (!notify) await unregisterPush((m, p, b) => s.call(m as "POST", p, b));
      const pushed = notify && s.origin ? await registerPush((m, p, b) => s.call(m as "POST", p, b), s.origin) : false;
      // Fallback only: the ~15 min check when push is not registered; with the background connection on (complet
      // build) the service notifies at once, so no periodic check on top either.
      await setBackgroundCheck(notify && !liveOn && !pushed && (await needsPolling(s.origin)));
    })();
  }, [boot, notify, liveOn]);

  // A tap on a notification opens that bot's chat; its buttons approve, deny, reply or answer a call (src/notify/push.ts).
  useEffect(() => {
    const handle = (r: Notifications.NotificationResponse) => {
      const d = pushData(r.notification.request.content.data);
      const intent = intentOf(r.actionIdentifier, d, r.userText);
      // On Android the buttons that do not open the app run in the background notification task; running them here too
      // would send a reply twice.
      const background = Platform.OS === "android" && ([ACTION.allow, ACTION.deny, ACTION.reply, ACTION.decline] as string[]).includes(r.actionIdentifier);
      if (!background) void runIntent(intent, d, r.notification.request.identifier);
      if (intent.type === "answer") answerCall(intent.botId);
      else if ((intent.type === "open" || (Platform.OS === "ios" && intent.type !== "none" && intent.type !== "decline")) && "botId" in intent && intent.botId && navRef.isReady() && useStore.getState().bots[intent.botId]) navRef.navigate("Chat", { botId: intent.botId });
    };
    const last = Notifications.getLastNotificationResponse();
    if (last && boot === "ready") setTimeout(() => handle(last), 300);
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
  }, [boot]);

  useEffect(() => {
    if (boot !== "ready") return;
    // The link that launched the app is handled once, not again after a later sign-in.
    if (!initialUrlHandled) { initialUrlHandled = true; void Linking.getInitialURL().then(handleUrl); }
    const sub = Linking.addEventListener("url", (e) => handleUrl(e.url));
    return () => sub.remove();
  }, [boot]);

  const navTheme = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: c.bg, card: c.surface, text: c.text, border: c.border, primary: c.brand } };
  }, [dark, c]);

  if (boot === "loading") return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
    <SafeAreaProvider><ErrorBoundary area="app">
      <StatusBar style={dark ? "light" : "dark"} />
      <NavigationContainer ref={navRef} theme={navTheme}>
        <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: "slide_from_right" }} screenLayout={({ children, route }) => <ErrorBoundary area={route.name}>{children}</ErrorBoundary>}>
          {boot === "server" ? <Stack.Screen name="Server" component={ServerScreen} /> :
            boot === "signedOut" ? <Stack.Screen name="SignIn" component={SignInScreen} /> : (
              <>
                <Stack.Screen name="Main" component={MainTabs} />
                <Stack.Screen name="Chat" component={ChatScreen} />
                <Stack.Screen name="Details" component={DetailsScreen} />
                <Stack.Screen name="Computer" component={ComputerScreen} />
                <Stack.Screen name="Chantiers" component={ChantiersScreen} />
                <Stack.Screen name="Dashboard" component={DashboardScreen} />
              </>
            )}
        </Stack.Navigator>
      </NavigationContainer>
    </ErrorBoundary></SafeAreaProvider>
  );
}
