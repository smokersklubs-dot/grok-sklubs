import { useMemo } from "react";
import { t as tr } from "../i18n";
import { duration, type Story } from "../lib/studioStory";
import { DUCK_DEFAULT_DB, DUCK_MAX_DB, DUCK_MIN_DB, duckGain, speechEverywhere, speechSpans } from "../../../server/src/studioducking";

/** Tracks that go down by default: the soundtrack and sounds that are not the voice of a rush. */
const defaultTracks = (story: Story) => [
  ...(story.audio ? ["music"] : []),
  ...(story.clips ?? []).filter(c => c.kind === "audio" && !/\.(mp4|mov|webm)$/i.test(c.cleanOf ?? c.path)).map(c => c.id),
];

/**
 * « Baisser la musique quand on parle »: the chosen tracks go down while someone speaks, with the amount set here,
 * and come back up after. The curve below is the volume the music will have (the same in the preview and the MP4).
 */
export function StudioDucking({ story, onChange }: { story: Story; onChange: (story: Story) => void }) {
  const sounds = (story.clips ?? []).filter(c => c.kind === "audio");
  const ducking = story.ducking;
  const total = duration(story);
  const spans = useMemo(() => ducking ? speechSpans(story, ducking.tracks) : [], [story, ducking]);
  const curve = useMemo(() => {
    if (!ducking || !total) return "";
    const points: string[] = [];
    for (let i = 0; i <= 200; i++) {
      const t = (total * i) / 200, g = duckGain(spans, ducking.db, t);
      points.push((i ? "L" : "M") + (i / 2).toFixed(1) + " " + (2 + (1 - g) * 26).toFixed(1));
    }
    return points.join(" ");
  }, [spans, ducking, total]);
  if (!story.audio && !sounds.length) return null;
  const set = (next: Story["ducking"]) => { const { ducking: _old, ...rest } = story; onChange(next ? { ...rest, ducking: next } : rest); };
  const toggle = (id: string, on: boolean) => ducking && set({ ...ducking, tracks: on ? [...ducking.tracks, id] : ducking.tracks.filter(t => t !== id) });
  return <fieldset className="studio-panel-group studio-feature">
    <legend>{tr("studio.duck.title")}</legend>
    <label className="studio-check">
      <input type="checkbox" checked={!!ducking} onChange={e => set(e.target.checked ? { db: DUCK_DEFAULT_DB, tracks: defaultTracks(story) } : undefined)} />
      {tr("studio.duck.on")}
    </label>
    {ducking && <>
      <label className="studio-slider">{tr("studio.duck.amount")}
        <span><input type="range" min={DUCK_MIN_DB} max={DUCK_MAX_DB} step={1} value={ducking.db} aria-valuetext={ducking.db + " dB"}
          onChange={e => set({ ...ducking, db: e.target.valueAsNumber })} /><output>{ducking.db} dB</output></span>
      </label>
      <div className="studio-feature-row" role="group" aria-label={tr("studio.duck.tracks")}>
        {story.audio && <label className="studio-check"><input type="checkbox" checked={ducking.tracks.includes("music")}
          onChange={e => toggle("music", e.target.checked)} />{tr("studio.duck.music")}</label>}
        {sounds.map(c => <label className="studio-check" key={c.id}><input type="checkbox" checked={ducking.tracks.includes(c.id)}
          onChange={e => toggle(c.id, e.target.checked)} />{c.name}</label>)}
      </div>
      <svg className="studio-duck-curve" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label={tr("studio.duck.curve")}><path d={curve} /></svg>
      {!spans.length && <p className="studio-picker-hint">{tr("studio.duck.noSpeech")}</p>}
      {speechEverywhere(spans, total) && <p className="studio-picker-hint">{tr("studio.duck.always")}</p>}
    </>}
  </fieldset>;
}
