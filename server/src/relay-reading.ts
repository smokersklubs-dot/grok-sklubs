import type { WebSocket } from "ws";
import { existsSync } from "node:fs";
import { liveFrameForBot, liveViewToken } from "./relay.js";
import { createReading } from "./relay-reading-core.js";
import { describeScreen, localVisionConfig } from "./relay-vision.js";
import { readScreen } from "./relay-reading-ocr.js";

/** An optional read-only capability of an already authenticated relay viewer. Never starts a stream. */
export function attachReading(ws: WebSocket, userId: string, deviceId: string, send: (msg: Record<string, unknown>) => void, authorized: () => boolean, locale: string) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const reader = createReading({
    owner: userId, now: Date.now, send,
    allowed: () => process.env.SKLUBOT_FAST_COMPUTER_OBSERVATION === "1" &&
      process.env.SKLUBOT_LIVE_TEXT === "1" && ws.readyState === ws.OPEN &&
      ws.bufferedAmount < 2 * 1024 * 1024 && existsSync("/usr/bin/tesseract") && authorized(),
    scope: (bot) => liveViewToken(userId, bot, deviceId),
    frame: (bot, token) => liveFrameForBot(userId, bot, deviceId, token),
    read: readScreen,
    visionAvailable: () => localVisionConfig() !== null,
    describe: (f, n, signal, admitted) => describeScreen(f, n, locale, signal, admitted),
  });
  const clear = () => { if (timer) clearInterval(timer); timer = undefined; };
  const poll = () => { void reader.tick().then(() => { if (!reader.active()) clear(); }); };
  return {
    message(m: Record<string, unknown>) {
      reader.message(m);
      if (!reader.active()) clear();
      else if (!timer) { timer = setInterval(poll, 500); timer.unref(); poll(); }
    },
    close() { clear(); reader.close(); },
  };
}
