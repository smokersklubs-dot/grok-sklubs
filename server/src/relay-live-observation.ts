/** A live frame can be reused only for the exact admitted control + confirmed live-view instance. */
export type FrameToken = { session: object; view: object };
export type LivePicture = { at: number; seq: number; width: number; height: number; data: string };
export const LIVE_FRAME_MAX_AGE_MS = 1000;
const tokens = new WeakMap<object, FrameToken>();

export function markLiveFrame(frame: LivePicture, token: FrameToken) { tokens.set(frame, token); }

/** Never uses normal screenshot caches, or frames from a former control, viewer, bot, or reconnect. */
export function freshLiveFrame<T extends LivePicture>(frame: T | undefined, current: FrameToken | null, now: number): T | null {
  if (!frame || !current || frame.seq <= 0 || !Number.isFinite(frame.at) || frame.at > now || now - frame.at > LIVE_FRAME_MAX_AGE_MS) return null;
  const marked = tokens.get(frame);
  return marked?.session === current.session && marked.view === current.view ? frame : null;
}
