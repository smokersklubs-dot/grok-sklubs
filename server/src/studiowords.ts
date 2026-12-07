/**
 * Word timings of a montage (from the speech recogniser) and the settings of its word-by-word animated captions.
 * Times are seconds of the film. The same grouping into lines runs in the preview, the export (headless browser)
 * and the server's checks, so a line breaks at the same word everywhere.
 *
 * This module must not import anything at run time (the export runs it in a headless browser).
 */
export interface StudioWord {
  start: number;
  end: number;
  text: string;
  /** A new caption line starts at this word (the user split the line here). */
  br?: true;
  /** The user marked this word as important (automatic zooms and emoji favour it). */
  em?: true;
}

export const studioWordLooks = ["highlight", "pop", "karaoke", "box", "single", "typewriter"] as const;
export type StudioWordLook = (typeof studioWordLooks)[number];
export const studioWordPlaces = ["top", "middle", "bottom"] as const;
export interface StudioWordStyle {
  look: StudioWordLook;
  /** Words per line, 1 to 4. */
  perLine: number;
  /** Where the line sits: a named place, or the height of its centre (0–1) after a drag. */
  place: (typeof studioWordPlaces)[number] | number;
  /** Main colour and colour of the active word (#rrggbb). */
  ink: string;
  accent: string;
  caps?: true;
  emoji?: true;
}

export const MAX_WORDS = 3000;
export const MIN_WORD_SECONDS = 0.08;
/** A caption line never runs over a pause longer than this. */
export const LINE_PAUSE = 0.5;
const hex = /^#[0-9a-f]{6}$/i;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function validWords(value: unknown, duration: number): value is StudioWord[] | undefined {
  if (value === undefined) return true;
  if (!Array.isArray(value) || !value.length || value.length > MAX_WORDS) return false;
  let end = 0;
  for (const w of value) {
    if (!w || typeof w !== "object" || !finite(w.start) || !finite(w.end) || w.start < 0 || w.start < end - 0.000001 ||
      w.end <= w.start || w.end > duration + 0.000001 || typeof w.text !== "string" || !w.text.trim() || w.text.length > 40 ||
      (w.br !== undefined && w.br !== true) || (w.em !== undefined && w.em !== true)) return false;
    end = w.end;
  }
  return true;
}

export function validWordStyle(value: unknown): value is StudioWordStyle | undefined {
  if (value === undefined) return true;
  const s = value as StudioWordStyle;
  return !!s && typeof s === "object" && studioWordLooks.includes(s.look) && Number.isInteger(s.perLine) && s.perLine >= 1 &&
    s.perLine <= 4 && (studioWordPlaces.includes(s.place as "top") || (finite(s.place) && s.place >= 0.05 && s.place <= 0.95)) &&
    typeof s.ink === "string" && hex.test(s.ink) && typeof s.accent === "string" && hex.test(s.accent) &&
    (s.caps === undefined || s.caps === true) && (s.emoji === undefined || s.emoji === true);
}

/** Only the fields that are set, in a fixed order. */
export const cleanWords = (words: StudioWord[]): StudioWord[] => words.map(w => ({
  start: w.start, end: w.end, text: w.text.trim(), ...(w.br ? { br: true as const } : {}), ...(w.em ? { em: true as const } : {}),
}));
export const cleanWordStyle = (s: StudioWordStyle): StudioWordStyle => ({
  look: s.look, perLine: s.perLine, place: s.place, ink: s.ink.toLowerCase(), accent: s.accent.toLowerCase(),
  ...(s.caps ? { caps: true as const } : {}), ...(s.emoji ? { emoji: true as const } : {}),
});

const round = (n: number) => Math.round(n * 1000) / 1000;
const ends = (text: string) => /[.!?…。！？]["»”)]*$/u.test(text);

/**
 * Words from the recogniser's timed segments (one word per segment when asked so; a longer segment is shared
 * between its words by their length). Punctuation alone joins the word before. Each word lasts at least 80 ms.
 */
export function wordsFromSpeech(result: unknown, duration: number): StudioWord[] {
  const segments = (result as { segments?: unknown } | null)?.segments;
  if (!Array.isArray(segments)) return [];
  const words: StudioWord[] = [];
  for (const segment of segments) {
    if (typeof segment?.text !== "string" || !finite(segment.start) || !finite(segment.end)) continue;
    const text = segment.text.replace(/\s+/g, " ").trim();
    if (!text || /^\[[^\]]*\]$/.test(text) || /^\([^)]*\)$/.test(text)) continue;
    const parts = text.split(" ").filter(Boolean);
    const letters = parts.reduce((n: number, p: string) => n + p.length, 0);
    let at = Math.max(0, segment.start);
    const span = Math.max(0, Math.min(duration, segment.end) - at);
    for (const part of parts) {
      const length = span * part.length / letters;
      if (/^[\p{P}\p{S}]+$/u.test(part) && words.length) words[words.length - 1].text = (words[words.length - 1].text + part).slice(0, 40);
      else words.push({ start: at, end: at + length, text: part.slice(0, 40) });
      at += length;
    }
  }
  // Ordered, never overlapping, at least MIN_WORD_SECONDS each when there is room, inside the film.
  const out: StudioWord[] = [];
  for (const [i, w] of words.entries()) {
    const start = round(Math.max(w.start, out.at(-1)?.end ?? 0));
    const room = Math.min(duration, words[i + 1]?.start ?? duration);
    const end = round(Math.min(duration, Math.max(w.end, Math.min(start + MIN_WORD_SECONDS, Math.max(room, start + 0.001)))));
    if (end > start && start < duration) out.push({ start, end, text: w.text });
  }
  return out.slice(0, MAX_WORDS);
}

