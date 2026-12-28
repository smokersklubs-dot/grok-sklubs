import { act, createElement } from "react";
import { createRoot } from "test-renderer";
import { openBrowserAsync } from "expo-web-browser";
import { BotsScreen } from "../src/screens/Bots";
import { DetailsScreen } from "../src/screens/Details";
import { useStore } from "../src/state/store";
import { t } from "../src/i18n";
import type { Bot } from "../src/api/types";

const mockNavigate = jest.fn();
const mockRoute = { params: { botId: "chosen_2" } };
jest.mock("react-native", () => Object.create(jest.requireActual("react-native"), { Pressable: { value: "Pressable" } }));
jest.mock("../src/components/ui", () => ({ ...jest.requireActual("../src/components/ui"), Row: "Row", tap: jest.fn() }));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }), useRoute: () => mockRoute,
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ left: 0, right: 0, top: 0, bottom: 0 }) }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("expo-constants", () => ({ expoConfig: { extra: { variant: "store" } } }));
jest.mock("../src/live", () => ({ liveInFront: jest.fn(), liveDisable: jest.fn() }));
jest.mock("../src/notify", () => ({ clearNativeAlerts: jest.fn() }));
jest.mock("../src/relay", () => ({}));
jest.mock("../src/state/prefs", () => ({ usePrefs: { getState: () => ({ set: jest.fn() }) } }));
jest.mock("../src/state/session", () => ({ saveOrigin: jest.fn() }));
jest.mock("../src/lib/phoneRequests", () => ({}));
jest.mock("../src/lib/files", () => ({}));
jest.mock("../src/components/PhoneRequestCard", () => ({ PhoneRequestCard: () => null }));
jest.mock("../src/components/RelayOffBanner", () => ({ RelayOffBanner: () => null }));
jest.mock("../src/components/ArtifactSheet", () => ({}));
jest.mock("../src/components/CompanionEvolution", () => ({ CompanionEvolution: () => null }));
jest.mock("../src/components/Character", () => ({ Character: "Character", useCharacterState: () => "idle" }));
jest.mock("../src/components/Icon", () => ({ Icon: "Icon" }));
jest.mock("../src/theme", () => ({ useTheme: () => ({ c: {} }), radius: {} }));

const origin = "https://bots.example.test";
const client = { get: jest.fn(), setToken: jest.fn() };
const bot = (id: string, extra: Partial<Bot> = {}) => ({ id, kind: "agent", name: id, lastActivityAt: 1, ...extra }) as Bot;
const load = async (bots: Bot[]) => {
  client.get.mockResolvedValueOnce({ bots, live: {} });
  await act(async () => { await useStore.getState().loadBots(); });
};
let root: ReturnType<typeof createRoot>;
const render = (screen: typeof BotsScreen | typeof DetailsScreen) => act(async () => { root.render(createElement(screen)); });
const control = (label: string) => root.container.queryAll(n => n.props.title === label || String(n.props.accessibilityLabel ?? "").startsWith(label))[0]?.props;
async function press(label: string) {
  const button = control(label);
  if (!button || typeof button.onPress !== "function") throw new Error("Missing control " + label);
  await act(async () => { button.onPress(); });
}
beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ ...useStore.getInitialState(), client: client as never, origin, boot: "ready", loadBundle: jest.fn() });
  root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

it("distinguishes a pending roster, a failed read and an empty response, including a retry", async () => {
  await render(BotsScreen);
  expect(root.container.queryAll(n => n.props.accessibilityRole === "progressbar")).toHaveLength(1);
  expect(control(t("settings.openWeb"))).toBeUndefined();
  client.get.mockRejectedValueOnce(new Error("network"));
  await act(async () => { await useStore.getState().loadBots(); });
  expect(control(t("settings.openWeb"))).toBeUndefined();
  client.get.mockResolvedValueOnce({ bots: [], live: {} });
  await press(t("common.tryAgain"));
  expect(control(t("common.tryAgain"))).toBeUndefined();
  await press(t("settings.openWeb"));
  expect(openBrowserAsync).toHaveBeenCalledWith(origin + "/?view=agents&auth=login&app=store");
  await act(async () => { await useStore.getState().forgetServer(); });
  expect(useStore.getState()).toMatchObject({ botsLoaded: false, botsError: null, openBotId: null });
});

it("does not accept an old account's roster or leak its selected bot after leaving the server", async () => {
  useStore.setState({ openBotId: "old", botsError: "offline", botsLoaded: true });
  let reply!: (r: { bots: Bot[] }) => void;
  client.get.mockReturnValueOnce(new Promise(resolve => { reply = resolve; }));
  const pending = useStore.getState().loadBots();
  await useStore.getState().forgetServer();
  reply({ bots: [bot("old")] });
  await pending;
  expect(useStore.getState()).toMatchObject({ botsLoaded: false, botsError: null, openBotId: null });
  expect(Object.keys(useStore.getState().bots)).toHaveLength(0);
});

it("opens the selected chat and its own appearance profile, never a hidden or shared bot's settings", async () => {
  const target = bot(mockRoute.params.botId);
  await load([bot("main", { primary: true }), target, bot("hidden", { listHidden: true })]);
  await render(BotsScreen);
  expect(control("hidden")).toBeUndefined();
  await press(target.name);
  expect(mockNavigate).toHaveBeenCalledWith("Chat", { botId: target.id });
  await render(DetailsScreen);
  await press(t("details.settingsWeb"));
  expect(openBrowserAsync).toHaveBeenCalledWith(origin + "/?view=agents&agent=chosen_2&auth=login&app=store");
  await load([{ ...target, access: {} as Bot["access"] }]);
  expect(control(t("details.settingsWeb"))).toBeUndefined();
  await load([]);
  expect(control(t("common.back"))).toBeDefined();
});
