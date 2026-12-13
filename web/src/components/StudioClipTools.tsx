import { useEffect, useRef, useState } from "react";
import { StudioUnavailable } from "./StudioUnavailable";
import { t as tr } from "../i18n";
import { mediaUrl, type Story, type Visual } from "../lib/studioStory";
import { setClipSpeed, snapSpeed, SPEED_PRESETS } from "../lib/studioSpeed";
import { punchIns, zoomAt } from "../lib/studioClipZoom";
import { clipLength, sourceAt, studioCleanLevels, studioZoomEases, MAX_ZOOM_KEYS, type StudioCleanLevel, type StudioClip, type StudioZoomKey } from "../../../server/src/studioclips";
import { StudioPresetPicker } from "./StudioPresetPicker";
import { ErrorNote } from "./ui";
import { errText } from "../api";
import { jobActive, useStudioJob } from "../lib/studioJobs";
import { StudioLevels } from "./StudioLevels";
import { StudioComposite } from "./StudioComposite";
import { StudioJobProgress } from "./StudioJobProgress";

const round = (n: number) => Math.round(n * 1000) / 1000;
const speedLabels = SPEED_PRESETS.map(String) as readonly string[];

/**
 * Tools of the selected layer: its speed (×0.25 to ×4, the voice keeps its pitch unless asked), its zooms (a zoom at
 * the playhead, or automatic punch-ins on emphasised words) and, for a sound, voice cleaning with a before/after.
 */
