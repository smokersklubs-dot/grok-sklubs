/** Opt-in, local diagnostics. No audio, text, account identifier or network export is collected. */
export type VoiceEvent = "call-started" | "vad-start-received" | "vad-end-received" | "transcript-final-received"
  | "chunk-received" | "chunk-scheduled" | "chunk-ended" | "chunk-decode-error"
  | "barge-in-requested" | "barge-in-confirmed" | "playback-stopped" | "call-closed";
export interface VoiceTraceEntry {
  event: VoiceEvent;
  atMs: number;
  audioId?: number;
  /** Scheduled time in the AudioContext, NOT proof of sound heard through a physical speaker. */
  startsInMs?: number;
}

export function createVoiceDiagnostics(now: () => number = () => performance.now(), limit = 4096) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Invalid trace limit");
  let enabled = false;
  let origin = 0;
  let entries: VoiceTraceEntry[] = [];
  let dropped = 0;
  return {
    enable(value: boolean) { enabled = value; origin = now(); entries = []; dropped = 0; },
    record(event: VoiceEvent, fields: Pick<VoiceTraceEntry, "audioId" | "startsInMs"> = {}) {
      if (!enabled) return;
      if (entries.length >= limit) { entries.shift(); dropped++; }
      // Explicit fields keep accidental text/audio objects out of the trace.
      entries.push({ event, atMs: now() - origin, ...(fields.audioId === undefined ? {} : { audioId: fields.audioId }),
        ...(fields.startsInMs === undefined ? {} : { startsInMs: fields.startsInMs }) });
    },
    snapshot() { return { enabled, dropped, events: entries.map((entry) => ({ ...entry })) }; },
  };
}

const diagnostics = createVoiceDiagnostics();
/** Enable before a qualification call; importing this module does not activate collection. */
export const enableVoiceDiagnostics = (on = true): void => diagnostics.enable(on);
export const getVoiceDiagnostics = () => diagnostics.snapshot();
export const voiceMark = diagnostics.record;
