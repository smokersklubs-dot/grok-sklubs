import { memo, useEffect, useRef, useState } from "react";
import { drawWave, FRAME_STEP, soundPeaks, videoFrame } from "../lib/studioMediaPeaks";

/**
 * What a clip shows on the timeline: the loudness curve of its sound, or a strip of frames of its video, for the part
 * of the source between `from` and `to` seconds. `width` is the clip's width on screen, so the drawing follows the zoom.
 */
export const StudioWave = memo(function StudioWave({ bot, path, from, to, width }: {
  bot: string; path: string; from: number; to: number; width: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [samples, setSamples] = useState<Float32Array | null>(null);
  useEffect(() => {
    let active = true;
    void soundPeaks(bot, path).then(s => { if (active) setSamples(s); });
    return () => { active = false; };
  }, [bot, path]);
  useEffect(() => {
    if (samples && canvas.current) drawWave(canvas.current, samples, from, to, "rgba(255, 255, 255, .62)");
  }, [samples, from, to, width]);
  if (!samples) return null;
  return <canvas ref={canvas} className="studio-wave" aria-hidden="true" />;
});

const TILE = 64;
export const StudioStrip = memo(function StudioStrip({ bot, path, from, to, width }: {
  bot: string; path: string; from: number; to: number; width: number;
}) {
  // One frame per ~64 px of clip (at most 48), each from the middle of the time it covers.
  const count = Math.max(1, Math.min(48, Math.ceil(width / TILE)));
  const step = (to - from) / count;
  const times = Array.from({ length: count }, (_, i) => Math.round((from + step * (i + 0.5)) / FRAME_STEP) * FRAME_STEP);
  const [pics, setPics] = useState<Record<number, string>>({});
  const wanted = times.join(",");
  useEffect(() => {
    let active = true;
    for (const t of new Set(times)) void videoFrame(bot, path, t).then(src => { if (active && src) setPics(p => p[t] === src ? p : { ...p, [t]: src }); });
    return () => { active = false; };
  }, [bot, path, wanted]);
  return <span className="studio-strip" aria-hidden="true">
    {times.map((t, i) => pics[t] ? <img key={i} src={pics[t]} alt="" draggable={false} /> : <i key={i} />)}
  </span>;
});
