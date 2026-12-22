/**
 * SRT and VTT text to subtitle cues (seconds). Shared by the bot's captions_import operation (studioops.ts) and the
 * editor's import button, so both read a file the same way. This module must not import anything at run time.
 */
export interface ParsedCue { start: number; end: number; text: string }
const stamp = /(?:(?<!\d)(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const seconds = (h: string | undefined, m: string, s: string, ms: string) =>
  Math.round((Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000) * 1000) / 1000;

/** Throws an Error when no cue with a timestamp is found. Tags are removed and lines joined with a space. */
export function parseSubtitleText(text: string): ParsedCue[] {
  const cues: ParsedCue[] = [];
  for (const block of text.replace(/\r/g, "").replace(/^\uFEFF/, "").split(/\n{2,}/)) {
    const lines = block.split("\n").map(l => l.trim()).filter(Boolean), at = lines.findIndex(l => stamp.test(l));
    if (at < 0) continue;
    const m = stamp.exec(lines[at])!, said = lines.slice(at + 1).join(" "), tagged = said.lastIndexOf(">") + 1; // no tag ends further
    const body = (said.slice(0, tagged).replace(/<[^>]+>/g, "") + said.slice(tagged)).trim();
    if (!body) continue;
    cues.push({ start: seconds(m[1], m[2], m[3], m[4]), end: seconds(m[5], m[6], m[7], m[8]), text: body });
  }
  if (!cues.length) throw new Error("No subtitle found: pass SRT or VTT text with timestamps like 00:00:01,000 --> 00:00:03,500.");
  return cues;
}
