/** Wire-only box in pixels of the visible frame. */
export interface WordBox { text: string; x: number; y: number; w: number; h: number }

export interface Reading {
  state: "available" | "active" | "busy" | "expired" | "unavailable";
  id: string;
  boxes?: WordBox[];
  scene?: { state: "changed" | "stable"; regions: number; description?: string; target?: string };
  vision?: boolean;
  visionAvailable?: boolean;
  visionError?: boolean;
}

const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

interface Caption { id: number; role: string; text: string }
interface SpeechCall { status: string; botId: string; muted: boolean; pipeline?: string; lines: readonly Caption[] }

/** A server may send both the partial and final captions after it reports the end of speech. */
export function readingCaption(call: SpeechCall | null, botId: string) {
  if (!call || call.botId !== botId || call.status !== "live" || call.pipeline !== "server" || call.muted) return null;
  for (let i = call.lines.length - 1; i >= 0; i--) {
    if (call.lines[i].role === "user") return call.lines[i];
  }
  return null;
}

/** A partial utterance can highlight text in this viewer. It is never a click or an approval. */
export function matchedWords(words: WordBox[], typed: string, partial: string): WordBox[] {
  const needle = normalize(typed.slice(0, 100));
  if (needle) {
    const terms = new Set(needle.split(" "));
    return words.filter(w => {
      const term = normalize(w.text);
      return term && (terms.has(term) || (terms.size === 1 && term.includes(needle)));
    }).slice(0, 24);
  }
  const terms = new Set(normalize(partial.slice(-160)).split(" ").filter(t => t.length >= 3).slice(-5));
  return words.filter(w => terms.has(normalize(w.text))).slice(0, 12);
}

/** Viewer-local, opt-in. No filter or utterance on the viewer socket. Server voice calls can preview matched screen words. */
export function readingClient(bot: string, send: (msg: Record<string, unknown>) => void, update: (value: Reading | null) => void) {
  let picture = "", seq = 0, lastProbe = -Infinity, token = "", active = false;
  let last: Reading | null = null, pending: { seq: number; boxes?: WordBox[]; scene?: Reading["scene"] } | null = null;
  function show(value: Reading | null) { last = value; update(value); }
  function stop() {
    if (active || token) send({ type: "reading", op: "stop" });
    active = false; token = ""; pending = null; lastProbe = -Infinity; show(null);
  }
  return {
    stop,
    reset() { stop(); picture = ""; seq = 0; },
    toggle() {
      if (active) { stop(); return; }
      if (token && last?.state === "available") send({ type: "reading", op: "start", id: token });
    },
    toggleVision() {
      if (active && token && last?.visionAvailable) send({ type: "reading", op: "vision", id: token, enabled: !last.vision });
    },
    displayed(id: number, url: string, now: number) {
      if (!bot || !id || id <= seq) return;
      if (picture !== url && last && (last.boxes || last.scene)) show({ ...last, boxes: undefined, scene: undefined });
      picture = url; seq = id;
      if (pending && pending.seq <= seq) {
        if (active && last && pending.seq === seq) show({ ...last, boxes: pending.boxes ?? last.boxes, scene: pending.scene });
        pending = null;
      }
      if (!active && now - lastProbe > (token ? 60_000 : 5000)) {
        lastProbe = now; send({ type: "reading", op: "probe", bot });
      }
    },
    receive(m: Record<string, unknown>) {
      if (!bot || !picture) return;
      if (m.state === "available" && m.bot === bot && typeof m.id === "string" && !active) {
        token = m.id; show({ state: "available", id: token });
      } else if (m.state === "active" && token && m.id === token) {
        active = true; show({ state: "active", id: token, visionAvailable: m.visionAvailable === true });
      } else if (m.state === "target-clear" && active && last && token && m.id === token) {
        if (pending?.scene) pending.scene.target = undefined;
        if (last.scene) show({ ...last, scene: { ...last.scene, target: undefined } });
      } else if (m.state === "vision" && active && last?.visionAvailable && m.id === token) {
        const enabled = m.enabled === true;
        if (!enabled && pending?.scene) pending.scene.description = undefined;
        show({ ...last, vision: enabled, visionError: m.error === true,
          scene: last.scene && !enabled ? { ...last.scene, description: undefined } : last.scene });
      } else if ((m.state === "words" || m.state === "scene") && active && last && token && m.id === token &&
                 typeof m.seq === "number" && Number.isSafeInteger(m.seq) && m.seq >= seq) {
        if (m.state === "words" && !Array.isArray(m.words)) return;
        const boxes = Array.isArray(m.words) ? m.words.slice(0, 200) : undefined;
        const info = m.scene as Record<string, unknown> | undefined;
        const scene: Reading["scene"] = info && (info.state === "changed" || info.state === "stable") ? {
          state: info.state, regions: typeof info.regions === "number" ? Math.max(0, Math.min(48, info.regions)) : 0,
          description: last.vision && typeof info.description === "string" ? info.description.slice(0, 240) : undefined,
          target: typeof info.target === "string" ? info.target.slice(0, 64) : undefined,
        } : undefined;
        if (m.seq === seq) show({ ...last, boxes: boxes ?? last.boxes, scene });
        else if (!pending || m.seq >= pending.seq) pending = { seq: m.seq, boxes: boxes ?? (pending?.seq === m.seq ? pending.boxes : undefined), scene };
      } else if (m.state === "busy" || m.state === "unavailable" || m.state === "expired" || m.state === "off") {
        token = ""; active = false; pending = null;
        show(m.state === "off" ? null : { state: m.state, id: "" });
      }
    },
  };
}
