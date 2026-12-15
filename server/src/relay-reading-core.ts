import { createHash, randomUUID } from "node:crypto";
import type { FrameToken, LivePicture } from "./relay-live-observation.js";
import { bindSpokenPreview, changedRegions, spokenTarget } from "./relay-scene.js";

export interface WordBox { text: string; x: number; y: number; w: number; h: number }
type Sample = { words: WordBox[]; grid?: Uint8Array };
export interface ReadingSource {
  /** All callbacks here are private to the original authenticated viewer socket. */
  owner: string;
  allowed: () => boolean;
  scope: (botId: string) => FrameToken | null;
  frame: (botId: string, scope: FrameToken) => LivePicture | null;
  read: (picture: LivePicture, signal: AbortSignal) => Promise<WordBox[] | Sample>;
  visionAvailable?: () => boolean;
  describe?: (picture: LivePicture, regions: number, signal: AbortSignal, admitted: () => boolean) => Promise<string>;
  send: (msg: Record<string, unknown>) => void;
  now: () => number;
}

const leases = new Map<string, object>();
const MAX_READERS = 2;
const MAX_MS = 90_000;
const MIN_INTERVAL = 1250;
const fingerprint = (p: LivePicture) => createHash("sha256").update(p.data).digest("base64");
type Offer = { id: string; bot: string; token: FrameToken; until: number };
type Scene = { state: "changed" | "stable"; regions: number; description?: string; target?: string };
type Vision = { abort: AbortController; busy: boolean; last: string; waiting?: { digest: string; text: string } };
type Run = Offer & {
  abort: AbortController; next: number; last: string; busy: boolean; misses: number;
  nextVision: number; pending?: Sample & { digest: string }; sample?: Sample; scene?: Scene; vision?: Vision;
  release?: () => void; clearTarget?: ReturnType<typeof setTimeout>;
};

