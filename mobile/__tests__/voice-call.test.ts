/** Wiring tests; the audio/WebSocket protocol itself is exercised with ServerCall in voice.test.ts. */
const mockListeners = new Map<string, (event: unknown) => void>();
const mockNative = {
  iosPreviewEnabled: true,
  requestMicrophonePermission: jest.fn(),
  begin: jest.fn(), end: jest.fn(), resumeAudio: jest.fn(),
  setSpeaker: jest.fn(), recognitionAvailable: jest.fn(() => false),
  addListener: jest.fn((name: string, listener: (event: unknown) => void) => {
    mockListeners.set(name, listener);
    return { remove() { if (mockListeners.get(name) === listener) mockListeners.delete(name); } };
  }),
};
const mockServer = { start: jest.fn(() => true), stop: jest.fn(), mute: jest.fn(), bargeIn: jest.fn() };
const mockDevice = { start: jest.fn(), stop: jest.fn(), mute: jest.fn(), bargeIn: jest.fn() };
const mockWatchers = new Set<() => void>();
const mockStore = {
  boot: "ready", user: { id: "Alice" }, openBotId: "bot" as string | null,
  bots: { bot: { id: "bot", name: "Léa", kind: "agent", access: { canTalk: true } } },
  client: { hasSession: true, authHeaders: () => ({}), postBytes: jest.fn(), post: jest.fn() }, origin: "https://sklubot.example",
  loadRows: jest.fn(), call: jest.fn(),
};

jest.mock("react-native", () => ({
  AppState: { currentState: "active", addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
  Platform: { OS: "ios" }, Linking: { openSettings: jest.fn() },
  PermissionsAndroid: { check: jest.fn(), request: jest.fn(), PERMISSIONS: { RECORD_AUDIO: "android.permission.RECORD_AUDIO" }, RESULTS: { GRANTED: "granted", NEVER_ASK_AGAIN: "never_ask_again" } },
}));
jest.mock("../src/voice/native", () => ({ voiceNative: mockNative }));
jest.mock("../src/state/store", () => ({ useStore: {
  getState: () => mockStore,
  subscribe: (fn: () => void) => { mockWatchers.add(fn); return () => mockWatchers.delete(fn); },
} }));
jest.mock("../src/i18n", () => ({ t: (key: string) => key, errText: String, getLocale: () => "fr" }));
jest.mock("../src/voice/text", () => ({ recognitionLang: () => "fr-FR" }));
jest.mock("../src/voice/serverCall", () => ({ ServerCall: jest.fn(() => mockServer) }));
jest.mock("../src/voice/deviceCall", () => ({ DeviceCall: jest.fn(() => mockDevice) }));

let controls: typeof import("../src/voice/call");
function permission() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  mockListeners.clear();
  mockWatchers.clear();
  mockStore.user.id = "Alice";
  mockStore.openBotId = "bot";
  mockStore.bots.bot.access.canTalk = true;
  mockStore.client.hasSession = true;
  mockNative.recognitionAvailable.mockReturnValue(false);
  mockNative.iosPreviewEnabled = true;
  mockNative.requestMicrophonePermission.mockResolvedValue("granted");
  mockNative.resumeAudio.mockImplementation(() => undefined);
  mockStore.call.mockResolvedValue({ status: { mode: "server" } });
  controls = require("../src/voice/call");
});
afterEach(() => controls.endCall());

it("keeps default/store iPhone builds unavailable without requesting microphone access", async () => {
  mockNative.iosPreviewEnabled = false;
  jest.resetModules();
  controls = require("../src/voice/call");
  await controls.startCall("bot");
  expect(controls.callsAvailable).toBe(false);
  expect(mockNative.requestMicrophonePermission).not.toHaveBeenCalled();
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call?.error).toBe("call.unavailable");
});

it.each([false, true])("keeps the independent reply reader off on iOS, even with native preview=%s", (preview) => {
  mockNative.iosPreviewEnabled = preview;
  const reader: typeof import("../src/voice/listen") = require("../src/voice/listen");
  expect(reader.listenAvailable).toBe(false);
  reader.listenReply("bot", 1, "Bonjour", undefined);
  expect(mockStore.client.postBytes).not.toHaveBeenCalled();
  expect(reader.useListen.getState().status).toBe("idle");
});

