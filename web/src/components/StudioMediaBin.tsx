import { useEffect, useMemo, useState, type DragEvent } from "react";
import { t as tr } from "../i18n";
import { api } from "../api";
import { mediaUrl, type Story } from "../lib/studioStory";
import { videoFrame } from "../lib/studioMediaPeaks";
import type { FileEntry } from "../types";
import { MEDIA_TYPE } from "./StudioTimeline";
import { Icon } from "./Icon";

export type MediaKind = "image" | "video" | "sound";
export const kindOf = (path: string): MediaKind | null =>
  /\.(png|jpe?g|webp|gif)$/i.test(path) ? "image" : /\.(mp4|webm|mov)$/i.test(path) ? "video" : /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(path) ? "sound" : null;
const nameOf = (path: string) => path.split("/").pop() || path;
type Filter = "all" | MediaKind;

function Thumb({ bot, path, kind }: { bot: string; path: string; kind: MediaKind }) {
  const [src, setSrc] = useState(kind === "image" ? mediaUrl(bot, path) : "");
  useEffect(() => {
    if (kind !== "video") return;
    let active = true;
    void videoFrame(bot, path, 0.5).then(s => { if (active && s) setSrc(s); });
    return () => { active = false; };
  }, [bot, path, kind]);
  if (kind === "sound") return <span className="studio-bin-thumb is-sound" aria-hidden="true"><Icon name="wave" size={22} /></span>;
  return <span className="studio-bin-thumb" aria-hidden="true">
    {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <Icon name={kind === "video" ? "play" : "image"} size={20} />}
    {kind === "video" && <i className="studio-bin-badge"><Icon name="play" size={10} /></i>}
  </span>;
}

/**
 * The media bin: every picture, video and sound of the montage, the ones imported in this session, and the bot's
 * uploaded files. Drag one onto a track, or use its « + » to put it at the playhead (pictures and videos become a new
 * shot after the current one, sounds a new sound track). « Importer » adds a file from the computer or the phone.
 */
export function StudioMediaBin({ bot, story, editable, busy, imported, onImport, onAdd }: {
  bot: string; story: Story; editable: boolean; busy: boolean; imported: string[];
  onImport: (file: File) => void; onAdd: (path: string) => void;
}) {
  const [library, setLibrary] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  useEffect(() => {
    const request = new AbortController();
    api<{ entries: FileEntry[] }>("GET", "/bots/" + encodeURIComponent(bot) + "/files?path=uploads", undefined, request.signal)
      .then(r => { if (!request.signal.aborted) setLibrary(r.entries.filter(f => !f.dir && kindOf(f.name)).sort((a, b) => b.modifiedAt - a.modifiedAt).slice(0, 80).map(f => "uploads/" + f.name)); })
      .catch(() => { /* The bin still lists the montage's own media. */ });
    return () => request.abort();
  }, [bot]);
  const used = useMemo(() => new Set([...story.scenes.flatMap(s => [s.media, s.speech?.path ?? ""]), story.audio, ...(story.clips ?? []).map(c => c.path)].filter(Boolean)), [story]);
  const items = [...new Set([...imported, ...used, ...library])].filter(p => kindOf(p));
  const shown = items.filter(p => filter === "all" || kindOf(p) === filter);
  const start = (event: DragEvent<HTMLElement>, path: string) => {
    event.dataTransfer.setData(MEDIA_TYPE, path);
    event.dataTransfer.setData("text/plain", nameOf(path));
    event.dataTransfer.effectAllowed = "copy";
  };
  const filters: Filter[] = ["all", "video", "image", "sound"];
  return <section className="studio-bin" aria-label={tr("studio.bin.title")}>
    <header className="studio-bin-head">
      <h3>{tr("studio.bin.title")}</h3>
      {editable && <label className={"btn btn-small studio-file-pick" + (busy ? " is-busy" : "")}>
        <Icon name="upload" size={15} /> {tr("studio.bin.import")}
        <input type="file" disabled={busy} accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus"
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) onImport(file); }} />
      </label>}
    </header>
    <div className="studio-bin-filters" role="radiogroup" aria-label={tr("studio.bin.filter")}>
      {filters.map(f => <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}>{tr(`studio.bin.${f}`)}</button>)}
    </div>
    {shown.length === 0 ? <p className="studio-bin-empty">{tr(items.length ? "studio.bin.noneOfKind" : "studio.bin.empty")}</p> :
      <ul className="studio-bin-grid">
        {shown.map(path => {
          const kind = kindOf(path)!;
          return <li key={path} className={"studio-bin-item" + (used.has(path) ? " is-used" : "")} draggable={editable}
            onDragStart={e => start(e, path)} title={editable ? tr("studio.bin.dragHint") : nameOf(path)}>
            <Thumb bot={bot} path={path} kind={kind} />
            <span className="studio-bin-name">{nameOf(path)}</span>
            {used.has(path) && <span className="studio-bin-used">{tr("studio.bin.used")}</span>}
            {editable && <button type="button" className="studio-bin-add" disabled={busy}
              aria-label={tr("studio.bin.add", { name: nameOf(path) })} title={tr(kind === "sound" ? "studio.bin.addSound" : "studio.bin.addShot")}
              onClick={() => onAdd(path)}><Icon name="plus" size={16} /></button>}
          </li>;
        })}
      </ul>}
  </section>;
}
