import type { StudioCaption } from "./studiocaptions.js";
import { MAX_ROUGH_CUTS, roughRound, type RoughProposal, type RoughReview } from "./studioroughcut.js";

const SAMPLE_RATE = 16_000;
const WINDOW = .025;
const SILENCE_THRESHOLD = Math.pow(10, -42 / 20);
const FILLER = /^(?:euh+|heu+|hum+|hmm+|uh+|um+|erm+|äh+)(?:[\s,.!?…-]+(?:euh+|hum+|um+|uh+))*[\s,.!?…-]*$/iu;
const normalize = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function reviewRush(pcm: Buffer, length: number, captions: StudioCaption[]): RoughReview {
  const stride = SAMPLE_RATE * WINDOW;
  const energy: number[] = [];
  for (let offset = 0; offset + stride * 2 <= pcm.length; offset += stride * 2) {
    let squares = 0;
    for (let sample = 0; sample < stride; sample++) {
      const value = pcm.readInt16LE(offset + sample * 2) / 32768;
      squares += value * value;
    }
    energy.push(Math.sqrt(squares / stride));
  }
  const hasSound = energy.some(level => level > SILENCE_THRESHOLD * 3);
  const cuts: RoughProposal[] = [];
  let quietFrom: number | undefined;
  function add(start: number, end: number, reason: RoughProposal["reason"]) {
    start = roughRound(Math.max(.12, start));
    end = roughRound(Math.min(length - .12, end));
    if (end - start >= .179999) cuts.push({ start, end, reason });
  }

  if (hasSound) {
    for (let index = 0; index <= energy.length; index += 1) {
      const time = index * WINDOW;
      if (index < energy.length && energy[index] < SILENCE_THRESHOLD) quietFrom ??= time;
      else if (quietFrom !== undefined) {
        if (time - quietFrom >= .649999) add(quietFrom + .15, time - .15, "silence");
        quietFrom = undefined;
      }
    }
  }

  const highlights: { time: number; excerpt: string; score: number }[] = [];
  captions.forEach((cue, index) => {
    const words = normalize(cue.text);
    const duration = cue.end - cue.start;
    const next = captions[index + 1];
    if (duration <= 1.2 && FILLER.test(cue.text)) add(cue.start, cue.end, "filler");
    if (next && words.length >= 3 && words.length <= 8 && duration <= 2.4 && next.start - cue.end <= .7) {
      const following = normalize(next.text);
      if (words.every((word, i) => word === following[i])) add(cue.start, cue.end, "restart");
    }
    if (words.length >= 5) {
      const levels = energy.slice(Math.floor(cue.start / WINDOW), Math.ceil(cue.end / WINDOW));
      const average = levels.reduce((sum, level) => sum + level, 0) / Math.max(1, levels.length);
      highlights.push({ time: cue.start, excerpt: cue.text.slice(0, 110), score: new Set(words).size * (1 + average) });
    }
  });

  // Preserve a small gap between proposals so any subset remains a valid timeline.
  const ranked = cuts.sort((a, b) => Number(a.reason === "silence") - Number(b.reason === "silence")
    || (b.end - b.start) - (a.end - a.start));
  const selected: RoughProposal[] = [];
  let budget = length * .45;
  for (const cut of ranked) {
    if (selected.length >= MAX_ROUGH_CUTS) break;
    if (cut.end - cut.start > budget || selected.some(other => cut.start < other.end + .12 && other.start < cut.end + .12)) continue;
    selected.push(cut);
    budget -= cut.end - cut.start;
  }
  return {
    cuts: selected.sort((a, b) => a.start - b.start),
    highlights: highlights.sort((a, b) => b.score - a.score).slice(0, 4)
      .sort((a, b) => a.time - b.time).map(({ time, excerpt }) => ({ time, excerpt })),
  };
}