it("requests iOS permission, starts the existing server pipeline, and exposes denied permission settings", async () => {
  await controls.startCall("bot");
  expect(mockNative.requestMicrophonePermission).toHaveBeenCalledTimes(1);
  expect(mockNative.begin).toHaveBeenCalledTimes(1);
  expect(mockServer.start).toHaveBeenCalledTimes(1);
  expect(controls.useCall.getState().call?.pipeline).toBe("server");
  mockNative.requestMicrophonePermission.mockResolvedValueOnce("blocked");
  await controls.startCall("bot");
  expect(mockNative.begin).toHaveBeenCalledTimes(1);
  expect(controls.useCall.getState().call).toMatchObject({ status: "error", blocked: true, error: "call.micBlocked" });
});

it("does not start a call after permission resolves following hang-up", async () => {
  const mic = permission();
  mockNative.requestMicrophonePermission.mockReturnValueOnce(mic.promise);
  const pending = controls.startCall("bot");
  controls.endCall();
  mic.resolve("granted");
  await pending;
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call).toBeNull();
});

it("does not let an earlier same-bot permission request replace the later call", async () => {
  const firstMic = permission(), secondMic = permission();
  mockNative.requestMicrophonePermission.mockReturnValueOnce(firstMic.promise).mockReturnValueOnce(secondMic.promise);
  const first = controls.startCall("bot"), second = controls.startCall("bot");
  secondMic.resolve("granted");
  await second;
  firstMic.resolve("granted");
  await first;
  expect(mockNative.begin).toHaveBeenCalledTimes(1);
  expect(mockServer.start).toHaveBeenCalledTimes(1);
});

it("refuses an unavailable server instead of silently choosing a speech service on iOS", async () => {
  mockStore.call.mockResolvedValueOnce({ status: { mode: "browser" } });
  await controls.startCall("bot");
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call?.error).toBe("call.serverUnavailable");
});

it("interrupts playback on focus loss and waits for explicit unmute before resuming the microphone", async () => {
  await controls.startCall("bot");
  mockListeners.get("onFocus")!({ state: "transient" });
  expect(mockServer.bargeIn).toHaveBeenCalledTimes(1);
  expect(mockServer.mute).toHaveBeenLastCalledWith(true);
  expect(controls.useCall.getState().call).toMatchObject({ muted: true, note: "call.focusLost" });
  mockListeners.get("onFocus")!({ state: "gain" });
  expect(controls.useCall.getState().call?.muted).toBe(true);
  expect(mockNative.resumeAudio).not.toHaveBeenCalled();
  controls.setMuted(false);
  expect(mockNative.resumeAudio).toHaveBeenCalledTimes(1);
  expect(mockServer.mute).toHaveBeenLastCalledWith(false);
});

it("ends a failed iOS playback instead of inventing a played acknowledgement", async () => {
  await controls.startCall("bot");
  mockListeners.get("onError")!({ where: "playback", message: "invalid WAV" });
  expect(mockServer.stop).toHaveBeenCalled();
  expect(controls.useCall.getState().call?.status).toBe("error");
});

it("refuses a revoked bot before even asking for the microphone", async () => {
  mockStore.bots.bot.access.canTalk = false;
  await controls.startCall("bot");
  expect(mockNative.requestMicrophonePermission).not.toHaveBeenCalled();
  expect(mockStore.call).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call).toBeNull();
});

it("invalidates even a pending permission request when the account changes", async () => {
  const mic = permission();
  mockNative.requestMicrophonePermission.mockReturnValueOnce(mic.promise);
  const pending = controls.startCall("bot");
  mockStore.user.id = "Bob";
  mockWatchers.forEach((fn) => fn());
  mic.resolve("granted");
  await pending;
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(mockStore.call).not.toHaveBeenCalled();
  expect(mockWatchers.size).toBe(0);
});

it.each(["user", "client", "session", "bot", "access"])("tears down a live call on a change of %s", async (change) => {
  await controls.startCall("bot");
  if (change === "user") mockStore.user.id = "Bob";
  if (change === "client") mockStore.client = { ...mockStore.client };
  if (change === "session") mockStore.client.hasSession = false;
  if (change === "bot") mockStore.openBotId = "another";
  if (change === "access") mockStore.bots.bot.access.canTalk = false;
  mockWatchers.forEach((fn) => fn());
  expect(mockServer.stop).toHaveBeenCalledTimes(1);
  expect(mockListeners.size).toBe(0);
  expect(mockWatchers.size).toBe(0);
  expect(controls.useCall.getState().call).toBeNull();
});

it("ignores callbacks already queued by the previous call to the same bot", async () => {
  await controls.startCall("bot");
  const hangUp = mockListeners.get("onHangUp")!, focus = mockListeners.get("onFocus")!;
  const first = jest.requireMock("../src/voice/serverCall").ServerCall.mock.calls[0][0];
  await controls.startCall("bot");
  hangUp({});
  focus({ state: "loss" });
  first.failed("session");
  expect(controls.useCall.getState().call).toMatchObject({ muted: false, pipeline: "server" });
  expect(mockServer.bargeIn).not.toHaveBeenCalled();
});

