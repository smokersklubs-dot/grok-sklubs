import { t as tr } from "../i18n";
import { useState } from "react";
import { duration, type Story } from "../lib/studioStory";

type Segment = { start: number; end: number; text: string; selected?: boolean };
type Lane = { key: string; label: string; tone: "picture" | "type" | "audio"; segments: Segment[] };

const clock = (s: number) => {
  const ticks = Math.round(s * 10);
  return Math.floor(ticks / 600) + ":" + String(Math.floor(ticks / 10) % 60).padStart(2, "0") + "." + ticks % 10;
};
const fileName = (path: string) => path.split("/").pop() || path;
const tickSteps = [.1, .2, .5, 1, 2, 5, 10, 15, 30, 60];

export function StudioTimeline({ story, time, activeShot, onSeek }: {
  story: Story; time: number; activeShot: number; onSeek: (time: number) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const total = duration(story);
  const percent = (s: number) => (100 * s / total) + "%";
  let start = 0;
  const shots: Segment[] = [];
  const titles: Segment[] = [];
  const voices: Segment[] = [];
  story.scenes.forEach((scene, i) => {
    const end = start + scene.seconds;
    shots.push({ start, end, selected: i === activeShot, text: scene.media ? fileName(scene.media) : tr("studio.shot") + " " + (i + 1) });
    if (scene.text) titles.push({ start, end, text: scene.text });
    if (scene.speech) voices.push({ start, end, text: scene.speech.speaker });
    start = end;
  });
  const hasVisual = story.clips?.some(clip => clip.kind === "visual");
  const isEmptyPlan = story.scenes.length === 1 && story.scenes[0].style === "capture" &&
    !story.scenes[0].media && !story.scenes[0].text && !story.scenes[0].technique && !story.scenes[0].speech;
  const lanes: Lane[] = [];
  if (!hasVisual || !isEmptyPlan)
    lanes.push({ key: "shots", label: tr("studio.timelineShots"), tone: "picture", segments: shots });
  for (const [i, clip] of (story.clips ?? []).entries()) {
    const sound = clip.kind === "audio";
    lanes.push({
      key: clip.id,
      label: sound ? "Audio" : (tr("studio.timelineMedia")),
      tone: sound ? "audio" : "picture",
      segments: [{ start: clip.start, end: clip.start + (clip.outPoint - clip.inPoint), text: clip.name || fileName(clip.path) || String(i + 1) }],
    });
  }
  if (titles.length) lanes.push({ key: "titles", label: tr("studio.titles"), tone: "type", segments: titles });
  if (story.captions?.length) lanes.push({ key: "captions", label: tr("studio.timelineCaptions"), tone: "type", segments: story.captions });
  if (story.motion) lanes.push({ key: "motion", label: tr("studio.timelineMotion"), tone: "type", segments: [{ ...story.motion, text: story.motion.title }] });
  if (voices.length) lanes.push({ key: "voice", label: tr("studio.timelineVoice"), tone: "audio", segments: voices });
  if (story.audio && story.offset < total) lanes.push({
    key: "music", label: tr("studio.timelineMusic"), tone: "audio",
    segments: [{ start: story.offset, end: total, text: story.muted ? tr("studio.timelineMuted", { name: fileName(story.audio) }) : fileName(story.audio) }],
  });
  const step = tickSteps.find(s => s >= total / (6 * zoom)) ?? 60;
  const ruler = Array.from({ length: Math.ceil(total / step) }, (_, index) => index * step);
  return <section className="studio-timeline" aria-label={tr("studio.timelineTracks")}>
    <div className="studio-timeline-head">
      <h3>{tr("studio.timelineTitle")}</h3>
      <span className="studio-timeline-clock">{clock(time)} / {clock(total)}</span>
      <label>{tr("studio.timelineZoom")}
        <select value={zoom} onChange={event => setZoom(Number(event.target.value))}>
          {[1, 2, 4].map(value => <option key={value} value={value}>{value}×</option>)}
        </select>
      </label>
    </div>
    <div className="studio-timeline-scroll">
      <div className="studio-timeline-grid">
        <div className="studio-lane-labels" aria-hidden="true">
          <span />
          {lanes.map(lane => <span key={lane.key}>{lane.label}</span>)}
        </div>
        <div className="studio-timeline-content" style={{ width: (100 * zoom) + "%" }}>
          <div className="studio-ruler">
            {ruler.map(s => <button key={s} type="button" style={{ left: percent(s) }}
              aria-label={tr("studio.timelineSeek", { time: clock(s) })} onClick={() => onSeek(s)}>{clock(s)}</button>)}
          </div>
          {lanes.map(lane => <div key={lane.key} className={"studio-lane studio-lane-" + lane.tone}
            role="group" aria-label={lane.label} style={{ backgroundSize: percent(step) + " 100%" }}>
            {lane.segments.map((seg, i) => <button key={i} type="button"
              aria-current={seg.selected ? "step" : undefined}
              aria-label={seg.text + " · " + clock(seg.start)} title={seg.text}
              style={{ left: percent(seg.start), width: percent(seg.end - seg.start) }}
              onClick={() => onSeek(seg.start)}>{seg.text}</button>)}
          </div>)}
          <div className="studio-playhead" aria-hidden="true" style={{ left: percent(time) }} />
        </div>
      </div>
    </div>
  </section>;
}
