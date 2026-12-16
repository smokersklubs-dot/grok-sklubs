import { useEffect, useMemo, useState, type DragEvent } from "react";
import { t as tr } from "../i18n";
import { api } from "../api";
import { mediaUrl, type Story } from "../lib/studioStory";
import { videoFrame } from "../lib/studioMediaPeaks";
import type { FileEntry } from "../types";
import { MEDIA_TYPE } from "./StudioTimeline";
import { Icon } from "./Icon";
import { sourceSeconds } from "./StudioClips";
import { clock } from "../lib/studioClock";

export type MediaKind = "image" | "video" | "sound";
export const kindOf = (path: string): MediaKind | null =>
  /\.(png|jpe?g|webp|gif)$/i.test(path) ? "image" : /\.(mp4|webm|mov)$/i.test(path) ? "video" : /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(path) ? "sound" : null;
const nameOf = (path: string) => path.split("/").pop() || path;
/** The name people gave the file, without its extension (« plage », not « plage.jpg »). */
const titleOf = (path: string) => nameOf(path).replace(/\.[a-z0-9]{2,4}$/i, "") || nameOf(path);
/** Lengths of the videos and sounds already read, for the whole page (reading one costs a small request). */
const lengths = new Map<string, Promise<number | null>>();
function useLength(bot: string, path: string, kind: MediaKind) {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (kind === "image") return;
    let active = true;
    const key = bot + "\n" + path;
    if (!lengths.has(key)) lengths.set(key, sourceSeconds(bot, path).catch(() => null));
    void lengths.get(key)!.then(n => { if (active) setSeconds(n); });
    return () => { active = false; };
  }, [bot, path, kind]);
  return seconds;
}
type Filter = "all" | MediaKind | "used";

function Thumb({ bot, path, kind, seconds }: { bot: string; path: string; kind: MediaKind; seconds: number | null }) {
  const [src, setSrc] = useState(kind === "image" ? mediaUrl(bot, path) : "");
  useEffect(() => {
    if (kind !== "video") return;
    let active = true;
    void videoFrame(bot, path, 0.5).then(s => { if (active && s) setSrc(s); });
    return () => { active = false; };
  }, [bot, path, kind]);
  const length = seconds !== null && seconds > 0 && <i className="studio-bin-length">{clock(seconds)}</i>;
  if (kind === "sound") return <span className="studio-bin-thumb is-sound" aria-hidden="true"><Icon name="wave" size={22} />{length}</span>;
  return <span className="studio-bin-thumb" aria-hidden="true">
    {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <Icon name={kind === "video" ? "play" : "image"} size={20} />}
    {kind === "video" && <i className="studio-bin-badge"><Icon name="play" size={10} /></i>}
    {length}
  </span>;
}

function Item({ bot, path, kind, used, editable, busy, onAdd, onDrag }: {
  bot: string; path: string; kind: MediaKind; used: boolean; editable: boolean; busy: boolean;
  onAdd: () => void; onDrag: (event: DragEvent<HTMLElement>) => void;
}) {
  const seconds = useLength(bot, path, kind);
  const title = titleOf(path);
  return <li className={"studio-bin-item" + (used ? " is-used" : "")} draggable={editable}
    onDragStart={onDrag} title={[title, seconds ? clock(seconds) : "", editable ? tr("studio.bin.dragHint") : ""].filter(Boolean).join(" · ")}>
    <Thumb bot={bot} path={path} kind={kind} seconds={seconds} />
    {used && <span className="studio-bin-used" title={tr("studio.bin.used")}><Icon name="check" size={11} /><span className="sr-only">{tr("studio.bin.used")}</span></span>}
    <span className="studio-bin-name">{title}</span>
    {editable && <button type="button" className="studio-bin-add" disabled={busy}
      aria-label={tr("studio.bin.add", { name: title })} title={tr(kind === "sound" ? "studio.bin.addSound" : "studio.bin.addShot")}
      onClick={onAdd}><Icon name="plus" size={16} /></button>}
  </li>;
}

/**
 * The media bin: every picture, video and sound of the montage, the ones imported in this session, and the bot's
 * uploaded files. Drag one onto a track, or use its « + » to put it at the playhead (pictures and videos become a new
 * shot after the current one, sounds a new sound track). « Importer » adds a file from the computer or the phone.
 */
/** A file being sent from the computer or the phone: its name and how much has arrived (100: being prepared). */
export interface StudioUpload { id: string; name: string; percent: number }

