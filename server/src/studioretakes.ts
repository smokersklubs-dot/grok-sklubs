/**
 * The rough-cut assistant on word timings: dead air at the start and the end, long pauses, filler words, stutters,
 * abandoned sentences and repeated takes (the last complete attempt is kept). Every proposal keeps a margin of
 * 100 ms around speech, is moved to the quietest point within ±60 ms, and carries its reason and a confidence.
 * Pauses after a question, an exclamation or a marked word are shortened to the threshold, never removed.
 * Nothing is applied here: the editor shows the proposals and the user keeps or drops each one.
 */
import type { StudioWord } from "./studiowords.js";
import { joinCuts, MIN_CUT, roughRound, type CutReason, type RoughProposal } from "./studioroughcut.js";

export const roughStrengths = ["gentle", "normal", "tight"] as const;
export type RoughStrength = (typeof roughStrengths)[number];
export const PAUSE_THRESHOLD: Record<RoughStrength, number> = { gentle: 0.8, normal: 0.4, tight: 0.25 };
export const SPEECH_MARGIN = 0.1;
export const SNAP_RANGE = 0.06;
/** Energy windows (seconds) of the loudness curve used to place each cut at a quiet point. */
export const ENERGY_STEP = 0.01;

const FILLERS = new Set(["euh", "euhh", "heu", "hum", "hmm", "hm", "uh", "um", "umm", "erm", "ah", "bah", "äh", "ähm", "eh", "ehm", "mmh"]);
const normal = (text: string) => text.toLocaleLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[\p{L}\p{N}]+/gu)?.join("") ?? "";
const finished = (text: string) => /[.!?…]["»”)]*$/u.test(text);
const asks = (text: string) => /[?!]["»”)]*$/u.test(text);

/** Edit distance between two lists of words (insert, delete, replace = 1). */
export function wordDistance(a: readonly string[], b: readonly string[]): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** 1 for the same words in the same order, 0 for nothing in common. */
export const similarity = (a: readonly string[], b: readonly string[]) =>
  !a.length || !b.length ? 0 : 1 - wordDistance(a, b) / Math.max(a.length, b.length);

const priority: CutReason[] = ["retake", "restart", "manual", "stutter", "filler", "pause", "silence"];

export interface RetakeInput {
  words: readonly StudioWord[];
  /** Length of the rush, in seconds (word times are seconds of the rush). */
  length: number;
  strength: RoughStrength;
  /** Loudness per ENERGY_STEP window (any unit): cut edges move to the quietest point nearby. */
  energy?: ArrayLike<number>;
  /** Moments of strong visual action: a silent span around them is never cut. */
  visual?: readonly number[];
  /** Spans the user marked as « to redo »: their words are proposed for removal. */
  redo?: readonly { start: number; end: number }[];
}

/** Phrases: runs of words ending at a sentence end or before a pause of 0.7 s. Indexes into the word list. */
export function phrases(words: readonly StudioWord[]): number[][] {
  const out: number[][] = [];
  let current: number[] = [];
  words.forEach((w, i) => {
    current.push(i);
    const next = words[i + 1];
    if (!next || finished(w.text) || next.start - w.end > 0.7) { out.push(current); current = []; }
  });
  return out;
}

/**
 * The words proposed for removal as repeated takes or abandoned sentences, with their reason and confidence.
 * A group is a run of phrases that start alike (or are alike); every attempt but the last complete one goes.
 */
export function retakeWords(words: readonly StudioWord[]): Map<number, { reason: CutReason; confidence: number }> {
  const marked = new Map<number, { reason: CutReason; confidence: number }>();
  // Filler words are left out of the comparison: « euh » between two attempts does not separate them.
  const all = phrases(words).map(p => p.filter(i => !FILLERS.has(normal(words[i].text))));
  const list = all.filter(p => p.length);
  const tokens = list.map(p => p.map(i => normal(words[i].text)).filter(Boolean));
  let i = 0;
  while (i < list.length) {
    const group = [i];
    let scores: number[] = [];
    for (let j = i + 1; j < list.length && j <= i + 4; j++) {
      const a = tokens[group[group.length - 1]], b = tokens[j];
      const whole = similarity(a, b), prefix = a.length >= 2 && a.length < b.length ? similarity(a, b.slice(0, a.length)) : 0;
      const best = Math.max(whole, prefix);
      if (a.length >= 2 && best >= 0.6) { group.push(j); scores.push(best); } else break;
    }
    if (group.length > 1) {
      // Keep the last complete attempt (or the last one when none ends a sentence).
      const complete = [...group].reverse().find(k => finished(words[list[k].at(-1)!].text) && tokens[k].length >= Math.max(...group.map(g => tokens[g].length)) - 1);
      const keep = complete ?? group[group.length - 1];
      group.forEach((k, n) => {
        if (k === keep) return;
        const abandoned = tokens[k].length < tokens[keep].length && !finished(words[list[k].at(-1)!].text);
        for (const index of list[k]) marked.set(index, { reason: abandoned ? "restart" : "retake", confidence: roughRound(scores[Math.max(0, n - 1)] ?? 0.6) });
      });
      i = group[group.length - 1] + 1;
      scores = [];
    } else i++;
  }
  return marked;
}

/** The proposed cuts for one rush, in order, never overlapping, and never removing every word. */
export function proposeRetakes(input: RetakeInput): RoughProposal[] {
  const { words, length, strength } = input;
  const threshold = PAUSE_THRESHOLD[strength];
  const removedWords = new Map<number, { reason: CutReason; confidence: number }>();
  words.forEach((w, i) => {
    const bare = normal(w.text);
    if (FILLERS.has(bare)) removedWords.set(i, { reason: "filler", confidence: 0.9 });
    const next = words[i + 1];
    if (next && bare && bare === normal(next.text) && next.start - w.end < 0.35 && !removedWords.has(i))
      removedWords.set(i, { reason: "stutter", confidence: 0.85 });
    if (input.redo?.some(span => w.start >= span.start - 0.001 && w.end <= span.end + 0.001)) removedWords.set(i, { reason: "manual", confidence: 1 });
  });
  if (strength !== "gentle") for (const [i, mark] of retakeWords(words)) if (!removedWords.has(i)) removedWords.set(i, mark);
  if (words.length && removedWords.size >= words.length) throw new Error("ALL_WORDS");

  const cuts: RoughProposal[] = [];
  const add = (start: number, end: number, reason: CutReason, confidence: number) => {
    start = Math.max(0, start); end = Math.min(length, end);
    if (end - start >= MIN_CUT) cuts.push({ start, end, reason, confidence });
  };
  // Removed words, joined into runs, keep a margin to the kept words around them.
  for (let i = 0; i < words.length; i++) {
    const mark = removedWords.get(i);
    if (!mark) continue;
    let j = i;
    while (removedWords.has(j + 1)) j++;
    const before = words[i - 1], after = words[j + 1];
    const start = before ? before.end + Math.min(SPEECH_MARGIN, (words[i].start - before.end) / 2) : words[i].start - SPEECH_MARGIN;
    const end = after ? after.start - Math.min(SPEECH_MARGIN, (after.start - words[j].end) / 2) : words[j].end + SPEECH_MARGIN;
    const run = Array.from({ length: j - i + 1 }, (_, k) => removedWords.get(i + k)!);
    const reason = priority.find(r => run.some(m => m.reason === r))!;
    add(i === 0 ? 0 : start, j === words.length - 1 ? length : end, reason, Math.min(...run.map(m => m.confidence)));
    i = j;
  }
  // Dead air and long pauses between the words that stay.
  const kept = words.filter((_, i) => !removedWords.has(i));
  const quiet = (start: number, end: number) => !input.visual?.some(t => t > start - 0.5 && t < end + 0.5);
  if (kept.length) {
    if (kept[0].start - SPEECH_MARGIN > MIN_CUT && quiet(0, kept[0].start)) add(0, kept[0].start - SPEECH_MARGIN, "silence", 0.95);
    const last = kept[kept.length - 1];
    if (length - last.end - SPEECH_MARGIN > MIN_CUT && quiet(last.end, length)) add(last.end + SPEECH_MARGIN, length, "silence", 0.95);
    for (let k = 1; k < kept.length; k++) {
      const a = kept[k - 1], b = kept[k], gap = b.start - a.end;
      if (gap <= threshold || !quiet(a.end, b.start)) continue;
      // After a question, an exclamation or a marked word, the pause is only shortened to the threshold.
      const leave = asks(a.text) || a.em ? threshold / 2 : SPEECH_MARGIN;
      add(a.end + leave, b.start - leave, "pause", 0.9);
    }
  }
  const snapped = input.energy ? cuts.map(cut => snapCut(cut, input.energy!, words, removedWords, length)) : cuts;
  return mergeCuts(snapped).map(c => ({ ...c, start: roughRound(c.start), end: roughRound(c.end) })).filter(c => c.end - c.start >= MIN_CUT);
}

/** Joined cuts keep the strongest reason and the lowest confidence. */
function mergeCuts(cuts: RoughProposal[]): RoughProposal[] {
  const joined = joinCuts(cuts);
  return joined.map(j => {
    const parts = cuts.filter(c => c.start < j.end && c.end > j.start);
    const reason = priority.find(r => parts.some(p => p.reason === r)) ?? j.reason;
    return { ...j, reason, confidence: Math.min(...parts.map(p => p.confidence ?? 1)) };
  });
}

/** Moves each edge of a cut to the quietest window within ±SNAP_RANGE, never into a kept word (20 ms of slack). */
function snapCut(cut: RoughProposal, energy: ArrayLike<number>, words: readonly StudioWord[], removed: ReadonlyMap<number, unknown>, length: number): RoughProposal {
  const blocked = (t: number) => words.some((w, i) => !removed.has(i) && t > w.start - 0.02 && t < w.end + 0.02);
  const best = (t: number) => {
    if (t <= 0 || t >= length) return t;
    let pick = t, level = Infinity;
    for (let d = -SNAP_RANGE; d <= SNAP_RANGE + 1e-9; d += ENERGY_STEP) {
      const at = t + d, index = Math.round(at / ENERGY_STEP);
      if (at <= 0 || at >= length || index < 0 || index >= energy.length || blocked(at)) continue;
      const value = energy[index] + Math.abs(d) * 1e-6;
      if (value < level) { level = value; pick = at; }
    }
    return pick;
  };
  const start = best(cut.start), end = best(cut.end);
  return end - start >= MIN_CUT ? { ...cut, start, end } : cut;
}

/** Loudness per ENERGY_STEP window of 16 kHz mono 16-bit samples. */
export function energyOf(pcm: Buffer, rate = 16_000): Float32Array {
  const stride = Math.round(rate * ENERGY_STEP);
  const out = new Float32Array(Math.floor(pcm.length / 2 / stride));
  for (let w = 0; w < out.length; w++) {
    let squares = 0;
    for (let s = 0; s < stride; s++) { const v = pcm.readInt16LE((w * stride + s) * 2) / 32768; squares += v * v; }
    out[w] = Math.sqrt(squares / stride);
  }
  return out;
}

/** Words the user deleted in the transcript, as cuts with the same margins as the assistant's (reason « manual »). */
export function wordCuts(words: readonly StudioWord[], removed: ReadonlySet<number>, length: number): RoughProposal[] {
  const cuts: RoughProposal[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!removed.has(i)) continue;
    let j = i;
    while (removed.has(j + 1)) j++;
    const before = words[i - 1], after = words[j + 1];
    const start = !before ? 0 : before.end + Math.min(SPEECH_MARGIN, (words[i].start - before.end) / 2);
    const end = !after ? length : after.start - Math.min(SPEECH_MARGIN, (after.start - words[j].end) / 2);
    if (end - start >= MIN_CUT) cuts.push({ start: roughRound(start), end: roughRound(end), reason: "manual", confidence: 1 });
    i = j;
  }
  return cuts;
}
