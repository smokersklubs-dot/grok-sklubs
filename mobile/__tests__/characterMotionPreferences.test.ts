jest.mock("react-native", () => ({
  AccessibilityInfo: { addEventListener: jest.fn(), isReduceMotionEnabled: jest.fn() },
  AppState: { currentState: "active", addEventListener: jest.fn() },
}));

import { AccessibilityInfo, AppState } from "react-native";
import { motionAllowed, subscribeMotion } from "../src/components/character/motionPreferences";

let reduce: (value: boolean) => void;
let app: (value: string) => void;
const removeMotion = jest.fn();
const removeApp = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockResolvedValue(false);
  (AccessibilityInfo.addEventListener as jest.Mock).mockImplementation((_event, cb) => { reduce = cb; return { remove: removeMotion }; });
  (AppState.addEventListener as jest.Mock).mockImplementation((_event, cb) => { app = cb; return { remove: removeApp }; });
});

it("shares native listeners, pauses when backgrounded, and follows motion preference changes immediately", async () => {
  const changed = jest.fn();
  const stopA = subscribeMotion(changed);
  const stopB = subscribeMotion(() => undefined);
  expect(motionAllowed()).toBe(false);
  await Promise.resolve();
  expect(motionAllowed()).toBe(true);
  expect(AccessibilityInfo.addEventListener).toHaveBeenCalledTimes(1);
  expect(AppState.addEventListener).toHaveBeenCalledTimes(1);
  reduce(true);
  expect(motionAllowed()).toBe(false);
  reduce(false);
  expect(motionAllowed()).toBe(true);
  app("background");
  expect(motionAllowed()).toBe(false);
  app("active");
  expect(motionAllowed()).toBe(true);
  stopA();
  expect(removeMotion).not.toHaveBeenCalled();
  stopB();
  expect(removeMotion).toHaveBeenCalledTimes(1);
  expect(removeApp).toHaveBeenCalledTimes(1);
  expect(motionAllowed()).toBe(false);
});

it("does not let an old preference query overwrite a more recent system event", async () => {
  let resolve!: (value: boolean) => void;
  (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockReturnValue(new Promise<boolean>((done) => { resolve = done; }));
  const stop = subscribeMotion(() => undefined);
  reduce(true);
  resolve(false);
  await Promise.resolve();
  expect(motionAllowed()).toBe(false);
  stop();
});

it("ignores a preference query that resolves after the last character unmounts", async () => {
  let resolve!: (value: boolean) => void;
  const changed = jest.fn();
  (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockReturnValue(new Promise<boolean>((done) => { resolve = done; }));
  const stop = subscribeMotion(changed);
  stop();
  resolve(false);
  await Promise.resolve();
  expect(motionAllowed()).toBe(false);
  expect(changed).not.toHaveBeenCalled();
});
