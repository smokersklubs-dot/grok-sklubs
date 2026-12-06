import { useEffect, useState } from "react";
import { t as tr } from "../i18n";
import { duration, type Story } from "../lib/studioStory";
import { MAX_STUDIO_CAPTIONS, validCaptions, type StudioCaption } from "../../../server/src/studiocaptions";
import { studioSubtitles } from "../lib/studioSubtitles";

export function StudioSubtitles({ story, fr, onSeek, onEdit }: {
  story: Story; fr: boolean; onSeek: (time: number) => void; onEdit?: (captions: StudioCaption[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<{ srt: string; vtt: string } | null>(null);
  useEffect(() => {
    if (!open || !validCaptions(story.captions, duration(story))) return;
    const build = (format: "srt" | "vtt", type: string) => URL.createObjectURL(new Blob([studioSubtitles(story, format)], { type }));
    const urls = { srt: build("srt", "application/x-subrip;charset=utf-8"), vtt: build("vtt", "text/vtt;charset=utf-8") };
    setLinks(urls);
    return () => { URL.revokeObjectURL(urls.srt); URL.revokeObjectURL(urls.vtt); };
  }, [story, open]);
  if (!story.captions && !story.scenes.some(s => s.text.trim())) return null;
  const name = story.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim() || "studio";
  const total = duration(story);
  const captions = story.captions;
  const lastEnd = captions?.at(-1)?.end ?? 0;
  const edit = (index: number, patch: Partial<StudioCaption>) => onEdit?.(captions!.map((cue, i) => i === index ? { ...cue, ...patch } : cue));
  return <details className="studio-subtitle-editor" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{captions ? (fr ? "Sous-titres (" : "Subtitles (") + captions.length + ")" : tr("studio.shotSubtitles")}</summary>
    {open && captions?.map((cue, index) => <div key={index} className="studio-subtitle-cue">
      <button type="button" className="btn btn-small" onClick={() => onSeek(cue.start)}>{cue.start.toFixed(2)} s</button>
      {onEdit ? <>
        <label>{fr ? "Texte du sous-titre" : "Subtitle text"}
          <textarea className="input" rows={2} maxLength={180} value={cue.text} onChange={event => edit(index, { text: event.target.value })} />
        </label>
        <div className="studio-pair">
          <label>{fr ? "Début (s)" : "Start (s)"}<input className="input" type="number" step=".01" min="0" max={total} value={Number.isFinite(cue.start) ? cue.start : ""} onChange={event => edit(index, { start: event.target.valueAsNumber })} /></label>
          <label>{fr ? "Fin (s)" : "End (s)"}<input className="input" type="number" step=".01" min="0" max={total} value={Number.isFinite(cue.end) ? cue.end : ""} onChange={event => edit(index, { end: event.target.valueAsNumber })} /></label>
        </div>
        <button type="button" className="btn btn-small" onClick={() => onEdit(captions.filter((_, i) => i !== index))}>{fr ? "Retirer" : "Remove"}</button>
      </> : <p>{cue.text}</p>}
    </div>)}
    {open && captions && onEdit && captions.length < MAX_STUDIO_CAPTIONS && lastEnd < total &&
      <button type="button" className="btn btn-small" onClick={() => onEdit([...captions, { start: lastEnd, end: Math.min(total, lastEnd + 2), text: "" }])}>{fr ? "Ajouter un sous-titre" : "Add a subtitle"}</button>}
    {open && links && validCaptions(captions, total) && <div className="studio-actions">
      {(["srt", "vtt"] as const).map(format => <a className="btn btn-small" key={format}
        href={links[format]} download={name + "." + format}>
        {tr("studio.downloadFormat", { format: format.toUpperCase() })}
      </a>)}
    </div>}
  </details>;
}
