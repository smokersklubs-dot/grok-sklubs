/** Render the native sheet with a controlled account and browser. Keep native controls as host elements. */
import { act, createElement } from "react";
import { Alert } from "react-native";
import { createRoot } from "test-renderer";
import { openBrowserAsync } from "expo-web-browser";
import { ArtifactLauncher } from "../src/components/ArtifactSheet";
import { t } from "../src/i18n";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("../src/components/ui", () => ({
  Button: "Button", Card: "Card", Empty: "Empty", ErrorNote: "ErrorNote", Field: "Field", Loading: "Loading", Row: "Row", text: {},
}));
jest.mock("../src/theme", () => ({ useTheme: () => ({ c: {} }), radius: {} }));
jest.mock("../src/state/store", () => ({
  useStore: Object.assign((select: (s: unknown) => unknown) => select(mockAccount), { getState: () => mockAccount }),
}));

const mockAccount = { user: { id: "owner" }, client: { origin: "https://app.example", get: jest.fn(), post: jest.fn(), put: jest.fn() }, send: jest.fn() };
const token = "current_1234567890";
const item = { token: "original_1234567890", title: "Budget" };
const version = (id: number) => ({
  id, n: id, current: id === 2, createdAt: 123000, preview: `/p/${token}/v/${id}/1800000000.${"x".repeat(32)}/`,
});
const history = { token, title: item.title, botId: "a", artifact: true, files: ["artifact-project.json"], versions: [version(2), version(1)] };

async function openSheet() {
  const root = createRoot();
  mockAccount.client.get.mockResolvedValue(history);
  await act(async () => { root.render(createElement(ArtifactLauncher, { item, botId: "a", thread: 5 })); });
  await act(async () => { root.container.queryAll(n => n.type === "Row")[0].props.onPress(); });
  const control = (label: string, type: string) => root.container.queryAll(n => n.type === type && n.props.label === label)[0].props;
  return {
    press: async (label: string) => { await act(async () => { control(label, "Button").onPress(); }); },
    type: async (label: string, value: string) => { await act(async () => { control(label, "Field").onChangeText(value); }); },
    close: async () => { await act(async () => { root.unmount(); }); },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
});
afterEach(() => { jest.restoreAllMocks(); });

test("preview and confirmed restore are tied to the selected snapshot, with a stale-write guard", async () => {
  const sheet = await openSheet();
  await sheet.press(t("settings.version", { v: 1 }));
  await sheet.press(t("artifact.preview"));
  expect(openBrowserAsync).toHaveBeenCalledWith(mockAccount.client.origin + version(1).preview);
  await sheet.press(t("artifact.restore"));
  expect(mockAccount.client.post).not.toHaveBeenCalled();
  await act(async () => { jest.mocked(Alert.alert).mock.calls[0][2]?.[1].onPress?.(); });
  expect(mockAccount.client.post).toHaveBeenCalledWith(`/pages/${token}/versions/1/restore`, { expectedVersionId: 2 });
  await sheet.close();
});

test("revision uses the rotated token, selected bot, thread, version and one retry key", async () => {
  const sheet = await openSheet();
  mockAccount.send.mockRejectedValueOnce({ status: 0 }).mockResolvedValueOnce(undefined);
  await sheet.type(t("artifact.request"), " Add tax ");
  await sheet.press(t("composer.send"));
  await sheet.press(t("composer.send"));
  expect(mockAccount.send).toHaveBeenCalledWith("a", "Add tax", [], expect.any(String), { artifact: token, artifactVersion: 2, thread: 5 });
  expect(mockAccount.send.mock.calls[0][3]).toBe(mockAccount.send.mock.calls[1][3]);
  await sheet.close();
});

test("checking React source is read-only and publishing requires confirmation", async () => {
  const sheet = await openSheet();
  const project = { format: "sklubot-react-project", version: 1, entry: "App.jsx", files: [{ path: "App.jsx", content: "old" }] };
  mockAccount.client.get.mockResolvedValueOnce({ versionId: 2, project });
  mockAccount.client.post.mockResolvedValueOnce({ versionId: 2, compiled: true, saved: false });
  await sheet.press(t("artifact.code"));
  await sheet.type("App.jsx", "new");
  await sheet.press(t("artifact.check"));
  const body = { expectedVersionId: 2, project: { ...project, files: [{ path: "App.jsx", content: "new" }] } };
  expect(mockAccount.client.post).toHaveBeenCalledWith(`/pages/${token}/react-project/check`, body);
  await sheet.press(t("artifact.save"));
  expect(mockAccount.client.put).not.toHaveBeenCalled();
  await act(async () => { jest.mocked(Alert.alert).mock.calls[0][2]?.[1].onPress?.(); });
  expect(mockAccount.client.put).toHaveBeenCalledWith(`/pages/${token}/react-project`, body);
  await sheet.close();
});

test.each(["personal", "shared"] as const)("load %s data only on demand and confirm replacement at its own revision", async scope => {
  const sheet = await openSheet();
  const path = `/pages/${token}/data/${scope}?version=2`;
  expect(mockAccount.client.get).not.toHaveBeenCalledWith(path);
  mockAccount.client.get.mockResolvedValueOnce({ revision: 6, value: { total: 1 } });
  await sheet.press(t(scope === "personal" ? "artifact.personal" : "artifact.shared"));
  expect(mockAccount.client.get).toHaveBeenCalledWith(path);
  await sheet.type(t("artifact.json"), '{"total":2}');
  await sheet.press(t("artifact.replace"));
  expect(mockAccount.client.put).not.toHaveBeenCalled();
  mockAccount.client.put.mockResolvedValueOnce({ revision: 7, value: { total: 2 } });
  await act(async () => { jest.mocked(Alert.alert).mock.calls[0][2]?.[1].onPress?.(); });
  expect(mockAccount.client.put).toHaveBeenCalledWith(path, { revision: 6, value: { total: 2 } });
  await sheet.press(t("common.back"));
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  await sheet.close();
});

test("a data conflict keeps the draft until the owner explicitly discards it", async () => {
  const sheet = await openSheet();
  mockAccount.client.get.mockResolvedValueOnce({ revision: 3, value: 1 });
  await sheet.press(t("artifact.personal"));
  await sheet.type(t("artifact.json"), "2");
  await sheet.press(t("artifact.replace"));
  mockAccount.client.put.mockRejectedValueOnce({ status: 409 });
  await act(async () => { jest.mocked(Alert.alert).mock.calls[0][2]?.[1].onPress?.(); });
  await sheet.press(t("common.back"));
  expect(jest.mocked(Alert.alert).mock.calls[1][1]).toBe(t("artifact.discard"));
  await sheet.close();
});