export function StudioClipTools({ bot, story, clip, time, source, onChange, onSeek }: {
  source: () => Visual | undefined;
  bot: string; story: Story; clip: StudioClip; time: number;
  onChange: (story: Story, tag?: string) => void; onSeek: (time: number) => void; onBusy: (busy: boolean) => void;
}) {
  const [keepLength, setKeepLength] = useState(false);
  const [error, setError] = useState("");
  const speed = clip.speed ?? 1;
  const inside = time >= clip.start - 1e-6 && time <= clip.start + clipLength(clip) + 1e-6;
  const changeSpeed = (value: number, pitch = !!clip.pitch) => {
    const next = setClipSpeed(story, clip.id, value, { keepLength, pitch });
    if (next) { setError(""); onChange(next, "speed:" + clip.id); } else setError(tr("studio.speed.noRoom"));
  };
  const setClip = (patch: Partial<StudioClip>, tag: string) => onChange({ ...story, clips: story.clips!.map(c => {
    if (c.id !== clip.id) return c;
    const next = { ...c, ...patch };
    for (const key of Object.keys(patch) as (keyof StudioClip)[]) if (next[key] === undefined) delete next[key];
    return next;
  }) }, tag);
  // Zooms (pictures only): the step at the playhead.
  const at = round(Math.max(clip.inPoint, Math.min(clip.outPoint, sourceAt(clip, time))));
  const zooms = clip.zoom ?? [];
  const here = zooms.find(k => Math.abs(k.t - at) < 0.02);
  const shown = zooms.length ? zoomAt(zooms, at) : { scale: 1, x: 0.5, y: 0.5 };
  const setZoom = (key: StudioZoomKey) => {
    const list = here ? zooms.map(k => k === here ? { ...here, ...key, t: here.t } : k) : [...zooms, key].sort((a, b) => a.t - b.t);
    if (list.length <= MAX_ZOOM_KEYS) setClip({ zoom: list }, "zoom:" + clip.id + ":" + (here?.t ?? at));
  };
  const autoZoom = () => {
    const words = story.words ?? [];
    const keys = punchIns(words, t => t >= clip.start && t < clip.start + clipLength(clip) ? round(sourceAt(clip, t)) : null);
    if (keys.length) { setError(""); setClip({ zoom: keys }, ""); } else setError(tr("studio.zoom.noWords"));
  };
  return <div className="studio-feature">
    {clip.kind === "audio" && <StudioLevels clip={clip} at={at} inside={inside} setClip={setClip} onSeek={onSeek} />}
    {clip.kind === "visual" && <StudioComposite clip={clip} setClip={setClip} source={source} inside={inside} />}
    <fieldset className="studio-panel-group studio-feature">
      <legend>{tr("studio.speed.title")}</legend>
      <StudioPresetPicker group="speed" label={tr("studio.speed.presets")} value={speedLabels.includes(String(speed)) ? String(speed) : undefined}
        options={speedLabels} labelOf={id => "×" + id.replace(".", ",")} onChange={v => v && changeSpeed(Number(v))} />
      <StudioUnavailable id="speed-curve" />
      <label className="studio-slider">{tr("studio.speed.slider")}
        <span><input type="range" min={0.25} max={4} step={0.05} value={speed} aria-valuetext={"×" + speed}
          onChange={e => changeSpeed(snapSpeed(e.target.valueAsNumber))} /><output>×{speed}</output></span>
      </label>
      <div className="studio-feature-row">
        <label className="studio-check"><input type="checkbox" checked={keepLength} onChange={e => setKeepLength(e.target.checked)} />{tr("studio.speed.keepLength")}</label>
        {speed !== 1 && <label className="studio-check"><input type="checkbox" checked={!!clip.pitch}
          onChange={e => changeSpeed(speed, e.target.checked)} />{tr("studio.speed.pitch")}</label>}
      </div>
      {speed > 2 && (story.words?.length || clip.kind === "audio") && <p className="studio-picker-hint">{tr("studio.speed.fastHint")}</p>}
    </fieldset>
    {clip.kind === "visual" && <fieldset className="studio-panel-group studio-feature">
      <legend>{tr("studio.zoom.title")}</legend>
      <p className="studio-picker-hint">{tr("studio.zoom.hint")}</p>
      <div className="studio-feature-row">
        <button type="button" className="btn btn-small" disabled={!story.words?.length} onClick={autoZoom}>{tr("studio.zoom.auto")}</button>
        {!here && <button type="button" className="btn btn-small" disabled={!inside} onClick={() => setZoom({ t: at, scale: 1.2, x: shown.x, y: shown.y, ease: "smooth" })}>{tr("studio.zoom.add")}</button>}
        {!!zooms.length && <button type="button" className="btn btn-small" onClick={() => setClip({ zoom: undefined }, "")}>{tr("studio.zoom.clear")}</button>}
      </div>
      {here && <>
        <label className="studio-slider">{tr("studio.zoom.scale")}
          <span><input type="range" min={1} max={3} step={0.05} value={here.scale} aria-valuetext={Math.round(here.scale * 100) + " %"}
            onChange={e => setZoom({ ...here, scale: e.target.valueAsNumber })} /><output>{Math.round(here.scale * 100)} %</output></span>
        </label>
        <label className="studio-slider">{tr("studio.layer.horizontal")}
          <span><input type="range" min={0} max={1} step={0.01} value={here.x} aria-valuetext={Math.round(here.x * 100) + " %"}
            onChange={e => setZoom({ ...here, x: e.target.valueAsNumber })} /><output>{Math.round(here.x * 100)} %</output></span>
        </label>
        <label className="studio-slider">{tr("studio.layer.vertical")}
          <span><input type="range" min={0} max={1} step={0.01} value={here.y} aria-valuetext={Math.round(here.y * 100) + " %"}
            onChange={e => setZoom({ ...here, y: e.target.valueAsNumber })} /><output>{Math.round(here.y * 100)} %</output></span>
        </label>
        <StudioPresetPicker group="zoom-ease" label={tr("studio.zoom.ease")} value={here.ease ?? "smooth"} options={studioZoomEases}
          labelOf={id => tr(`studio.zoom.ease.${id}`)} onChange={ease => ease && setZoom({ ...here, ease })} />
        {here.scale > 1.5 && <p className="studio-picker-hint">{tr("studio.zoom.soft")}</p>}
        <div className="studio-feature-row"><button type="button" className="btn btn-small"
          onClick={() => setClip({ zoom: zooms.length > 1 ? zooms.filter(k => k !== here) : undefined }, "")}>{tr("studio.zoom.remove")}</button></div>
      </>}
    </fieldset>}
    {clip.kind === "audio" && <StudioVoiceClean bot={bot} clip={clip} time={time}
      onApply={(path, level) => setClip(level ? { path, clean: level, cleanOf: clip.cleanOf ?? clip.path } : { path, clean: undefined, cleanOf: undefined }, "")}
      onSeek={onSeek} />}
    <ErrorNote>{error}</ErrorNote>
  </div>;
}

type Cleaned = { path: string; level: StudioCleanLevel; of: string };

