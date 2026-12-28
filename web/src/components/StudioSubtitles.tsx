import { useEffect, useState } from "react";
import { studioCaptionStyles, type StudioCaptionStyle } from "../../../server/src/studioproductionsettings";
import { t as tr } from "../i18n";
import { duration, type Story } from "../lib/studioStory";
import { MAX_STUDIO_CAPTIONS, validCaptions, type StudioCaption } from "../../../server/src/studiocaptions";
import { studioSubtitles } from "../lib/studioSubtitles";
import { parseSubtitleText } from "../../../server/src/studiosubtitleparse";

export function StudioSubtitles({ story, onSeek, onEdit, onStyle }: {
  story: Story; onSeek: (time: number) => void; onEdit?: (captions: StudioCaption[]) => void;
  onStyle?: (style: StudioCaptionStyle) => void;
}) {
  const [open, setOpen] = useState(false);
  const [importError, setImportError] = useState("");
  const [links, setLinks] = useState<{ srt: string; vtt: string } | null>(null);
  useEffect(() => {
    if (!open || !validCaptions(story.captions, duration(story))) return;
    const build = (format: "srt" | "vtt", type: string) => URL.createObjectURL(new Blob([studioSubtitles(story, format)], { type }));
    const urls = { srt: build("srt", "application/x-subrip;charset=utf-8"), vtt: build("vtt", "text/vtt;charset=utf-8") };
    setLinks(urls);
    return () => { URL.revokeObjectURL(urls.srt); URL.revokeObjectURL(urls.vtt); };
  }, [story, open]);
  if (!onEdit && !story.captions && !story.scenes.some(s => s.text.trim())) return null;
  const name = story.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim() || "studio";
  const total = duration(story);
  const captions = story.captions;
  const lastEnd = captions?.at(-1)?.end ?? 0;
  const edit = (index: number, patch: Partial<StudioCaption>) => onEdit?.(captions!.map((cue, i) => i === index ? { ...cue, ...patch } : cue));
  return <details className="studio-subtitle-editor" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{captions ? tr("studio.subtitleCount", { count: captions.length }) : tr("studio.shotSubtitles")}</summary>
    {open && !!captions?.length && onStyle && <label className="studio-caption-style">
      {tr("studio.subtitleStyle")}
      <select className="input" value={story.captionStyle ?? "classic"}
        onChange={e => onStyle(e.target.value as StudioCaptionStyle)}>
        {studioCaptionStyles.map((id) => <option key={id} value={id}>
          {tr(`studio.subtitleStyle.${id}`)}
        </option>)}
      </select>
    </label>}
    {open && captions?.map((cue, index) => <div key={index} className="studio-subtitle-cue">
      <button type="button" className="btn btn-small" onClick={() => onSeek(cue.start)}>{cue.start.toFixed(2)} s</button>
      {onEdit ? <>
        <label>{tr("studio.subtitleText")}
          <textarea className="input" rows={2} maxLength={180} value={cue.text} onChange={event => edit(index, { text: event.target.value })} />
        </label>
        <div className="studio-pair">
          <label>{tr("studio.subtitleStart")}<input className="input" type="number" step=".01" min="0" max={total} value={Number.isFinite(cue.start) ? cue.start : ""} onChange={event => edit(index, { start: event.target.valueAsNumber })} /></label>
          <label>{tr("studio.subtitleEnd")}<input className="input" type="number" step=".01" min="0" max={total} value={Number.isFinite(cue.end) ? cue.end : ""} onChange={event => edit(index, { end: event.target.valueAsNumber })} /></label>
        </div>
        <button type="button" className="btn btn-small" onClick={() => onEdit(captions.filter((_, i) => i !== index))}>{tr("studio.subtitleRemove")}</button>
      </> : <p>{cue.text}</p>}
    </div>)}
    {open && onEdit && (captions?.length ?? 0) < MAX_STUDIO_CAPTIONS && lastEnd < total &&
      <button type="button" className="btn btn-small" onClick={() => onEdit([...(captions ?? []), { start: lastEnd, end: Math.min(total, lastEnd + 2), text: "" }])}>{tr("studio.subtitleAdd")}</button>}
    {open && onEdit && <div className="studio-actions">
      <label className="btn btn-small">{tr("studio.subtitleImport")}
        <input type="file" accept=".srt,.vtt,text/vtt,application/x-subrip,text/plain" hidden onChange={async event => {
          const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
          try {
            const cues = parseSubtitleText(await file.text());
            if (!validCaptions(cues, total)) { setImportError(tr("studio.subtitleImportInvalid")); return; }
            setImportError(""); onEdit(cues);
          } catch { setImportError(tr("studio.subtitleImportInvalid")); }
        }} />
      </label>
      {importError && <span role="alert" className="studio-note">{importError}</span>}
    </div>}
    {open && links && validCaptions(captions, total) && <div className="studio-actions">
      {(["srt", "vtt"] as const).map(format => <a className="btn btn-small" key={format}
        href={links[format]} download={name + "." + format}>
        {tr(`studio.subtitlesFile.${format}`)}
      </a>)}
    </div>}
  </details>;
}
