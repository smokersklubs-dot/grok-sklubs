import { useEffect, useState } from "react";
import { t as tr } from "../i18n";
import { api, enc, errText } from "../api";
import type { FileEntry } from "../types";
import type { Story } from "../lib/studioStory";
import { jobActive, useStudioJob } from "../lib/studioJobs";
import { paceableScenes, paceScenes, paceVariants, type PaceVariant, type StudioPace } from "../../../server/src/studiopacing";
import { StudioJobProgress } from "./StudioJobProgress";
import "./StudioPacing.css";

const n1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString(document.documentElement.lang || "fr");

/**
 * « Partir d'une vidéo de référence » (F12, server/src/studiopacing.ts): the owner picks a video of the bot's
 * library; the studio measures its rhythm in the background (shot lengths, cuts, text changes, tempo) and shows it as
 * numbers and a strip of shots. Three proposals give the film's own still shots that rhythm (same, calmer, livelier),
 * or the numbers are kept as a guide for the bot. Nothing of the video itself is kept or copied.
 */
export function StudioPacing({ bot, story, editable, onChange }: { bot: string; story: Story; editable: boolean; onChange: (story: Story) => void }) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [media, setMedia] = useState("");
  const [fresh, setFresh] = useState<StudioPace | null>(null);
  const [error, setError] = useState("");
  const job = useStudioJob<{ pace: StudioPace }>(bot, "pacing", undefined, j => {
    if (!j.result?.pace) return false;
    setFresh(j.result.pace);
    return true;
  });
  useEffect(() => {
    if (!open || !bot) return;
    const request = new AbortController();
    api<{ entries: FileEntry[] }>("GET", "/bots/" + enc(bot) + "/files?path=uploads", undefined, request.signal)
      .then(r => { if (!request.signal.aborted) setFiles((Array.isArray(r?.entries) ? r.entries : []).filter(f => !f.dir && /\.(mp4|mov|webm)$/i.test(f.name) && !/^stock-/i.test(f.name)).sort((a, b) => b.modifiedAt - a.modifiedAt)); })
      .catch(e => { if (!request.signal.aborted) setError(errText(e)); });
    return () => request.abort();
  }, [bot, open]);
  const read = async () => {
    setError(""); setFresh(null);
    try { await job.start(`/bots/${enc(bot)}/studio-pacing`, { media }); } catch (e) { setError(errText(e)); }
  };
  const pace = fresh ?? story.pace ?? null;
  const free = paceableScenes(story.scenes).length;
  const keepUntil = Math.max(0, ...(story.words ?? []).map(w => w.end), ...(story.captions ?? []).map(c => c.end));
  const apply = (variant: PaceVariant) => {
    if (!pace) return;
    const next = paceScenes(story, pace, variant, keepUntil);
    if (next) { onChange(next); setFresh(null); }
  };
  const total = pace ? pace.rhythm.reduce((a, b) => a + b, 0) : 0;
  return <details className="studio-panel-group studio-pacing" open={open || !!fresh || undefined} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{tr("studio.pacing.title")}</summary>
    <p className="studio-picker-hint">{tr("studio.pacing.hint")}</p>
    {editable && <div className="studio-pacing-pick">
      {files && !files.length && <p className="studio-picker-hint">{tr("studio.pacing.noVideo")}</p>}
      {files && files.length > 0 && <label className="studio-picker-label">{tr("studio.pacing.choose")}
        <select className="input" value={media} onChange={e => setMedia(e.target.value)}>
          <option value="">{tr("studio.pacing.pick")}</option>
          {files.map(f => <option key={f.name} value={"uploads/" + f.name}>{f.name}</option>)}
        </select>
      </label>}
      <button type="button" className="btn btn-small btn-primary" disabled={!media || jobActive(job.job)} onClick={() => void read()}>{tr("studio.pacing.read")}</button>
    </div>}
    {job.job && <StudioJobProgress compact job={job.job} title={tr("studio.pacing.reading")}
      onCancel={jobActive(job.job) ? () => void job.cancel() : undefined} onRetry={job.job.state === "failed" && media ? () => void read() : undefined}
      onDismiss={jobActive(job.job) ? undefined : job.forget} />}
    {(error || job.error) && <p className="studio-pacing-error" role="alert">{error || job.error}</p>}
    {pace && <div className="studio-pacing-card">
      <p className="studio-picker-label">{tr(fresh ? "studio.pacing.measured" : "studio.pacing.kept")}</p>
      <div className="studio-pacing-strip" role="img" aria-label={tr("studio.pacing.strip", { count: pace.shots })}>
        {pace.rhythm.map((x, i) => <span key={i} style={{ flexGrow: x / total }} />)}
      </div>
      <ul className="studio-pacing-facts">
        <li>{tr("studio.pacing.shots", { count: pace.shots, seconds: n1(pace.seconds), avg: n1(pace.avgShot) })}</li>
        <li>{tr("studio.pacing.hook", { seconds: n1(pace.hookShot), end: n1(pace.ctaShot) })}</li>
        <li>{pace.textPerMin > 0 ? tr("studio.pacing.text", { seconds: n1(60 / pace.textPerMin) }) : tr("studio.pacing.noText")}</li>
        {pace.bpm !== undefined && <li>{tr("studio.pacing.tempo", { bpm: pace.bpm, share: Math.round((pace.onBeat ?? 0) * 100) })}</li>}
        {pace.voiceShare !== undefined && <li>{tr("studio.pacing.voice", { share: Math.round(pace.voiceShare * 100) })}</li>}
      </ul>
      <p className="studio-picker-hint">{tr("studio.pacing.only")}</p>
      {editable && <>
        <ul className="studio-pacing-ideas">
          {paceVariants.map(v => <li key={v.id}>
            <p><b>{tr(`studio.pacing.${v.id}` as Parameters<typeof tr>[0])}</b>{" "}
              <small>{tr("studio.pacing.idea", { hook: n1(Math.max(0.5, pace.hookShot * v.factor)), body: n1(Math.max(0.5, pace.bodyShot * v.factor)) })}</small></p>
            <button type="button" className="btn btn-small" disabled={free < 2} onClick={() => apply(v.id)}>{tr("studio.pacing.apply")}</button>
          </li>)}
        </ul>
        {free < 2 && <p className="studio-picker-hint">{tr("studio.pacing.videoFilm")}</p>}
        <div className="studio-actions">
          {fresh && <button type="button" className="btn btn-small" onClick={() => { onChange({ ...story, pace: fresh }); setFresh(null); }}>{tr("studio.pacing.keep")}</button>}
          {!fresh && story.pace && <button type="button" className="btn btn-small" onClick={() => { const { pace: _p, ...rest } = story; onChange(rest as Story); }}>{tr("studio.pacing.forget")}</button>}
        </div>
      </>}
    </div>}
  </details>;
}
