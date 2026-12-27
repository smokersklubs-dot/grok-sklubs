import { useRef, useState } from "react";
import { t as tr } from "../i18n";
import { duration, type Story } from "../lib/studioStory";
import { addCameraMoves, checkFrames, checkMontage, type QualityProblem } from "../lib/studioQuality";
import type { PlayerControl } from "./StudioPlayback";

const format = (t: number) => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");

/**
 * « Vérifier avant d'exporter »: plain-word cards for what could go wrong once posted (a black picture, a caption
 * under the platform's buttons, a silent gap, an empty first second, a slideshow look, a film too long), each with
 * « Voir ce moment » and, when the studio can do it alone, a fix. Export stays possible: these are warnings.
 */
export function StudioQualityCheck({ story, player, editable, onSeek, onChange }: {
  story: Story; player: { current: PlayerControl | null }; editable: boolean;
  onSeek: (time: number) => void; onChange: (story: Story) => void;
}) {
  const [problems, setProblems] = useState<QualityProblem[] | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  async function run() {
    const found = checkMontage(story);
    setProblems(found);
    const probe = player.current?.probe;
    if (!probe) return;
    const total = duration(story), step = Math.max(0.25, total / 400);
    const times = Array.from({ length: Math.floor(total / step) }, (_, i) => Math.round(i * step * 1000) / 1000);
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    try {
      const samples = await probe(times, done => setProgress(Math.round((done / Math.max(1, times.length)) * 100)), controller.signal);
      if (!controller.signal.aborted) setProblems([...checkFrames(samples), ...found].sort((a, b) => a.time - b.time));
    } finally { setProgress(null); }
  }
  const fix = (p: QualityProblem) => {
    if (p.fix === "cameraMoves") onChange(addCameraMoves(story));
    if (p.fix === "animatedCaptions" && story.words?.length)
      onChange({ ...story, wordStyle: story.wordStyle ?? { look: "highlight", perLine: 3, place: "middle", ink: "#ffffff", accent: "#ffd23f" } });
    if (p.fix === "platform") onChange({ ...story, platform: story.aspect === "wide" ? "youtube" : story.aspect === "square" ? "square" : story.aspect === "portrait" ? "portrait" : "tiktok" });
    setProblems(list => list?.filter(x => x !== p) ?? null);
  };
  return <section className="studio-panel-group studio-quality" aria-label={tr("studio.quality.title")}>
    <span className="studio-picker-label">{tr("studio.quality.title")}</span>
    <div className="studio-feature-row">
      <button type="button" className="btn btn-small" disabled={progress !== null} onClick={() => void run()}>
        {progress !== null ? tr("studio.quality.running", { percent: progress }) : tr("studio.quality.run")}</button>
    </div>
    {problems && !problems.length && <p className="studio-quality-ok" role="status">{tr("studio.quality.clean")}</p>}
    {!!problems?.length && <ul className="studio-quality-list">
      {problems.map((p, i) => <li key={p.kind + i} data-severity={p.severity}>
        <span>{tr(`studio.quality.${p.kind}`, { score: p.score ?? 0 })}</span>
        <div className="studio-feature-row">
          {p.kind !== "loudness" && p.kind !== "slideshow" && <button type="button" className="btn btn-small" onClick={() => onSeek(p.time)}>
            {tr("studio.quality.goTo", { time: format(p.time) })}</button>}
          {p.fix && editable && <button type="button" className="btn btn-small btn-primary" onClick={() => fix(p)}>{tr(`studio.quality.fix.${p.fix}`)}</button>}
        </div>
      </li>)}
    </ul>}
  </section>;
}
