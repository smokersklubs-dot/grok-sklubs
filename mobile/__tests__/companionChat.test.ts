import { act, createElement } from "react";
import { createRoot } from "test-renderer";
import { playbackMotion } from "../src/voice/playbackMotion";
import { PixelRatio } from "react-native";
import { COMPANION_LOOP_VERSION } from "../../server/src/clientshared/companionAnimation";
import { Character, type CharacterState } from "../src/components/Character";
import { useReplyWave } from "../src/components/character/useReplyWave";
import { useStore } from "../src/state/store";
import { emptyThread, IDLE_LIVE } from "../src/state/reducers";
import type { Row } from "../src/api/types";

jest.mock("../src/state/store", () => ({ useStore: jest.requireActual("zustand").create(() => ({})) }));
jest.mock("../src/components/character/useCharacterState", () => ({}));
jest.mock("../src/components/character/useCharacterMotion", () => ({ useBodyMotion: () => ({}) }));
jest.mock("../src/components/character/motionPreferences", () => ({ useMotionAllowed: () => mockMotion }));
jest.mock("../src/theme", () => ({ useTheme: () => ({ c: {} }) }));
jest.mock("expo-image", () => ({ Image: "Portrait" }));
let mockMotion = true;
const origin = "https://bots.example.test";
const still = origin + "/companions/256/poire-charbon.webp";
const loop = (mood: string) => origin + "/companions/anim/256/poire-charbon-" + mood + ".webp?v=" + COMPANION_LOOP_VERSION;
const bot = { name: "A", shape: "egg", color: "sky", character: { type: "companion", companion: "poire-charbon" } } as const;
let root: ReturnType<typeof createRoot>;
const image = () => root.container.queryAll(n => n.type === "Portrait")[0].props;
const uri = () => image().source.uri;
const tick = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const fail = () => act(async () => { image().onError(); });
const render = (state: CharacterState, chatHeader = true, size = 36, idle: "still" | "breathe" = "breathe") =>
  act(async () => { root.render(createElement(Character, { bot: { ...bot, character: { ...bot.character, idle } }, state, size, chatHeader })); });
const thread = { ...emptyThread(1), loaded: true };
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(PixelRatio, "get").mockReturnValue(3);
  mockMotion = true;
  useStore.setState({ origin, online: true, live: {}, openBotId: "a", threads: { a: thread } });
  root = createRoot();
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("only opts the 36 px chat header in and honors stillness and motion reduction", async () => {
  await render("speaking", false);
  expect(uri()).toBe(still);
  await render("idle", true, 36, "still");
  expect(uri()).toBe(still);
  await render("speaking");
  expect(uri()).toBe(loop("talk"));
  expect(image().placeholder.uri).toBe(still);
  mockMotion = false;
  await render("speaking");
  expect(uri()).toBe(still);
});

it("uses the original idle loop for a rendered closure and keeps other portraits independent", async () => {
  const meter = playbackMotion.begin("a");
  const cue = playbackMotion.visemes.begin("a");
  const show = (id: string) => act(async () => {
    root.render(createElement(Character, { bot: { ...bot, id }, state: "speaking", size: 36, chatHeader: true }));
  });
  const sample = (shape: Parameters<typeof cue>[0]) => act(async () => { cue(shape); meter(0.2); });
  try {
    await show("a");
    expect(uri()).toBe(loop("talk"));
    await sample("closed");
    expect(uri()).toBe(loop("idle"));
    await show("b");
    expect(uri()).toBe(loop("talk"));
    await show("a");
    expect(uri()).toBe(loop("idle"));
    await sample("wide");
    expect(uri()).toBe(loop("talk"));
    await sample("rest");
    expect(uri()).toBe(loop("idle"));
    await sample(null);
    expect(uri()).toBe(loop("talk"));
    mockMotion = false;
    await show("a");
    await sample("closed");
    expect(uri()).toBe(still);
  } finally { await act(async () => playbackMotion.clear()); }
});

it("retries the same versioned loop once and keeps the selected portrait on repeated errors", async () => {
  await render("thinking");
  expect(uri()).toBe(loop("think"));
  await fail();
  await tick(2999);
  expect(uri()).toBe(still);
  await tick(1);
  expect(uri()).toBe(loop("think"));
  await fail();
  await tick(60000);
  expect(uri()).toBe(still);
  expect(image().onError).toBeUndefined();
  await render("speaking");
  expect(uri()).toBe(loop("talk"));
});

it("cancels the timer on a change of state, reduced motion and unmount", async () => {
  await render("idle");
  const schedule = jest.spyOn(global, "setTimeout");
  const cancel = jest.spyOn(global, "clearTimeout");
  const pendingRetry = async () => {
    schedule.mockClear();
    await fail();
    const i = schedule.mock.calls.findIndex(([, ms]) => ms === 3000);
    expect(i).toBeGreaterThanOrEqual(0);
    return schedule.mock.results[i].value;
  };
  const first = await pendingRetry();
  await render("thinking");
  expect(cancel).toHaveBeenCalledWith(first);
  const second = await pendingRetry();
  mockMotion = false;
  await render("thinking");
  expect(cancel).toHaveBeenCalledWith(second);
  mockMotion = true;
  await render("thinking");
  const third = await pendingRetry();
  await act(async () => root.render(createElement(() => null)));
  expect(cancel).toHaveBeenCalledWith(third);
});

function ChatAvatar() {
  const wave = useReplyWave("a", true);
  return createElement(Character, { bot, state: wave ? "happy" : "idle", size: 36, chatHeader: true });
}
const start = async () => {
  await act(async () => root.render(createElement(ChatAvatar)));
  await act(async () => useStore.setState({ live: { a: { ...IDLE_LIVE, running: true } } }));
};
const reply = { kind: "message", role: "assistant", text: "Bonjour" } as const;
const rows = (...parts: Row["body"][]) => act(async () => {
  useStore.setState({ threads: { a: { ...thread, rows: parts.map((body, i) => ({ seq: i + 1, generation: 1, body }) as Row) } } });
});
const finish = () => act(async () => useStore.setState({ live: { a: IDLE_LIVE } }));

it("waves briefly for the current conversation only after a complete reply", async () => {
  await start();
  await rows({ ...reply, streaming: true });
  await rows(reply);
  expect(uri()).toBe(loop("idle"));
  await finish();
  await tick(180);
  expect(uri()).toBe(loop("wave"));
  await tick(1500);
  expect(uri()).toBe(loop("idle"));
});

it.each(["info", "warn", "error"] as const)("suppresses an interrupted or failed reply (%s)", async tone => {
  await start();
  await rows(reply, { kind: "notice", tone, text: "Stopped." });
  await finish();
  await tick(250);
  expect(uri()).toBe(loop("idle"));
});

it("does not wave for unfinished text or a trailing cancellation", async () => {
  await start();
  await rows({ ...reply, streaming: true });
  await finish();
  await tick(250);
  expect(uri()).toBe(loop("idle"));
  await start();
  await rows(reply, reply);
  await finish();
  await rows(reply, reply, { kind: "notice", tone: "info", text: "Stopped." });
  await tick(250);
  expect(uri()).toBe(loop("idle"));
});
