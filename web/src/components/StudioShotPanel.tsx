import { t as tr } from "../i18n";
import { styles, type Scene, type SpeechTake, type Story } from "../lib/studioStory";
import { techniqueLabels } from "../lib/studioTechniques";
import { studioTechniques } from "../../../server/src/studiotechniques";
import { studioCameras, studioTextStyles, studioTransitions } from "../../../server/src/studiopresets";
import { MAX_PROJECT_SECONDS, MAX_SHOTS } from "../../../server/src/studioclips";
import { StudioPresetPicker } from "./StudioPresetPicker";
import { TRANSITION_TYPE } from "./StudioTimeline";
import { StudioSpeech } from "./StudioSpeech";
import { StudioFollow } from "./StudioFollow";

const styleKeys = { editorial: "studio.style.editorial", capture: "studio.style.product", draw: "studio.style.drawing", diagram: "studio.style.diagram", type: "studio.style.kinetic" } as const;
// The 3 × 3 grid of subject positions (centres of each third of the picture).
const cells = [0.18, 0.5, 0.82].flatMap(y => [0.18, 0.5, 0.82].map(x => ({ x, y })));

/** Everything about the shot under the playhead: its picture, title, timing, presets, voice and order. */
export function StudioShotPanel({ bot, story, index, time = 0, fr, version, busy, onAmethyst, onPatch, onReplace, onSpeech, onMove, onAdd, onRemove }: {
  bot: string; story: Story; index: number; time?: number; fr: boolean; version: number; busy: boolean;
  onAmethyst?: () => void;
  onPatch: (patch: Partial<Scene>) => void; onReplace: (file: File) => void; onSpeech: (take?: SpeechTake) => void;
  onMove: (delta: number) => void; onAdd: () => void; onRemove: () => void;
}) {
  const s = story.scenes[index];
  const base = story.scenes.reduce((n, c) => n + c.seconds, 0);
  const cast = story.scenes.flatMap(c => c.speech ? [c.speech] : []);
  const picture = !!s.media && !s.technique;
  const near = (a?: { x: number; y: number }, b?: { x: number; y: number }) => !!a && !!b && Math.abs(a.x - b.x) < 0.17 && Math.abs(a.y - b.y) < 0.17;
  return <fieldset className="studio-panel studio-shot-panel" disabled={busy}>
    <legend title={index === 0 ? tr("studio.preset.firstShot") : undefined}>{tr("studio.shot.heading", { n: index + 1, count: story.scenes.length })}</legend>
    <div className="studio-pair studio-shot-basics">
      <label className="studio-wide-field">
        {tr("studio.caption")}
        <input className="input" maxLength={300} value={s.text} onChange={e => onPatch({ text: e.target.value })} />
      </label>
      <label>
        {tr("studio.durationS")}
        <input className="input" type="number" min=".5" max="60" step=".1" value={s.seconds}
          onChange={e => {
            const v = e.target.valueAsNumber;
            if (v >= 0.5 && v <= 60 && base - s.seconds + v <= MAX_PROJECT_SECONDS) onPatch({ seconds: v });
          }} />
      </label>
      <label className="btn btn-small studio-file-pick">
        {tr("studio.shotMedia")}
        <input type="file" accept=".png,.jpg,.jpeg,.gif,.webp,.mp4,.webm,.mov"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onReplace(f); }} />
      </label>
    </div>
    {s.text.trim() && <StudioPresetPicker group="text" label={tr("studio.preset.text")} value={s.textStyle} options={studioTextStyles}
      noneLabel={tr("studio.preset.text.none")} labelOf={id => tr(`studio.preset.text.${id}`)} onChange={textStyle => onPatch({ textStyle })} />}
    {index > 0 && <StudioPresetPicker group="transition" dragType={TRANSITION_TYPE} label={tr("studio.preset.transition")} value={s.transition} options={studioTransitions}
        noneLabel={tr("studio.preset.transition.none")} labelOf={id => tr(`studio.preset.transition.${id}`)} onChange={transition => onPatch({ transition })} />}
    {picture && <>
      <StudioPresetPicker group="camera" label={tr("studio.preset.camera")} value={s.camera} options={studioCameras}
        noneLabel={tr("studio.preset.camera.none")} labelOf={id => tr(`studio.preset.camera.${id}`)} hint={tr("studio.preset.cameraHint")}
        onChange={camera => onPatch({ camera })} />
      <div className="studio-picker">
        <span className="studio-picker-label">{tr("studio.preset.focus")}</span>
        <div className="studio-focus">
          <div className="studio-focus-grid" role="group" aria-label={tr("studio.preset.focus")}>
            {cells.map((cell, i) => <button key={i} type="button" className="studio-focus-cell" aria-pressed={near(s.focus, cell)}
              aria-label={tr("studio.preset.focusCell", { n: i + 1 })} onClick={() => onPatch({ focus: cell })}><i /></button>)}
          </div>
          <div className="studio-focus-side">
            <p className="studio-picker-hint">{tr("studio.preset.focusHint")}</p>
            <button type="button" className="btn btn-small" aria-pressed={!s.focus && !s.camera && !s.track}
              onClick={() => onPatch({ focus: undefined, camera: undefined, track: undefined })}>{tr("studio.preset.focusOff")}</button>
          </div>
        </div>
      </div>
      {/\.(?:mp4|webm|mov)$/i.test(s.media) && <StudioFollow bot={bot} story={story} scene={s} onPatch={onPatch}
        local={time - story.scenes.slice(0, index).reduce((n, c) => n + c.seconds, 0)} />}
    </>}
    <StudioSpeech key={bot + "/" + index + "/" + version + "/" + (s.speech?.path ?? "")} bot={bot} fr={fr} scene={s} cast={cast} onChange={onSpeech} />
    <details className="studio-more">
      <summary>{tr("studio.shot.more")}</summary>
      <div className="studio-pair">
        <label>
          {tr("studio.styleLabel")}
          <select className="input" disabled={!!s.technique} value={s.style} onChange={e => onPatch({ style: e.target.value as Scene["style"] })}>
            {styles.map(v => <option key={v} value={v}>{tr(styleKeys[v])}</option>)}
          </select>
        </label>
        <label>
          {tr("studio.shotAnimation")}
          <select className="input" value={s.technique ?? ""} onChange={e => onPatch({ technique: (e.target.value || undefined) as Scene["technique"] })}>
            <option value="">{tr("studio.useShotStyle")}</option>
            {studioTechniques.map(id => <option key={id} value={id}>{tr(techniqueLabels[id])}</option>)}
          </select>
        </label>
      </div>
      <div className="studio-actions">
        {s.technique === "amethyst" && onAmethyst && story.scenes.some(sc => sc.technique !== "amethyst") &&
          <button type="button" className="btn btn-small" onClick={onAmethyst}>{tr("studio.applyAmethyst")}</button>}
        <button type="button" className="btn btn-small" disabled={!index} onClick={() => onMove(-1)}>← {tr("studio.earlier")}</button>
        <button type="button" className="btn btn-small" disabled={index === story.scenes.length - 1} onClick={() => onMove(1)}>{tr("studio.later")} →</button>
        <button type="button" className="btn btn-small" disabled={story.scenes.length >= MAX_SHOTS || base + 4 > MAX_PROJECT_SECONDS} onClick={onAdd}>{tr("studio.addShot")}</button>
        <button type="button" className="btn btn-small" disabled={story.scenes.length === 1} onClick={onRemove}>{tr("studio.removeShot")}</button>
      </div>
    </details>
  </fieldset>;
}