/** One view, one reader. A second explicit permission enables the server-local model, without tools. */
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
    current?.vision?.abort.abort();
    current?.release?.();
    clearTimeout(current?.clearTarget);
    if (current && leases.get(source.owner) === current) leases.delete(source.owner);
    send(state);
  }
  function matches(s: Offer) {
    if (closed || source.now() >= s.until || !source.allowed()) return false;
    const token = source.scope(s.bot);
    return token?.session === s.token.session && token.view === s.token.view;
  }
  const available = () => !!source.describe && !!source.visionAvailable?.();
  function currentFrame(s: Run, digest: string) {
    if (s !== run || !matches(s)) return null;
    const live = source.frame(s.bot, s.token);
    return live && fingerprint(live) === digest ? live : null;
  }
  function publishScene(s: Run) {
    const frame = currentFrame(s, s.last);
    if (frame && s.scene) send("scene", { id: s.id, seq: frame.seq, scene: { ...s.scene } });
  }
  function preview(s: Run, text: string) {
    if (s !== run || !s.sample || !s.scene) return;
    try {
      // Do not save an old spoken target and publish it if these pixels later return.
      const target = text && currentFrame(s, s.last) ? spokenTarget(s.sample.words, text) : undefined;
      if (target === s.scene.target) return;
      clearTimeout(s.clearTarget);
      s.scene.target = target;
      if (!target && matches(s)) send("target-clear", { id: s.id });
      else publishScene(s);
      if (target) {
        s.clearTarget = setTimeout(() => preview(s, ""), 3000);
        s.clearTarget.unref();
      }
    } catch { stop("unavailable"); }
  }
  function disableVision(s: Run, error = false) {
    s.vision?.abort.abort();
    s.vision = undefined;
    if (s.scene) delete s.scene.description;
    send("vision", { id: s.id, enabled: false, error });
  }
  function describe(s: Run, frame: LivePicture, digest: string) {
    const vision = s.vision;
    if (!vision || !source.describe || !s.scene || s.last !== digest) return;
    if (!available()) { disableVision(s, true); return; }
    if (vision.waiting) {
      if (vision.waiting.digest === digest) {
        s.scene.description = vision.waiting.text;
        publishScene(s);
      }
      vision.waiting = undefined;
    }
    if (vision.busy || vision.last === digest || source.now() < s.nextVision) return;
    vision.busy = true;
    s.nextVision = source.now() + 3000;
    vision.last = digest;
    const valid = () => run === s && s.vision === vision && matches(s) && available();
    const admitted = () => valid() && !!currentFrame(s, digest);
    void source.describe(frame, s.scene.regions, vision.abort.signal, admitted).then(text => {
      if (!valid() || s.last !== digest || !s.scene) return;
      // The display may be between two identical five-second keepalives. Never publish against stale pixels.
      if (!currentFrame(s, digest)) { vision.waiting = { digest, text }; return; }
      s.scene.description = text;
      publishScene(s);
    }).catch(() => {
      if (run === s && s.vision === vision) disableVision(s, true);
    }).finally(() => { vision.busy = false; });
  }
  function message(m: Record<string, unknown>) {
    if (closed) return;
    if (m.op === "stop") { stop(); return; }
    try {
      if (run) {
        if (m.op !== "vision" || m.id !== run.id) return;
        if (!matches(run)) return stop("expired");
        if (m.enabled === false) return disableVision(run);
        if (m.enabled !== true || !available() || run.vision) return;
        run.vision = { abort: new AbortController(), last: "", busy: false };
        send("vision", { id: run.id, enabled: true });
        return;
      }
      if (m.op === "probe" && typeof m.bot === "string" && m.bot && m.bot.length <= 128) {
        if (source.now() < probeAt + 1000) return;
        probeAt = source.now();
        offer = undefined;
        const token = source.allowed() && source.scope(m.bot);
        if (!token || !source.frame(m.bot, token)) return;
        offer = { id: randomUUID(), bot: m.bot, token: { session: token.session, view: token.view }, until: source.now() + 120_000 };
        send("available", { id: offer.id, bot: m.bot });
      } else if (m.op === "start") {
        if (!offer || m.id !== offer.id || !matches(offer)) return stop("expired");
        if (leases.has(source.owner) || leases.size >= MAX_READERS) return stop("busy");
        const s: Run = { ...offer, until: source.now() + MAX_MS, abort: new AbortController(), next: 0, nextVision: 0, last: "", busy: false, misses: 0 };
        offer = undefined;
        leases.set(source.owner, s);
        run = s;
        s.release = bindSpokenPreview(source.owner, s.bot, text => preview(s, text));
        send("active", { id: s.id, visionAvailable: available() });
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
      if (!frame) {
        if (++s.misses >= 14) stop("expired");
        return;
      }
      s.misses = 0;
      const digest = fingerprint(frame);
      s.next = source.now() + MIN_INTERVAL;
      if (s.last === digest) {
        if (s.scene?.state === "changed") {
          s.scene.state = "stable";
          publishScene(s);
        }
        return describe(s, frame, digest);
      }
      const pending = s.pending;
      s.pending = undefined;
      s.busy = true;
      const result = pending?.digest === digest ? pending : await source.read(frame, s.abort.signal);
      if (run !== s || closed) return;
      s.busy = false;
      if (!matches(s)) return stop("expired");
      const sample = Array.isArray(result) ? { words: result } : result;
      const latest = source.frame(s.bot, s.token);
      if (!latest) { s.pending = { ...sample, digest }; return; }
      if (latest.width !== frame.width || latest.height !== frame.height || fingerprint(latest) !== digest) return;
      const regions = sample.grid ? changedRegions(s.sample?.grid, sample.grid) : 0;
      s.scene = { state: s.sample ? "changed" : "stable", regions };
      s.sample = sample;
      s.last = digest;
      send("words", { id: s.id, seq: latest.seq, width: latest.width, height: latest.height, words: sample.words, scene: { ...s.scene } });
      describe(s, latest, digest);
    } catch { if (run === s && !closed) stop("unavailable"); }
  }
  return {
    message, tick, active: () => !!run,
    close() { closed = true; stop(); },
  };
}
