/** A live frame can be reused only for the exact admitted control + confirmed live-view instance. */
export type FrameToken = { readonly session: object; readonly view: object };
export type LivePicture = { at: number; seq: number; width: number; height: number; data: string };
export const LIVE_FRAME_MAX_AGE_MS = 1000;
const tokens = new WeakMap<object, FrameToken>();

export function markLiveFrame(frame: LivePicture, token: FrameToken) { tokens.set(frame, token); }

/** Reject out-of-order packets before they can overwrite the last picture or restart its freshness clock. */
export function validLivePacket(msg: Record<string, unknown>, lastSeq: number): msg is Record<string, unknown> & Omit<LivePicture, "at"> & { viewId: string } {
  const { viewId, seq, format, width, height, data } = msg;
  return typeof viewId === "string" && viewId.length > 0 && viewId.length <= 64
    && typeof seq === "number" && Number.isSafeInteger(seq) && seq > lastSeq && seq > 0
    && typeof width === "number" && Number.isInteger(width) && width > 0 && width <= 1280
    && typeof height === "number" && Number.isInteger(height) && height > 0 && height <= 10_000
    && format === "jpeg" && typeof data === "string" && data.length <= 4 * 1024 * 1024
    && data.length % 4 === 0 && data.startsWith("/9j/") && /^[A-Za-z0-9+/]+={0,2}$/.test(data);
}

/** Never uses normal screenshot caches, or frames from a former control, viewer, bot, or reconnect. */
export function freshLiveFrame<T extends LivePicture>(frame: T | undefined, current: FrameToken | null, now: number, expected?: FrameToken): T | null {
  if (!frame || !current || !Number.isSafeInteger(frame.seq) || frame.seq <= 0 || !Number.isFinite(frame.at) || !Number.isFinite(now) || frame.at > now || now - frame.at >= LIVE_FRAME_MAX_AGE_MS) return null;
  if (expected !== undefined && (expected?.session !== current.session || expected?.view !== current.view)) return null;
  const marked = tokens.get(frame);
  return marked?.session === current.session && marked.view === current.view ? frame : null;
}

/** A normal capture already in flight must not silently unlock a more recent, read-only view. */
const pointerLocks = new WeakMap<object, object>();
export function requireDirectPicture(session: object) { pointerLocks.set(session, {}); }
export function pointerLock(session: object) { return pointerLocks.get(session); }
export function admitDirectPicture(session: object, prior: object | undefined) {
  if (pointerLocks.get(session) !== prior) return false;
  pointerLocks.delete(session);
  return true;
}