it("keeps iOS server-only on a failed handshake even if speech recognition exists", async () => {
  mockNative.recognitionAvailable.mockReturnValue(true);
  await controls.startCall("bot");
  jest.requireMock("../src/voice/serverCall").ServerCall.mock.calls[0][0].failed("unavailable");
  expect(mockDevice.start).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call?.error).toBe("call.serverUnavailable");
});

function android() {
  const rn = jest.requireMock("react-native");
  rn.Platform.OS = "android";
  rn.PermissionsAndroid.check.mockResolvedValue(true);
  mockNative.recognitionAvailable.mockReturnValue(true);
}

it("does not start Android recognition after a denied voice request", async () => {
  android();
  mockStore.call.mockRejectedValueOnce(new Error("403"));
  await controls.startCall("bot");
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(mockDevice.start).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call?.status).toBe("error");
});

it("keeps the Android device mode but never posts a transcript to another account", async () => {
  android();
  mockStore.call.mockResolvedValueOnce({ status: { mode: "browser" } });
  await controls.startCall("bot");
  expect(mockDevice.start).toHaveBeenCalledTimes(1);
  const device = jest.requireMock("../src/voice/deviceCall").DeviceCall.mock.calls[0][0];
  mockStore.user.id = "Bob";
  mockWatchers.forEach((fn) => fn());
  await device.endRecord("old", [{ role: "user", text: "private" }]);
  expect(mockStore.client.post).not.toHaveBeenCalled();
  expect(mockStore.call).toHaveBeenCalledTimes(1);
});

it("preserves Android foreground speech but stops on background if its service fails", async () => {
  android();
  const { AppState } = jest.requireMock("react-native");
  await controls.startCall("bot");
  mockListeners.get("onError")!({ where: "service", message: "denied" });
  expect(mockServer.stop).not.toHaveBeenCalled();
  AppState.addEventListener.mock.calls[0][1]("background");
  expect(mockServer.stop).toHaveBeenCalledTimes(1);
  expect(controls.useCall.getState().call).toBeNull();
});

it("stops a denied Android speech session before posting a transcript", async () => {
  android();
  mockStore.call.mockResolvedValueOnce({ status: { mode: "browser" } });
  await controls.startCall("bot");
  const device = jest.requireMock("../src/voice/deviceCall").DeviceCall.mock.calls[0][0];
  device.sendFailed({ status: 403 });
  await device.endRecord("old", [{ role: "user", text: "private" }]);
  expect(mockStore.client.post).not.toHaveBeenCalled();
  expect(mockDevice.stop).toHaveBeenCalledTimes(1);
  expect(controls.useCall.getState().call).toBeNull();
});

it.each(["ios", "android"])("does not start a microphone request from the background on %s", async (platform) => {
  if (platform === "android") android();
  const { AppState, PermissionsAndroid } = jest.requireMock("react-native");
  AppState.currentState = "background";
  await controls.startCall("bot");
  expect(mockNative.requestMicrophonePermission).not.toHaveBeenCalled();
  expect(PermissionsAndroid.check).not.toHaveBeenCalled();
  expect(mockStore.call).not.toHaveBeenCalled();
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call).toBeNull();
});

it.each(["ios", "android"])("discards a pending %s status response after leaving and returning to the app", async (platform) => {
  if (platform === "android") android();
  const { AppState } = jest.requireMock("react-native");
  let requested!: () => void;
  const waiting = new Promise<void>((resolve) => { requested = resolve; });
  const reply = permission();
  mockStore.call.mockImplementationOnce(async () => {
    requested();
    return { status: { mode: await reply.promise } };
  });
  const pending = controls.startCall("bot");
  await waiting;
  for (const [, onChange] of AppState.addEventListener.mock.calls) {
    onChange("background");
    onChange("active");
  }
  reply.resolve("server");
  await pending;
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(mockServer.start).not.toHaveBeenCalled();
  expect(mockWatchers.size).toBe(0);
  expect(controls.useCall.getState().call).toBeNull();
});