/**
 * The caption lines: up to `perLine` words each, a new line after the end of a sentence, before a pause longer
 * than LINE_PAUSE, and at a word the user marked as a line start. Returns indexes into `words`.
 */
export function captionLines(words: readonly StudioWord[], perLine: number): number[][] {
  const lines: number[][] = [];
  let line: number[] = [];
  words.forEach((w, i) => {
    const previous = words[i - 1];
    if (line.length && (line.length >= perLine || w.br || (previous && (ends(previous.text) || w.start - previous.end > LINE_PAUSE)))) {
      lines.push(line);
      line = [];
    }
    line.push(i);
  });
  if (line.length) lines.push(line);
  return lines;
}

/** Classic subtitles (one cue per sentence or ~40 characters) made from the words. */
export function captionsFromWords(words: readonly StudioWord[]) {
  const cues: { start: number; end: number; text: string }[] = [];
  let group: StudioWord[] = [];
  const close = () => {
    if (group.length) cues.push({ start: group[0].start, end: group.at(-1)!.end, text: group.map(w => w.text).join(" ").slice(0, 180) });
    group = [];
  };
  for (const w of words) {
    const last = group.at(-1);
    if (last && (ends(last.text) || w.start - last.end > LINE_PAUSE || group.map(g => g.text).join(" ").length + w.text.length > 42)) close();
    group.push(w);
  }
  close();
  return cues;
}

/** Approximate words for a project made before word timings: each subtitle shared between its words by length. */
export function wordsFromCaptions(captions: readonly { start: number; end: number; text: string }[]): StudioWord[] {
  const words: StudioWord[] = [];
  for (const cue of captions) {
    const parts = cue.text.split(/\s+/).filter(Boolean);
    const letters = parts.reduce((n, p) => n + p.length + 1, 0);
    let at = cue.start;
    for (const part of parts) {
      const end = at + (cue.end - cue.start) * (part.length + 1) / letters;
      words.push({ start: round(at), end: round(end), text: part.slice(0, 40) });
      at = end;
    }
  }
  return words.filter((w, i) => w.end > w.start && (i === 0 || w.start >= words[i - 1].end)).slice(0, MAX_WORDS);
}

/** Moves word timings with an edit of the film: `map` gives the new time of a film instant, or null if it is cut. */
export function remapWords(words: readonly StudioWord[] | undefined, map: (t: number) => number | null): StudioWord[] | undefined {
  if (!words) return undefined;
  const out: StudioWord[] = [];
  for (const w of words) {
    const start = map(w.start), end = map(w.end);
    if (start === null || end === null || end - start < 0.02) continue;
    const s = round(Math.max(start, out.at(-1)?.end ?? 0)), e = round(end);
    if (e > s) out.push({ ...w, start: s, end: e });
  }
  return out.length ? out : undefined;
}

/**
 * A few common keywords and their emoji (French and English), placed after the word when « emoji » is on.
 * The pictures come from the system emoji font (Noto Color Emoji on the Linux desktop, SIL OFL).
 */
const emojiWords: [RegExp, string][] = [
  [/^(?:argent|money|euros?|dollars?|€|\$)$/i, "💰"], [/^(?:feu|fire|incroyable|amazing|énorme|huge)$/i, "🔥"],
  [/^(?:amour|love|aime|adore)$/i, "❤️"], [/^(?:idée|idea|astuce|tip)$/i, "💡"], [/^(?:temps|time|minutes?|heures?|hours?)$/i, "⏱️"],
  [/^(?:attention|warning|danger|stop)$/i, "⚠️"], [/^(?:merci|thanks|bravo|top)$/i, "🙌"], [/^(?:rire|drôle|funny|lol)$/i, "😂"],
  [/^(?:objectif|goal|but|cible)$/i, "🎯"], [/^(?:croissance|grow|growth|hausse|plus)$/i, "📈"], [/^(?:secret|secrets)$/i, "🤫"],
  [/^(?:question|pourquoi|why|comment|how)$/i, "🤔"], [/^(?:rapide|vite|fast|quick)$/i, "⚡"], [/^(?:nouveau|new|nouvelle)$/i, "✨"],
];
export function emojiFor(word: string): string {
  const bare = word.replace(/^[\p{P}\p{S}]+|[\p{P}]+$/gu, "");
  for (const [re, emoji] of emojiWords) if (re.test(bare)) return emoji;
  return "";
}
