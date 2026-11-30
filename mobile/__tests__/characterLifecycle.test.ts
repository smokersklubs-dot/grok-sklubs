// The phone's characters (src/components/Character.tsx) really mounted with a React renderer: in every family and every
// state they animate while the app is in front, stop altogether in the background or when the system asks for less
// motion (preference changed during the session), and leave nothing running once unmounted.
jest.mock("../src/state/store", () => ({ useStore: (pick: (s: unknown) => unknown) => pick({ live: {} }) }));
jest.mock("../src/voice/call", () => ({ useCall: (pick: (s: unknown) => unknown) => pick({ call: null }) }));
import { act, createElement } from "react";
import { AccessibilityInfo, Animated, AppState } from "react-native";
import { createRoot } from "test-renderer";
import { Character, type CharacterState } from "../src/components/Character";

let appChange: (state: string) => void = () => undefined;
let motionChange: (reduced: boolean) => void = () => undefined;
jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, cb: (s: string) => void) => { appChange = cb; return { remove: () => undefined }; }) as never);
jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((_: string, cb: (r: boolean) => void) => { motionChange = cb; return { remove: () => undefined }; }) as never);
jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
Object.defineProperty(AppState, "currentState", { configurable: true, get: () => "active" });

const STATES: CharacterState[] = ["idle", "listening", "thinking", "working", "speaking", "waiting", "sleeping"];
const bot = (type: string) => ({ name: "Nova", shape: "pebble", color: "indigo", character: { type, blink: true, intensity: 0.6, idle: "breathe" } }) as never;

// The probes: timers started by the character's code (React's own scheduler timers are not counted) and Animated loops
// started and not stopped (the native driver runs them off the JS timers).
let pending = new Set<unknown>();
let loops = 0;
const loop = Animated.loop;
jest.spyOn(Animated, "loop").mockImplementation(((...a: Parameters<typeof Animated.loop>) => {
  const inner = loop(...a);
  let on = false;
  return { ...inner, start: (cb?: Parameters<typeof inner.start>[0]) => { if (!on) { on = true; loops++; } inner.start(cb); }, stop: () => { if (on) { on = false; loops--; } inner.stop(); } };
}) as never);
const running = () => pending.size + loops;
// Which thread runs each animation the character starts: the native driver (UI thread) or JavaScript, frame by frame.
const drivers: { kind: string; native: boolean }[] = [];
for (const kind of ["timing", "spring"] as const) {
  const real = Animated[kind] as (...a: never[]) => Animated.CompositeAnimation;
  jest.spyOn(Animated, kind).mockImplementation(((value: never, config: { useNativeDriver?: boolean }) => { drivers.push({ kind, native: !!config.useNativeDriver }); return real(value, config as never); }) as never);
}
beforeEach(() => {
  jest.useFakeTimers();
  pending = new Set();
  loops = 0;
  const set = global.setTimeout, clear = global.clearTimeout;
  global.setTimeout = ((fn: () => void, ms?: number) => {
    const mine = /src[\\/]components[\\/]/.test(new Error().stack ?? "");
    const id: unknown = set(() => { pending.delete(id); fn(); }, ms);
    if (mine) pending.add(id);
    return id;
  }) as never;
  global.clearTimeout = ((id: never) => { pending.delete(id); clear(id); }) as never;
});
afterEach(() => jest.useRealTimers());

async function mount(type: string, state: CharacterState, size = 88) {
  const root = createRoot();
  await act(async () => { root.render(createElement(Character, { bot: bot(type), size, state })); });
  await act(async () => { await Promise.resolve(); jest.advanceTimersByTime(300); });
  return root;
}

it("animates in every family and state, then leaves no timer or animation frame after unmount", async () => {
  for (const type of ["mascot", "dots", "muse"]) {
    for (const state of STATES) {
      const root = await mount(type, state);
      expect({ type, state, running: running() > 0 }).toEqual({ type, state, running: true });
      await act(async () => root.unmount());
      expect({ type, state, left: running() }).toEqual({ type, state, left: 0 });
    }
  }
}, 30_000);

it("stops everything in the background and when reduce motion is turned on during the session, and resumes after", async () => {
  const root = await mount("mascot", "working");
  expect(running()).toBeGreaterThan(0);
  await act(async () => appChange("background"));
  expect(running()).toBe(0);
  await act(async () => { appChange("active"); jest.advanceTimersByTime(100); });
  expect(running()).toBeGreaterThan(0);
  await act(async () => motionChange(true));
  expect(running()).toBe(0);
  await act(async () => { jest.advanceTimersByTime(10_000); });
  expect(running()).toBe(0);
  await act(async () => { motionChange(false); jest.advanceTimersByTime(100); });
  expect(running()).toBeGreaterThan(0);
  await act(async () => root.unmount());
  expect(running()).toBe(0);
});

it("every motion runs on the native driver: nothing animates frame by frame on the JavaScript thread", async () => {
  for (const type of ["mascot", "dots", "muse"]) {
    for (const state of [...STATES, "happy", "euphoric"] as CharacterState[]) {
      drivers.length = 0;
      const root = await mount(type, state);
      expect({ type, state, js: drivers.filter((d) => !d.native).length }).toEqual({ type, state, js: 0 });
      await act(async () => root.unmount());
    }
  }
}, 30_000);

it("a change of expression glides: the motion's amplitude springs to the new one instead of snapping", async () => {
  const root = createRoot();
  await act(async () => { root.render(createElement(Character, { bot: bot("mascot"), size: 88, state: "working" })); });
  await act(async () => { await Promise.resolve(); jest.advanceTimersByTime(300); });
  drivers.length = 0;
  await act(async () => { root.render(createElement(Character, { bot: bot("mascot"), size: 88, state: "waiting" })); });
  expect(drivers.filter((d) => d.kind === "spring" && d.native).length).toBeGreaterThan(0);
  await act(async () => root.unmount());
});

it("small list avatars stay still and schedule nothing", async () => {
  const root = await mount("mascot", "idle", 16);
  expect(running()).toBe(0);
  await act(async () => root.unmount());
});
