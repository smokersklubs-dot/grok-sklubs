import { masterLevel } from "../../../server/src/studioproductionsettings";
import { clipLength, levelAt, type ClipLevel } from "../../../server/src/studioclips";
import { duckGain, speechSpans } from "../../../server/src/studioducking";
import { duration, mediaUrl, type Story } from "./studioStory";

type Scheduled = { path: string; start: number; end: number; volume: number; inPoint?: number; rate?: number; pitch?: boolean; duck?: boolean; levels?: ClipLevel[] };
export function audioSchedule(story: Story, solo = "") {
  const clips: Scheduled[] = [];
  const ducked = story.ducking?.tracks ?? [];
  let start = 0;
  for (const scene of story.scenes) {
    const end = start + scene.seconds;
    if (scene.speech && (!solo || scene.speech.speaker === solo))
      clips.push({ path: scene.speech.path, start, end, volume: 1 });
    start = end;
  }
  const total = duration(story);
  if (story.audio && !story.muted && !solo && story.offset < total)
    clips.push({ path: story.audio, start: story.offset, end: total, volume: clips.length ? 0.18 : 1, ...(story.ducking && ducked.includes("music") ? { duck: true } : {}) });
  for (const c of story.clips ?? [])
    if (c.kind === "audio" && !c.off && (!solo || c.name === solo))
      clips.push({ path: c.path, start: c.start, end: c.start + clipLength(c), inPoint: c.inPoint, volume: c.volume ?? 1,
        ...(c.levels ? { levels: c.levels } : {}), ...(c.speed ? { rate: c.speed, pitch: !!c.pitch } : {}), ...(story.ducking && ducked.includes(c.id) ? { duck: true } : {}) });
  return clips;
}

export async function timelineAudio(
  bot: string,
  story: Story,
  stream: MediaStream | undefined,
  solo: string,
  failed: () => void,
  signal: AbortSignal,
) {
  const clips = audioSchedule(story, solo);
  const total = duration(story);
  const ducking = story.ducking && clips.some(c => c.duck) ? { db: story.ducking.db, spans: speechSpans(story, story.ducking.tracks) } : null;
  const context = clips.length && (stream || ducking || clips.some(c => c.levels) || story.mix?.gainDb || story.mix?.fadeIn || story.mix?.fadeOut)
    ? new AudioContext() : null;
  const destination = stream ? context?.createMediaStreamDestination() : undefined;
  const master = context?.createGain();
  if (context && master) master.connect(destination ?? context.destination);
  const players = clips.map((c) => {
    const el = new Audio(mediaUrl(bot, c.path));
    el.preload = "auto";
    // Clip speed: the browser keeps the pitch unless the clip asks for the voice to change too (the export matches).
    if (c.rate) { el.playbackRate = c.rate; el.preservesPitch = !c.pitch; }
    let gain: GainNode | undefined;
    if (context && master) {
      const src = context.createMediaElementSource(el);
      gain = context.createGain();
      gain.gain.value = c.volume;
      src.connect(gain).connect(master);
    } else el.volume = c.volume;
    return { ...c, el, gain, active: false };
  });
  let closed = false;
  function close() {
    closed = true;
    for (const p of players) {
      p.el.pause();
      p.el.removeAttribute("src");
      p.el.load();
    }
    if (context) void context.close();
  }
  try {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
    const loaded = players.map(
      ({ el }) =>
        new Promise<void>((resolve, reject) => {
          if (timeout.aborted) return reject(timeout.reason);
          if (el.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return resolve();
          function finish() {
            el.removeEventListener("loadeddata", ready);
            el.removeEventListener("error", failed);
            timeout.removeEventListener("abort", failed);
          }
          function ready() {
            finish();
            resolve();
          }
          function failed() {
            finish();
            reject(timeout.reason ?? new Error("Audio unavailable"));
          }
          el.addEventListener("loadeddata", ready, { once: true });
          el.addEventListener("error", failed, { once: true });
          timeout.addEventListener("abort", failed, { once: true });
        }),
    );
    await Promise.all([...loaded, ...(context ? [context.resume()] : [])]);
    if (context && destination && stream) {
      destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
    }
  } catch (e) {
    close();
    throw e;
  }
  return {
    close,
    tick(t: number) {
      if (master) master.gain.value = masterLevel(story.mix, total, t);
      for (const p of players) {
        if (p.gain && (p.levels || p.duck)) {
          const level = p.levels ? levelAt(p.levels, (p.inPoint ?? 0) + (t - p.start) * (p.rate ?? 1)) : 1;
          p.gain.gain.value = p.volume * level * (ducking && p.duck ? duckGain(ducking.spans, ducking.db, t) : 1);
        }
        const inside = t >= p.start && t < p.end;
        if (inside === p.active) continue;
        p.active = inside;
        if (!inside) p.el.pause();
        else {
          p.el.currentTime = (p.inPoint ?? 0) + (t - p.start) * (p.rate ?? 1);
          void p.el.play().catch(() => {
            if (!closed && p.active) failed();
          });
        }
      }
    },
  };
}
