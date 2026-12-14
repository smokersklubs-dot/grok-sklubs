import { levelAt, MAX_CLIP_KEYS, type ClipLevel, type StudioClip } from "../../../server/src/studioclips";
import { t } from "../i18n";
import { timecode } from "../lib/studioTimecode";

export function StudioLevels({ clip, at, inside, setClip, onSeek }: {
  clip: StudioClip; at: number; inside: boolean;
  setClip: (patch: Partial<StudioClip>, tag: string) => void; onSeek: (time: number) => void;
}) {
  const keys = clip.levels ?? [], speed = clip.speed ?? 1;
  const here = keys.find(k => Math.abs(k.t - at) < .001);
  const gain = here?.gain ?? levelAt(keys, at);
  const save = (next: ClipLevel[], group = "") => setClip({ levels: next.length ? next : undefined }, group);
  const point = (gain: number) => save([...keys.filter(k => k !== here), { t: here?.t ?? at, gain }].sort((a,b) => a.t - b.t),
    "level:" + clip.id + ":" + at);
  const start = clip.inPoint, end = clip.outPoint;
  const fade = Math.min((end - start) / 2, speed);
  const time = (k: ClipLevel) => clip.start + (k.t - start) / speed;
  const visible = keys.filter(k => k.t >= start && k.t <= end);
  const x = (v: number) => 100 * (v - start) / (end - start);
  const path = [{ t: start, gain: levelAt(keys, start) }, ...visible, { t: end, gain: levelAt(keys, end) }]
    .map(k => x(k.t) + "," + (1 - k.gain) * 28).join(" ");
  const full = !inside || (!here && keys.length >= MAX_CLIP_KEYS);
  return <details className="studio-composite studio-levels">
    <summary>{t("studio.comp.levels")}</summary>
    <div className="studio-feature">
      <svg viewBox="-1 -2 102 32" width="100%" height="68" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={path} fill="none" stroke="var(--studio-accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {inside && <line x1={x(at)} x2={x(at)} y1="-2" y2="30" stroke="currentColor" vectorEffect="non-scaling-stroke" />}
      </svg>
      {!keys.length && <div className="studio-feature-row">
        <button type="button" className="btn btn-small" onClick={() => save([{ t: start, gain: 0 }, { t: start + fade, gain: 1 }])}>{t("studio.audioFadeIn")}</button>
        <button type="button" className="btn btn-small" onClick={() => save([{ t: end - fade, gain: 1 }, { t: end, gain: 0 }])}>{t("studio.audioFadeOut")}</button>
      </div>}
      <label className="studio-slider">{t("studio.comp.level")}
        <span><input type="range" min={0} max={1} step={.01} disabled={full} value={gain} aria-valuetext={Math.round(gain * 100) + " %"}
          onChange={e => point(e.target.valueAsNumber)} /><output>{Math.round(gain * 100)} %</output></span>
      </label>
      <div className="studio-feature-row">
        {here && inside ? <button type="button" className="btn btn-small" onClick={() => save(keys.filter(k => k !== here))}>{t("studio.keys.remove")}</button>
          : <button type="button" className="btn btn-small" disabled={full} onClick={() => point(gain)}>{t("studio.keys.add")}</button>}
        {!!keys.length && <button type="button" className="btn btn-small" onClick={() => save([])}>{t("studio.comp.clearLevels")}</button>}
      </div>
      {!!visible.length && <div className="studio-feature-row">{visible.map(k =>
        <button type="button" className="btn btn-small" key={k.t} aria-pressed={here === k && inside} onClick={() => onSeek(time(k))}>
          {timecode(time(k), true, true)} · {Math.round(k.gain * 100)} %
        </button>)}</div>}
    </div>
  </details>;
}