it("allows a transient iOS permission interruption but ends a live call on background", async () => {
  const { AppState } = jest.requireMock("react-native");
  const mic = permission();
  mockNative.requestMicrophonePermission.mockReturnValueOnce(mic.promise);
  const pending = controls.startCall("bot");
  const onChange = AppState.addEventListener.mock.calls[0][1];
  onChange("inactive");
  onChange("active");
  mic.resolve("granted");
  await pending;
  expect(mockServer.start).toHaveBeenCalledTimes(1);
  onChange("background");
  expect(mockServer.stop).toHaveBeenCalledTimes(1);
  expect(controls.useCall.getState().call).toBeNull();
  expect(AppState.addEventListener.mock.results[0].value.remove).toHaveBeenCalledTimes(1);
});

it("preserves Android background calls with service and ignores an older listener after redial", async () => {
  android();
  const { AppState } = jest.requireMock("react-native");
  await controls.startCall("bot");
  const previous = AppState.addEventListener.mock.calls[0][1];
  previous("background");
  expect(mockServer.stop).not.toHaveBeenCalled();
  mockListeners.get("onError")!({ where: "service" });
  await controls.startCall("bot");
  previous("background");
  expect(mockServer.stop).toHaveBeenCalledTimes(1);
  expect(controls.useCall.getState().call?.pipeline).toBe("server");
});

it("allows Android's own permission activity to pause and resume the app before the first call", async () => {
  android();
  const { AppState, PermissionsAndroid } = jest.requireMock("react-native");
  PermissionsAndroid.check.mockResolvedValueOnce(false);
  PermissionsAndroid.request.mockImplementationOnce(async () => {
    const onChange = AppState.addEventListener.mock.calls[0][1];
    AppState.currentState = "background";
    onChange("background");
    expect(mockNative.begin).not.toHaveBeenCalled();
    AppState.currentState = "active";
    onChange("active");
    return "granted";
  });
  await controls.startCall("bot");
  expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
  expect(mockNative.begin).toHaveBeenCalledTimes(1);
  expect(mockServer.start).toHaveBeenCalledTimes(1);
});

it("does not show a late Android permission dialog after hang-up", async () => {
  android();
  const { PermissionsAndroid } = jest.requireMock("react-native");
  PermissionsAndroid.check.mockResolvedValueOnce(false);
  const pending = controls.startCall("bot");
  controls.endCall();
  await pending;
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  expect(mockNative.begin).not.toHaveBeenCalled();
});

it("discards an Android microphone grant received in the background", async () => {
  android();
  const { AppState, PermissionsAndroid } = jest.requireMock("react-native");
  PermissionsAndroid.check.mockResolvedValueOnce(false);
  PermissionsAndroid.request.mockImplementationOnce(async () => {
    AppState.currentState = "background";
    return "granted";
  });
  await controls.startCall("bot");
  expect(mockStore.call).not.toHaveBeenCalled();
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call).toBeNull();
});


it("does not grant a microphone after leaving the conversation while permission waits", async () => {
  const mic = permission(); mockNative.requestMicrophonePermission.mockReturnValueOnce(mic.promise);
  const pending = controls.startCall("bot");
  mockStore.openBotId = null; mockWatchers.forEach(fn=>fn());
  mic.resolve("granted"); await pending;
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(mockServer.start).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call).toBeNull();
});
it("leaving the visible chat closes its live microphone instead of leaving a hidden call", async () => {
  await controls.startCall("bot");
  mockStore.openBotId = null; mockWatchers.forEach(fn=>fn());
  expect(mockServer.stop).toHaveBeenCalledTimes(1);
  expect(mockWatchers.size).toBe(0);
  expect(controls.useCall.getState().call).toBeNull();
});
it("iOS background during pending permission cannot start the foreground-only microphone", async () => {
  const { AppState }=jest.requireMock("react-native");
  const mic=permission();mockNative.requestMicrophonePermission.mockReturnValueOnce(mic.promise);
  const pending=controls.startCall("bot");AppState.currentState="background";
  for(const entry of AppState.addEventListener.mock.calls)entry[1]("background");
  mic.resolve("granted"); await pending;
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(mockServer.start).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call).toBeNull();
});
it("a stale call button outside the conversation does not request the microphone", async () => {
  mockStore.openBotId=null;await controls.startCall("bot");
  expect(mockNative.requestMicrophonePermission).not.toHaveBeenCalled();
  expect(mockNative.begin).not.toHaveBeenCalled();
  expect(controls.useCall.getState().call).toBeNull();
});

it("iOS live call is also closed on background, independent of the native hang-up callback", async () => {
  const { AppState }=jest.requireMock("react-native");
  await controls.startCall("bot");
  AppState.currentState="background";
  AppState.addEventListener.mock.calls[0][1]("background");
  expect(mockServer.stop).toHaveBeenCalledTimes(1);
  expect(controls.useCall.getState().call).toBeNull();
});
