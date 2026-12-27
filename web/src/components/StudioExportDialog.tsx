import { t as tr } from "../i18n";
import { duration, mediaUrl, type Story } from "../lib/studioStory";
import { checkMontage, type QualityProblem } from "../lib/studioQuality";
import { platformSpecs, studioPlatforms, safeAreaOf, type StudioPlatform } from "../../../server/src/studioplatforms";
import { Modal } from "./ui";
import "./StudioJobs.css";

const clock = (t: number) => {
  const s = Math.max(0, t);
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(Math.floor(s % 60)).padStart(2, "0") + "," + Math.floor((s % 1) * 10);
};
/** Picture size and bitrate when no platform is chosen: the editor's own sizes per format (StudioExportPreset). */
const freeSize = (aspect: string) => aspect === "wide" ? { width: 1920, height: 1080 } : aspect === "square" ? { width: 1080, height: 1080 } : aspect === "portrait" ? { width: 1080, height: 1350 } : { width: 1080, height: 1920 };
const FREE_KBPS = 8000 + 192;
const picture = /\.(png|jpe?g|webp|gif)$/i;

/**
 * « Exporter la vidéo »: one window with where the film goes (the platform sets size, frame rate, bitrate and sound
 * level), the options, an estimate of the file's weight, and each point to review named with « Voir dans la timeline ».
 * The points are warnings: exporting stays possible. Quality and frame rate follow the platform: no free choice is
 * offered because the render uses the platform's settings.
 */
export function StudioExportDialog({ bot, story, editable, saving, canNarrate, narrate, onNarrate, onChange, onSeek, onExport, onClose }: {
  bot: string; story: Story; editable: boolean; saving: boolean; canNarrate: boolean; narrate: boolean;
  onNarrate: (on: boolean) => void; onChange: (story: Story) => void; onSeek: (time: number) => void;
  onExport: () => void; onClose: () => void;
}) {
  const spec = story.platform ? platformSpecs[story.platform] : null;
  const size = spec ? { width: spec.width, height: spec.height } : freeSize(story.aspect);
  const seconds = duration(story);
  const megabytes = Math.max(1, Math.round(((spec ? spec.videoKbps + spec.audioKbps : FREE_KBPS) * seconds) / 8 / 1000));
  const problems: QualityProblem[] = checkMontage(story).filter(p => p.severity === "warning");
  const safe = safeAreaOf(story.platform);
  const first = story.scenes.find(s => picture.test(s.media))?.media;
  const ratio = size.width / size.height;
  const frame = ratio >= 1 ? { width: "92%", aspectRatio: `${size.width} / ${size.height}` } : { height: "92%", aspectRatio: `${size.width} / ${size.height}` };
  const pick = (platform: StudioPlatform | undefined) => {
    const { platform: _old, ...rest } = story;
    onChange(platform ? { ...rest, platform, aspect: platformSpecs[platform].aspect } : rest);
  };
  return <Modal title={tr("studio.exportDialog.title")} className="studio-export-dialog" size="xl" onClose={onClose}>
    <div className="studio-export-body">
      <div className="studio-export-preview">
        <div className="studio-export-stage">
          <div className="studio-export-frame" style={frame}>
            {first && <img src={mediaUrl(bot, first)} alt="" />}
            <span className="studio-export-safe" aria-hidden="true" style={{ top: safe.top * 100 + "%", bottom: safe.bottom * 100 + "%", left: safe.left * 100 + "%", right: safe.right * 100 + "%" }} />
          </div>
        </div>
        <div className="studio-export-caption"><span>{tr("studio.exportDialog.safe")}</span><span className="studio-mono">{size.width} × {size.height}</span></div>
      </div>

      <div className="studio-export-settings">
        <fieldset className="studio-export-field">
          <legend>{tr("studio.exportDialog.destination")}</legend>
          <div className="studio-export-chips">
            {[undefined, ...studioPlatforms].map(id => <button type="button" key={id ?? "free"} aria-pressed={story.platform === id}
              disabled={!editable || saving && story.platform !== id} onClick={() => pick(id)}>
              {id === "portrait" ? tr("studio.format.vertical").replace("9:16", "4:5") : id ? tr(`studio.platform.${id}`) : tr("studio.exportDialog.file")}</button>)}
          </div>
        </fieldset>
        <dl className="studio-export-facts">
          <div><dt>{tr("studio.exportDialog.quality")}</dt><dd className="studio-mono">{Math.min(size.width, size.height)}p</dd></div>
          <div><dt>{tr("studio.exportDialog.fps")}</dt><dd className="studio-mono">{spec?.fps ?? 30} i/s</dd></div>
          <div><dt>{tr("studio.exportDialog.length")}</dt><dd className="studio-mono">{Math.floor(seconds / 60)}:{String(Math.round(seconds % 60)).padStart(2, "0")}</dd></div>
        </dl>
        {editable && <label className="studio-check">
          <input type="checkbox" checked={!!story.aiLabel} disabled={saving}
            onChange={e => { const { aiLabel: _drop, ...rest } = story; onChange(e.target.checked ? { ...rest, aiLabel: document.documentElement.lang.startsWith("en") ? "en" : "fr" } : rest); }} />
          {tr("studio.showAiGeneratedVideo")}
        </label>}
        {canNarrate && <label className="studio-check">
          <input type="checkbox" checked={narrate} onChange={e => onNarrate(e.target.checked)} />
          {tr("studio.narrateCaptions")}
        </label>}

        {problems.length > 0 ? <section className="studio-export-review" aria-labelledby="studio-export-review">
          <h3 id="studio-export-review"><span aria-hidden="true">!</span>{tr("studio.exportDialog.review", { count: problems.length })}</h3>
          <ul>
            {problems.map((p, i) => <li key={p.kind + i}>
              <p>{tr(`studio.quality.${p.kind}`, { score: p.score ?? 0 })}{p.kind !== "loudness" && p.kind !== "slideshow" && <span className="studio-mono"> · {clock(p.time)}</span>}</p>
              {p.kind !== "loudness" && p.kind !== "slideshow"
                ? <button type="button" className="btn btn-small" onClick={() => { onSeek(p.time); onClose(); }}>{tr("studio.exportDialog.goTo")}</button>
                : p.fix === "platform" && editable ? <button type="button" className="btn btn-small" onClick={() => pick(story.aspect === "wide" ? "youtube" : story.aspect === "square" ? "square" : story.aspect === "portrait" ? "portrait" : "tiktok")}>{tr("studio.quality.fix.platform")}</button> : null}
            </li>)}
          </ul>
        </section> : <p className="studio-export-clean" role="status">{tr("studio.quality.clean")}</p>}
      </div>
    </div>
    <footer className="studio-export-foot">
      <span>{tr("studio.exportDialog.weight", { mb: megabytes })}</span>
      <span className="studio-export-gap" />
      <button type="button" className="btn" onClick={onClose}>{tr("common.cancel")}</button>
      <button type="button" className="btn btn-primary" disabled={saving} onClick={onExport}>
        {saving ? tr("studio.save.saving") : tr("studio.exportDialog.export")}</button>
    </footer>
  </Modal>;
}