export function StudioMediaBin({ bot, story, editable, busy, imported, uploads = [], only, query = "", compact = false, onImport, onAdd }: {
  /** The library of the redesigned Studio: short labels so the filters hold on one line. */
  compact?: boolean;
  bot: string; story: Story; editable: boolean; busy: boolean; imported: string[]; uploads?: StudioUpload[];
  /** One kind only (Audio › Effets sonores: the sounds), without the filter row. */
  only?: MediaKind;
  /** Words to find in the names (the library's search field). */
  query?: string;
  onImport: (file: File) => void; onAdd: (path: string) => void;
}) {
  const [over, setOver] = useState(false);
  const dropFiles = (event: DragEvent<HTMLElement>) => {
    if (!editable || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault(); setOver(false);
    for (const file of Array.from(event.dataTransfer.files)) if (kindOf(file.name)) onImport(file);
  };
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
  const words = query.trim().toLocaleLowerCase();
  const shown = items.filter(p => (only ? kindOf(p) === only : filter === "all" || (filter === "used" ? used.has(p) : kindOf(p) === filter))
    && (!words || titleOf(p).toLocaleLowerCase().includes(words)));
  const start = (event: DragEvent<HTMLElement>, path: string) => {
    event.dataTransfer.setData(MEDIA_TYPE, path);
    event.dataTransfer.setData("text/plain", titleOf(path));
    event.dataTransfer.effectAllowed = "copy";
  };
  const filters: Filter[] = ["all", "used", "video", "image", "sound"];
  const accept = ".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.mp3,.wav,.m4a,.aac,.ogg,.flac,.opus";
  return <section className={"studio-bin" + (over ? " is-over" : "")} aria-label={tr("studio.bin.title")}
    onDragOver={e => { if (editable && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
    onDragLeave={e => { if (e.currentTarget === e.target) setOver(false); }} onDrop={dropFiles}>
    <header className="studio-bin-head">
      <h3>{tr("studio.bin.title")}</h3>
      {editable && <label className={"btn btn-small studio-file-pick" + (busy ? " is-busy" : "")}>
        <Icon name="upload" size={15} /> {tr("studio.bin.import")}
        <input type="file" disabled={busy} accept={accept}
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) onImport(file); }} />
      </label>}
    </header>
    {!only && <div className="studio-bin-filters" role="radiogroup" aria-label={tr("studio.bin.filter")}>
      {filters.map(f => <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}>{tr(f === "used" ? (compact ? "studio.bin.inMontage" : "studio.bin.inProject") : `studio.bin.${f}`)}</button>)}
    </div>}
    {shown.length === 0 && !uploads.length ? (!items.length && editable
      ? <div className="studio-bin-drop" data-empty>
        <span className="studio-bin-drop-icon" aria-hidden="true"><Icon name="upload" size={20} /></span>
        <strong>{tr("studio.bin.dropTitle")}</strong>
        <small>{tr("studio.bin.dropFormats")}</small>
        <label className={"btn btn-primary studio-file-pick" + (busy ? " is-busy" : "")}>
          {tr("studio.bin.importFiles")}
          <input type="file" multiple disabled={busy} accept={accept}
            onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ""; files.forEach(onImport); }} />
        </label>
      </div>
      : <p className="studio-bin-empty">{tr(items.length ? "studio.bin.noneOfKind" : "studio.bin.empty")}</p>) :
      <ul className="studio-bin-grid">
        {uploads.map(u => <li key={u.id} className="studio-bin-item is-uploading" aria-busy="true">
          <span className="studio-bin-thumb" aria-hidden="true">
            <Icon name="upload" size={18} />
            <i className="studio-bin-progress"><b style={{ width: u.percent + "%" }} /></i>
          </span>
          <span className="studio-bin-name">{u.name}</span>
          <span className="studio-bin-state" role="status">{u.percent >= 100 ? tr("studio.bin.preparing") : u.percent > 0 ? tr("studio.bin.sending", { percent: u.percent }) : tr("studio.bin.sendingStart")}</span>
        </li>)}
        {shown.map(path => <Item key={path} bot={bot} path={path} kind={kindOf(path)!} used={used.has(path)} editable={editable} busy={busy}
          onAdd={() => onAdd(path)} onDrag={e => start(e, path)} />)}
      </ul>}
  </section>;
}
