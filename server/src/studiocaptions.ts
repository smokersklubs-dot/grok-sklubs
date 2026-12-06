export interface StudioCaption {
  start: number;
  end: number;
  text: string;
}

export const MAX_STUDIO_CAPTIONS = 240;

export function validCaptions(value: unknown, duration: number): value is StudioCaption[] | undefined {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > MAX_STUDIO_CAPTIONS) return false;
  let end = 0;
  for (const cue of value) {
    if (!cue || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) ||
      cue.start < end - 0.000001 || cue.start < 0 || cue.end <= cue.start ||
      cue.end > duration + 0.000001 || typeof cue.text !== "string" ||
      !cue.text.trim() || cue.text.length > 180) return false;
    end = cue.end;
  }
  return true;
}

/** whisper.cpp returns segment endpoints in seconds, relative to the extracted audio. */
export function captionsFromSpeech(result: unknown, duration: number): StudioCaption[] {
  const segments = (result as { segments?: unknown } | null)?.segments;
  if (!Array.isArray(segments)) throw new Error("Missing speech timestamps.");
  const cues: StudioCaption[] = [];
  let endOfPrevious = 0;
  for (const segment of segments) {
    if (typeof segment?.text !== "string" || !Number.isFinite(segment.start) || !Number.isFinite(segment.end)) continue;
    const text: string = segment.text.replace(/\s+/g, " ").trim();
    if (!text || /^\[[^\]]+\]$/.test(text)) continue;
    const start = Math.max(endOfPrevious, Math.round(segment.start * 1000) / 1000);
    const end = Math.min(duration, Math.round(segment.end * 1000) / 1000);
    if (end - start < 0.08) continue;
    if (text.length <= 90) cues.push({ start, end, text });
    else {
      const fragments = text.match(/.{1,86}(?:\s|$)|\S{1,86}/gu)?.map(part => part.trim()).filter(Boolean) ?? [text];
      let from = start;
      for (const [index, fragment] of fragments.entries()) {
        const to = index + 1 === fragments.length ? end : Math.round((start + (end - start) * (index + 1) / fragments.length) * 1000) / 1000;
        if (to > from) cues.push({ start: from, end: to, text: fragment });
        from = to;
      }
    }
    endOfPrevious = end;
  }
  if (!validCaptions(cues, duration)) throw new Error("Invalid speech timestamps.");
  return cues;
}