/**
 * « Nettoyer la voix »: a level (or none) and a 5-second before/after. Cleaning is a background job of the bot's
 * desktop (server/src/studioclean.ts): its progress shows here, it can be cancelled, and it goes on when the editor is
 * closed. A result that arrives while the clip is open is applied; one found finished on coming back is offered.
 */
function StudioVoiceClean({ bot, clip, time, onApply }: {
  bot: string; clip: StudioClip; time: number; onApply: (path: string, level: StudioCleanLevel | undefined) => void; onSeek: (t: number) => void;
}) {
  const original = clip.cleanOf ?? clip.path;
  const fits = (r: Cleaned | undefined): r is Cleaned => !!r && r.of === original;
  const { job, error, setError, start, cancel, forget } = useStudioJob<Cleaned>(bot, "clean", original, done => {
    if (!fits(done.result)) return true;
    onApply(done.result.path, done.result.level);
    return true;
  });
  const busy = jobActive(job);
  const clean = async (level: StudioCleanLevel | undefined) => {
    if (!level) { onApply(original, undefined); return; }
    try { await start("/bots/" + encodeURIComponent(bot) + "/video-studio/clean", { path: original, level }); }
    catch (e) { setError(errText(e)); }
  };
  const waiting = job?.state === "ready" && fits(job.result) && job.result.path !== clip.path ? job.result : null;
  const player = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<"" | "before" | "after">("");
  useEffect(() => () => { player.current?.pause(); }, []);
  const short = clip.outPoint - clip.inPoint < 0.5;
  const listen = async () => {
    if (!clip.cleanOf) return;
    const from = Math.max(clip.inPoint, sourceAt(clip, time) - 2.5);
    for (const [step, path] of [["before", clip.cleanOf], ["after", clip.path]] as const) {
      const el = new Audio(mediaUrl(bot, path));
      player.current = el;
      setPlaying(step);
      await new Promise<void>(resolve => {
        el.addEventListener("loadedmetadata", () => { el.currentTime = from; void el.play().catch(() => resolve()); }, { once: true });
        el.addEventListener("error", () => resolve(), { once: true });
        setTimeout(() => { el.pause(); resolve(); }, 5000 + 1500);
        el.addEventListener("timeupdate", () => { if (el.currentTime >= from + 5) { el.pause(); resolve(); } });
      });
    }
    setPlaying("");
  };
  return <fieldset className="studio-panel-group studio-feature">
    <legend>{tr("studio.clean.title")}</legend>
    {short ? <p className="studio-picker-hint">{tr("studio.clean.short")}</p> : <>
      <StudioPresetPicker group="clean" label={tr("studio.clean.level")} value={clip.clean} options={studioCleanLevels} disabled={busy}
        noneLabel={tr("studio.clean.none")} labelOf={id => tr(`studio.clean.${id}`)} onChange={level => void clean(level)} />
      {job && job.state !== "ready" ? <StudioJobProgress job={job} title={tr("studio.clean.jobTitle", { level: tr(`studio.clean.${(job.input.level as StudioCleanLevel) ?? "medium"}`) })}
        onCancel={busy ? () => void cancel() : undefined}
        onRetry={busy ? undefined : () => { const level = job.input.level as StudioCleanLevel; forget(); void clean(level); }}
        onDismiss={busy ? undefined : forget} />
        : <p className="studio-picker-hint">{tr("studio.clean.hint")}</p>}
      {waiting && <div className="studio-job" role="status">
        <p className="studio-job-text">{tr("studio.clean.readyBack", { level: tr(`studio.clean.${waiting.level}`) })}</p>
        <div className="studio-job-actions">
          <button type="button" className="btn btn-small btn-primary" onClick={() => { onApply(waiting.path, waiting.level); forget(); }}>{tr("studio.job.apply")}</button>
          <button type="button" className="btn btn-small" onClick={forget}>{tr("studio.job.ignore")}</button>
        </div>
      </div>}
      <ErrorNote>{error}</ErrorNote>
      {clip.cleanOf && <div className="studio-feature-row">
        <button type="button" className="btn btn-small" disabled={!!playing} onClick={() => void listen()}>
          {playing === "before" ? tr("studio.clean.before") : playing === "after" ? tr("studio.clean.after") : tr("studio.clean.compare")}</button>
      </div>}
    </>}
  </fieldset>;
}
