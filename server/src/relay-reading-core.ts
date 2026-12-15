import { createHash, randomUUID } from "node:crypto";
import type { FrameToken, LivePicture } from "./relay-live-observation.js";

export interface WordBox { text: string; x: number; y: number; w: number; h: number }
export interface ReadingSource {
  /** All callbacks here are private to the original authenticated viewer socket. */
  owner: string;
  allowed: () => boolean;
  scope: (botId: string) => FrameToken | null;
  frame: (botId: string, scope: FrameToken) => LivePicture | null;
  read: (picture: LivePicture, signal: AbortSignal) => Promise<WordBox[]>;
  send: (msg: Record<string, unknown>) => void;
  now: () => number;
}

const leases = new Map<string, object>();
const MAX_READERS = 2;
const MAX_MS = 90_000;
const MIN_INTERVAL = 1250;
const fingerprint = (p: LivePicture) => createHash("sha256").update(p.data).digest("base64");
type Offer = { id: string; bot: string; token: FrameToken; until: number };
type Run = Offer & { abort: AbortController; next: number; last: string; busy: boolean; misses: number; pending?: { words: WordBox[]; digest: string } };

/** No click/keyboard, model call, transcript, file, database or broadcast. Consent is local to this one live view. */
export function createReading(source: ReadingSource) {
  let offer: Offer | undefined, run: Run | undefined;
  let closed = false, probeAt = -Infinity;
  function send(state: string, fields: Record<string, unknown> = {}) {
    if (!closed) source.send({ type: "reading", state, ...fields });
  }
  function stop(state = "off") {
    const current = run;
    run = undefined;
    offer = undefined;
    current?.abort.abort();
    if (current && leases.get(source.owner) === current) leases.delete(source.owner);
    send(state);
  }
  function matches(s: Offer) {
    if (closed || source.now() >= s.until || !source.allowed()) return false;
    const token = source.scope(s.bot);
    return token?.session === s.token.session && token.view === s.token.view;
  }
  function message(m: Record<string, unknown>) {
    if (closed) return;
    if (m.op === "stop") { stop(); return; }
    if (run) return;
    try {
      if (m.op === "probe" && typeof m.bot === "string" && m.bot && m.bot.length <= 128) {
        if (source.now() < probeAt + 1000) return;
        probeAt = source.now();
        offer = undefined;
        const token = source.allowed() && source.scope(m.bot);
        if (!token || !source.frame(m.bot, token)) return;
        offer = { id: randomUUID(), bot: m.bot, token, until: source.now() + 120_000 };
        send("available", { id: offer.id, bot: m.bot });
      } else if (m.op === "start") {
        if (!offer || m.id !== offer.id || !matches(offer)) return stop("expired");
        if (leases.has(source.owner) || leases.size >= MAX_READERS) return stop("busy");
        run = { ...offer, until: source.now() + MAX_MS, abort: new AbortController(), next: 0, last: "", busy: false, misses: 0 };
        offer = undefined;
        leases.set(source.owner, run);
        send("active", { id: run.id });
      }
    } catch { stop("unavailable"); }
  }
  async function tick() {
    const s = run;
    if (closed || !s) return;
    try {
      if (!matches(s)) return stop("expired");
      if (s.busy || source.now() < s.next) return;
      const frame = source.frame(s.bot, s.token);
      // An unchanged desktop sends a heartbeat only every five seconds. Never read a stale frame while waiting.
      if (!frame) {
        if (++s.misses >= 14) stop("expired");
        return;
      }
      s.misses = 0;
      const digest = fingerprint(frame);
      s.next = source.now() + MIN_INTERVAL;
      if (s.last === digest) return;
      const pending = s.pending;
      s.pending = undefined;
      s.busy = true;
      // Do not queue any frame while a read is outstanding. Only the newest frame can be admitted.
      const words = pending?.digest === digest ? pending.words : await source.read(frame, s.abort.signal);
      if (run !== s || closed) return;
      s.busy = false;
      if (!matches(s)) return stop("expired");
      const latest = source.frame(s.bot, s.token);
      if (!latest) { s.pending = { digest, words }; return; }
      if (latest.width !== frame.width || latest.height !== frame.height || fingerprint(latest) !== digest) return;
      s.last = digest;
      send("words", { id: s.id, seq: latest.seq, width: latest.width, height: latest.height, words });
    } catch { if (run === s && !closed) stop("unavailable"); }
  }
  return {
    message, tick, active: () => !!run,
    close() { closed = true; stop(); },
  };
}
