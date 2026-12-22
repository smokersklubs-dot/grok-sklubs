/**
 * The links that open the app (App.tsx), with the real app shell and store; the navigation, the screens and the network
 * are replaced. The web app's « Connecter mon téléphone » QR code is for a phone that is NOT signed in yet: it must work
 * on the address screen of a fresh install and on the sign-in screen, whether it starts the app or finds it open.
 */
import { act, createElement } from "react";
import { Alert } from "react-native";
import { createRoot } from "test-renderer";
import App from "../App";
import { setLocale, t } from "../src/i18n";
import { useStore } from "../src/state/store";

const mockLinks = { initial: null as string | null, open: new Set<(e: { url: string }) => void>() };
const mockNavigate = jest.fn();
jest.mock("expo-linking", () => ({
  getInitialURL: async () => mockLinks.initial,
  addEventListener: (_: string, cb: (e: { url: string }) => void) => { mockLinks.open.add(cb); return { remove: () => { mockLinks.open.delete(cb); } }; },
  parse: (url: string) => { const m = /^([a-z]+):\/\/([^/?]*)\/?([^?]*)/.exec(url); return { scheme: m?.[1] ?? null, hostname: m?.[2] ?? null, path: m?.[3] || null }; },
}));
jest.mock("@react-navigation/native", () => ({ NavigationContainer: ({ children }: { children: unknown }) => children, DarkTheme: { colors: {} }, DefaultTheme: { colors: {} }, createNavigationContainerRef: () => ({ isReady: () => true, navigate: mockNavigate, getRootState: () => ({ routeNames: ["Main"] }) }) }));
jest.mock("@react-navigation/bottom-tabs", () => ({ createBottomTabNavigator: () => ({ Navigator: "TabsNavigator", Screen: "TabsScreen" }) }));
jest.mock("@react-navigation/native-stack", () => ({ createNativeStackNavigator: () => ({ Navigator: "StackNavigator", Screen: "StackScreen" }) }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaProvider: "SafeAreaProvider", useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: async () => true, hideAsync: async () => true }));
jest.mock("expo-status-bar", () => ({ StatusBar: "StatusBar" }));
jest.mock("expo-notifications", () => ({ getLastNotificationResponse: () => null, clearLastNotificationResponseAsync: async () => undefined, addNotificationResponseReceivedListener: () => ({ remove() {} }) }));
jest.mock("../src/screens/Bots", () => ({ BotsScreen: "Bots" }));
jest.mock("../src/screens/Chat", () => ({ ChatScreen: "Chat" }));
jest.mock("../src/screens/Computer", () => ({ ComputerScreen: "Computer" }));
jest.mock("../src/screens/Details", () => ({ DetailsScreen: "Details" }));
jest.mock("../src/screens/Settings", () => ({ SettingsScreen: "Settings" }));
jest.mock("../src/screens/Tasks", () => ({ TasksScreen: "Tasks" }));
jest.mock("../src/screens/Inbox", () => ({ InboxScreen: "Inbox", useInbox: () => ({ items: [] }) }));
jest.mock("../src/screens/Chantiers", () => ({ ChantiersScreen: "Chantiers" }));
jest.mock("../src/screens/Dashboard", () => ({ DashboardScreen: "Dashboard" }));
jest.mock("../src/screens/NotificationCenter", () => ({ NotificationCenterScreen: "Notifications" }));
jest.mock("../src/screens/Welcome", () => ({ ServerScreen: "Server", SignInScreen: "SignIn" }));
jest.mock("../src/notify", () => ({ clearBot: jest.fn(async () => undefined), clearNativeAlerts: jest.fn(async () => undefined), ensurePermission: jest.fn(async () => false), notifyBot: jest.fn(), rememberSeen: jest.fn(), setBackgroundCheck: jest.fn(async () => undefined) }));
jest.mock("../src/notify/useNativePush", () => ({ useNativePushRefresh: () => undefined }));
jest.mock("../src/notify/voiceAnnouncements", () => ({ useVoiceAnnouncements: () => undefined }));
jest.mock("../src/useWidgetSummary", () => ({ useWidgetSummary: () => undefined }));
jest.mock("../src/voice/call", () => ({ endCall: () => undefined }));
jest.mock("../src/api/sse", () => ({ EventStream: class { start() {} stop() {} resetBackoff() {} } }));

