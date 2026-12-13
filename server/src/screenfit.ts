import { containerName, docker } from "./linux.js";
import { controlStreams } from "./takeover.js";
import { isRecording } from "./teach.js";

/**
 * The bot's screen at the size of the owner's phone while they drive it from there (« Prendre la main » on a phone):
 * the Linux screen takes the phone's own size, held upright, so it fills the phone at one remote pixel per CSS pixel —
 * pages show their mobile layout and nothing is tiny — and goes back to the computer size when the owner hands back.
 *
 * The computer does the work itself (docker/desktop/screen-size.sh, TigerVNC's resizable screen): this module only asks,
 * while a live screen is open in control mode (takeover.ts controlStreams), and puts the computer size back when the
 * last one closes. The computer also puts it back by itself once no control stream is connected for ~15 s (a server
 * restart, a phone gone), so the bot never goes on working on a phone-sized screen.
 *
 * Not while a demonstration is recorded (« Montre-moi comment », teach.ts): its clicks must keep the computer's coordinates.
 */
export const FIT_MIN = 320;
export const FIT_MAX_W = 1280;
export const FIT_MAX_H = 1600;

export type FitAnswer = { ok: true; width: number; height: number } | { ok: true; reset: true } | { ok: false; reason: "not_driving" | "recording" | "unsupported" | "outdated" | "failed" | "invalid" };

/** A phone size from the viewer: whole CSS pixels within the screen's limits, rounded down to even numbers. */
export function parseFit(body: Record<string, unknown>): { width: number; height: number } | null {
  const w = Number(body.width), h = Number(body.height);
  if (!Number.isFinite(w) || !Number.isFinite(h)) return null;
  const width = Math.floor(w / 2) * 2, height = Math.floor(h / 2) * 2;
  if (width < FIT_MIN || height < FIT_MIN || width > FIT_MAX_W || height > FIT_MAX_H) return null;
  return { width, height };
}

const fitted = new Set<string>();
const queues = new Map<string, Promise<unknown>>();
/** One change at a time per computer, in the order asked (a rotation right after taking control). */
function serial<T>(botId: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(botId) ?? Promise.resolve()).then(job, job);
  queues.set(botId, run.catch(() => undefined));
  return run;
}

export function fitScreen(botId: string, body: Record<string, unknown>): Promise<FitAnswer> {
  if (body.reset === true) return resetScreen(botId);
  const size = parseFit(body);
  if (!size) return Promise.resolve({ ok: false, reason: "invalid" });
  if (controlStreams(botId) < 1) return Promise.resolve({ ok: false, reason: "not_driving" });
  if (isRecording(botId)) return Promise.resolve({ ok: false, reason: "recording" });
  return serial(botId, async (): Promise<FitAnswer> => {
    if (controlStreams(botId) < 1) return { ok: false, reason: "not_driving" };
    const r = await docker(["exec", containerName(botId), "/opt/sklubot/screen-size.sh", String(size.width), String(size.height)], { timeoutMs: 10_000 });
    // 3: a computer made from an older image whose screen cannot change size (Xvfb); 126/127: no such script in it. It is
    // made again from the current image when it next wakes (linux.ts specOf): the viewer offers to restart it.
    if (r.code === 3 || r.code === 126 || r.code === 127) return { ok: false, reason: "outdated" };
    if (r.code !== 0) return { ok: false, reason: "failed" };
    fitted.add(botId);
    return { ok: true, ...size };
  });
}

/** Back to the computer size (the last control stream closed, or the viewer asked). Nothing to do if it was never fitted here. */
export function resetScreen(botId: string): Promise<FitAnswer> {
  if (!fitted.has(botId)) return Promise.resolve({ ok: true, reset: true });
  return serial(botId, async (): Promise<FitAnswer> => {
    if (!fitted.has(botId)) return { ok: true, reset: true };
    const r = await docker(["exec", containerName(botId), "/opt/sklubot/screen-size.sh", "reset"], { timeoutMs: 10_000 });
    fitted.delete(botId);
    return r.code === 0 ? { ok: true, reset: true } : { ok: false, reason: "failed" };
  });
}
