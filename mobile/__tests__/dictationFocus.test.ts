import { act, createElement } from "react";
import { createRoot } from "test-renderer";
import type { Bot } from "../src/api/types";
import { useNativeDictation } from "../src/voice/useNativeDictation";

const mockWatchers = new Set<() => void>();
const mockChat = {
  boot: "ready", openBotId: "a" as string | null, origin: "https://example.test",
  user: { id: "owner" }, bots: { a: { id: "a" } },
  client: { hasSession: true, get: async () => ({ status: { dictation: true } }) },
};
const mockAudio = {
  requestMicrophonePermission: async () => "granted",
  begin: jest.fn(), startCapture: jest.fn(() => true), stopCapture: jest.fn(), end: jest.fn(),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};

jest.mock("react-native", () => ({
  Platform: { OS: "ios" }, AppState: { currentState: "active", addEventListener: () => ({ remove: jest.fn() }) },
}));
jest.mock("../src/voice/native", () => ({ get voiceNative() { return mockAudio; } }));
jest.mock("../src/state/store", () => ({ useStore: Object.assign(
  (select: (s: typeof mockChat) => unknown) => select(mockChat),
  { getState: () => mockChat, subscribe: (fn: () => void) => { mockWatchers.add(fn); return () => mockWatchers.delete(fn); } }
) }));
jest.mock("../src/voice/call", () => ({
  callsAvailable: true, useCall: Object.assign(() => false, { getState: () => ({ call: null }), subscribe: () => () => {} }),
}));
jest.mock("../src/voice/listen", () => ({
  useListen: Object.assign(() => false, { getState: () => ({ status: "idle" }), subscribe: () => () => {} }),
}));
jest.mock("../src/i18n", () => ({ getLocale: () => "fr", t: (key: string) => key }));
jest.mock("../src/voice/text", () => ({ recognitionLang: () => "fr-FR" }));

test("leaving a mounted chat immediately releases the dictation microphone", async () => {
  let controls!: ReturnType<typeof useNativeDictation>;
  function Probe() {
    controls = useNativeDictation(mockChat.bots.a as Bot, jest.fn(), jest.fn());
    return null;
  }
  const root = createRoot();
  try {
    await act(async () => { root.render(createElement(Probe)); });
    await act(async () => { controls.start(); });
    expect(controls.state).toBe("recording");
    await act(async () => {
      mockChat.openBotId = null;
      for (const check of mockWatchers) check();
    });
    expect(controls.state).toBe("idle");
    expect(mockAudio.stopCapture).toHaveBeenCalledTimes(1);
    expect(mockAudio.end).toHaveBeenCalledTimes(1);
    expect(mockWatchers.size).toBe(0);
  } finally {
    await act(async () => { root.unmount(); });
  }
});