const SERVER = "https://bots.example.test";
const CODE = "a".repeat(32);
const QR = `sklubot://sign-in?server=${encodeURIComponent(SERVER)}&code=${CODE}`;
const BOT = { id: "b1", name: "Nova", unread: 0, generation: 0 };
const USER = { id: "u1", email: "a@example.test", name: "A", locale: "fr" };
const answer = (status: number, body: unknown) => ({ ok: status < 300, status, headers: { get: () => null }, text: async () => JSON.stringify(body) });
let codes: string[] = [];
let close: () => Promise<void> = async () => undefined;
const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });

/** The pretend server (put back at each start: loading the app module installs its own fetch). */
function serve() {
  globalThis.fetch = (async (url: string, init: { body?: string }) => {
    const path = new URL(url).pathname;
    if (path === "/api/health") return answer(200, { ok: true });
    if (path === "/api/me") return answer(200, { user: null, signupOpen: true, setupCodeRequired: false, firstBot: { name: "Nova", label: "" } });
    if (path === "/api/auth/qr-sign-in") { codes.push(JSON.parse(init.body ?? "{}").code); return answer(200, { user: USER }); }
    if (path === "/api/bots") return answer(200, { bots: [BOT], live: {} });
    return answer(200, {});
  }) as never;
}

/** The app started on `boot` (what init() decides from the saved address and session), from `initial`. */
async function start(boot: "server" | "signedOut", initial: string | null) {
  mockLinks.initial = initial;
  const root = createRoot();
  close = () => act(async () => { root.unmount(); });
  useStore.setState({ boot: "loading", init: async () => { useStore.setState({ boot, origin: null, client: null }); } });
  const Fresh = freshApp();
  serve();
  await act(async () => { root.render(createElement(Fresh)); });
  await settle();
}
/** App.tsx reads the link that launched it once: a new App module per start, on the same React, store and texts. */
function freshApp(): typeof App {
  let fresh = App;
  const keep = ["react", "react-native", "../src/i18n", "../src/state/store", "../src/state/prefs", "../src/theme", "zustand"].map((m) => [m, jest.requireActual(m)] as const);
  jest.isolateModules(() => {
    for (const [m, real] of keep) jest.doMock(m, () => real);
    fresh = (require("../App") as { default: typeof App }).default;
  });
  return fresh;
}
const receive = (url: string) => act(async () => { for (const cb of [...mockLinks.open]) cb({ url }); });
const accept = async () => { await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); }); await settle(); };

beforeEach(() => {
  setLocale("fr");
  codes = [];
  alert.mockClear();
  mockNavigate.mockClear();
  mockLinks.open.clear();
});

const realFetch = globalThis.fetch;
afterEach(() => close());
afterAll(() => { globalThis.fetch = realFetch; });

for (const boot of ["server", "signedOut"] as const) {
  test(`the QR code starts the app on the « ${boot} » screen: it asks, then signs in, and never asks again`, async () => {
    await start(boot, QR);
    expect(alert).toHaveBeenCalledTimes(1);
    // The question that names the server stays: nothing is sent before the answer.
    expect(alert.mock.calls[0].slice(0, 2)).toEqual([t("qr.askTitle"), t("qr.askBody", { server: SERVER })]);
    expect(codes).toEqual([]);
    await accept();
    expect(codes).toEqual([CODE]);
    expect(useStore.getState().boot).toBe("ready");
    expect(alert).toHaveBeenCalledTimes(1);
  });

  test(`the QR code scanned while the app is open on the « ${boot} » screen: same question, same result`, async () => {
    await start(boot, null);
    expect(alert).not.toHaveBeenCalled();
    await receive(QR);
    expect(alert).toHaveBeenCalledTimes(1);
    await accept();
    expect(codes).toEqual([CODE]);
    expect(useStore.getState().boot).toBe("ready");
  });
}

test("refused at launch, then signed in with a password: the old code is not offered again", async () => {
  await start("signedOut", QR);
  expect(alert).toHaveBeenCalledTimes(1);
  await act(async () => { useStore.setState({ boot: "ready", user: USER as never }); });
  await settle();
  expect(alert).toHaveBeenCalledTimes(1);
  expect(codes).toEqual([]);
});

test("the other links wait for the session, then open once", async () => {
  await start("signedOut", "sklubot://bot/b1");
  await receive("sklubot://bot/b1");
  expect(mockNavigate).not.toHaveBeenCalled();
  await act(async () => { useStore.setState({ boot: "ready", user: USER as never, bots: { b1: BOT as never } }); });
  await settle();
  expect(mockNavigate.mock.calls).toEqual([["Chat", { botId: "b1" }]]);
  expect(alert).not.toHaveBeenCalled();
});
