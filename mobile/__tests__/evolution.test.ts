import { act, createElement } from "react";
import { createRoot } from "test-renderer";
import { DIMENSIONS } from "../../server/src/clientshared/evolution";
import { CompanionEvolution } from "../src/components/CompanionEvolution";
import { t } from "../src/i18n";

jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "fr-FR" }] }));
jest.mock("react-native", () => ({ Text: "Text", View: "View", Pressable: "Pressable", I18nManager: {} }));
jest.mock("../src/components/ui", () => ({
  Button: "Button", Card: "Card", ErrorNote: "ErrorNote", Loading: "Loading", Row: "Row", SectionTitle: "SectionTitle", tap: jest.fn(),
}));
jest.mock("../src/components/Icon", () => ({ Icon: "Icon" }));
jest.mock("../src/theme", () => ({ useTheme: () => ({ c: {} }) }));
jest.mock("../src/state/store", () => ({ useStore: (select: (s: unknown) => unknown) => select(mockAccount) }));

const client = { origin: "https://app.example", get: jest.fn(), patch: jest.fn() };
const mockAccount = { user: { id: "owner" }, client };
const bot = { id: "a/1", kind: "agent" as const, name: "Camille" };
const path = "/bots/a%2F1/evolution";
const data = {
  profile: { version: 2, focus: null, revision: 3 },
  current: { total: 3, completed: 2, reviewed: 1, averageSeconds: 42 },
  previous: { total: 0, averageSeconds: null },
  counts: Object.fromEntries(DIMENSIONS.map((d, i) => [d, i + 1])),
  learned: ["Excel"], shared: [], habits: [], approvals: [], confirmed: 1, milestones: [{ at: 1, kind: "review" }],
};
beforeEach(() => {
  jest.resetAllMocks();
  client.get.mockResolvedValue(data);
});

function profile() {
  const root = createRoot();
  const render = async (target: Parameters<typeof CompanionEvolution>[0]["bot"]) => {
    await act(async () => { root.render(createElement(CompanionEvolution, { bot: target })); });
  };
  const rows = () => root.container.queryAll(n => n.type === "Row");
  const radio = (label: string) => root.container.queryAll(n => n.type === "Pressable" && n.props.accessibilityLabel === label)[0]?.props;
  const button = (label: string) => root.container.queryAll(n => n.type === "Button" && n.props.label === label)[0]?.props;
  const error = () => root.container.queryAll(n => n.type === "ErrorNote")[0].props.children;
  const press = async (control: Record<string, unknown>) => {
    const { onPress } = control;
    if (typeof onPress !== "function" || control.disabled) throw new Error("Cannot press this control");
    await act(async () => { onPress(); });
  };
  const open = async () => { await render(bot); await press(rows()[0].props); };
  const close = async () => { await act(async () => { root.unmount(); }); };
  return { render, rows, radio, button, press, open, close, error };
}

test("only owner agents get a launcher, and no private profile is requested until opened", async () => {
  const p = profile();
  await p.render({ ...bot, kind: "room" });
  expect(p.rows()).toHaveLength(0);
  await p.render({ ...bot, access: { role: "admin", workspaceId: "w", workspaceName: "W", ownerName: "A", canTalk: true, canManage: true, canApprove: true } });
  expect(p.rows()).toHaveLength(0);
  await p.render(bot);
  expect(p.rows()[0].props.title).toBe(t("agentp.section.evolution"));
  expect(client.get).not.toHaveBeenCalled();
  await p.close();
});

test("12 measured options, automatic balance and both method versions are scoped to one bot and revision", async () => {
  const p = profile();
  await p.open();
  expect(client.get).toHaveBeenCalledWith(path + "?view=profile");
  expect(DIMENSIONS).toHaveLength(12);
  DIMENSIONS.forEach((d, i) => expect(p.radio(t(`evolution.${d}`)).accessibilityHint).toBe(t(`evolution.detail.${d}`, { n: i + 1 })));
  expect(p.radio(t("evolution.default")).accessibilityState.checked).toBe(true);
  await p.press(p.radio(t("evolution.memory")));
  await p.press(p.radio(t("evolution.base")));
  expect(client.patch).not.toHaveBeenCalled();
  client.patch.mockResolvedValueOnce({ ...data, profile: { version: 1, focus: "memory", revision: 4 } });
  await p.press(p.button(t("common.save")));
  expect(client.patch).toHaveBeenCalledWith(path, { version: 1, focus: "memory", revision: 3 });
  expect(p.button(t("common.saved")).disabled).toBe(true);
  await p.press(p.radio(t("evolution.default")));
  await p.press(p.radio(t("evolution.context")));
  client.patch.mockResolvedValueOnce({ ...data, profile: { ...data.profile, revision: 5 } });
  await p.press(p.button(t("common.save")));
  expect(client.patch).toHaveBeenLastCalledWith(path, { version: 2, focus: null, revision: 4 });
  await p.render({ ...bot, id: "other" });
  expect(p.radio(t("evolution.memory"))).toBeUndefined();
  await p.press(p.rows()[0].props);
  expect(client.get).toHaveBeenLastCalledWith("/bots/other/evolution?view=profile");
  await p.close();
});

test("a concurrent change blocks a stale retry until a fresh read and a new choice", async () => {
  const p = profile();
  await p.open();
  await p.press(p.radio(t("evolution.care")));
  client.patch.mockRejectedValueOnce({ status: 409 });
  await p.press(p.button(t("common.save")));
  expect(p.error()).toBe(t("evolution.conflict"));
  expect(p.button(t("common.save")).disabled).toBe(true);
  expect(p.radio(t("evolution.care")).accessibilityState.checked).toBe(true);
  client.get.mockResolvedValueOnce({ ...data, profile: { version: 2, focus: "limits", revision: 6 } });
  await p.press(p.button(t("evolution.reload")));
  expect(p.radio(t("evolution.limits")).accessibilityState.checked).toBe(true);
  expect(p.button(t("common.save")).disabled).toBe(true);
  expect(client.patch).toHaveBeenCalledTimes(1);
  await p.close();
});
