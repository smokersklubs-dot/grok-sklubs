/** Only the existing consented viewer can register a read-only speech target. No transcript cache. */
type Listener = { bot: string; preview(text: string): void };
const active = new Map<string, Listener>();
export function bindSpokenPreview(owner: string, bot: string, preview: Listener["preview"]) {
  const listener = { bot, preview };
  active.set(owner, listener);
  return () => { if (active.get(owner) === listener) active.delete(owner); };
}
export function previewSpokenTarget(owner: string, bot: string, text: string) {
  const listener = active.get(owner);
  if (listener?.bot === bot) listener.preview(text.slice(-160));
}

/** Return only text already visible on the screen. A partial can select a target but cannot authorize input. */
export function spokenTarget(words: readonly { text: string }[], text: string) {
  // The reader stops at 200 words. A later duplicate may be hidden by that limit.
  if (words.length >= 200) return undefined;
  const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const terms = normalize(text).split(/[^\p{L}\p{N}]+/u).filter(t => t.length >= 3).slice(-5);
  for (const term of terms.reverse()) {
    const matches = words.filter(w => normalize(w.text) === term);
    if (matches.length > 1) return undefined;
    if (matches.length === 1) return matches[0].text;
  }
  return undefined;
}

/** 8 × 6 tiles, each represented by 4 × 4 mean intensities. No screenshot is retained here. */
export function visualGrid(pixels: Uint8Array, width: number, height: number) {
  const bins = new Uint8Array(32 * 24);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) {
    let n = 0, sum = 0;
    for (let j = Math.floor(y * height / 24); j < (y + 1) * height / 24; j++) {
      for (let i = Math.floor(x * width / 32); i < (x + 1) * width / 32; i++) {
        sum += pixels[j * width + i]; n++;
      }
    }
    bins[y * 32 + x] = Math.round(sum / n);
  }
  return bins;
}
export function changedRegions(previous: Uint8Array | undefined, next: Uint8Array) {
  if (!previous || previous.length !== next.length) return 0;
  const tiles = new Set<number>();
  for (let i = 0; i < next.length; i++) {
    if (Math.abs(previous[i] - next[i]) >= 10) tiles.add(Math.floor(i / 128) * 8 + Math.floor(i % 32 / 4));
  }
  return tiles.size;
}
