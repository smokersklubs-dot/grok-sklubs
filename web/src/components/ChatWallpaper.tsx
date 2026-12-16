import { useEffect, useState, type CSSProperties } from "react";
import { useStore } from "../store";
import { useMedia } from "../lib/useMedia";
import { DEFAULT_WALLPAPER, WALLPAPER_ASSETS, wallpaperMedia, type WallpaperAsset, readWallpaper, resolveWallpaper, writeWallpaper, type Wallpaper, type WallpaperIdentity, type WallpaperScope } from "../lib/chatWallpaper";
import { wallpaperLabels } from "../lib/wallpaperLabels";
import { Modal } from "./ui";
import "./ChatWallpaper.css";

function storage() { try { return window.localStorage; } catch { return undefined; } }
export function useChatWallpaper(bot: string, generation: number) {
  const viewer = useStore(s => s.user?.id ?? "");
  const locale = useStore(s => s.locale);
  const identity = { viewer, bot, generation };
  const [, refresh] = useState(0);
  const [dialogKey, setDialogKey] = useState<string | null>(null);
  const key = JSON.stringify([viewer, bot, generation]);
  useEffect(() => {
    const change = () => refresh(v => v + 1);
    window.addEventListener("storage", change);
    return () => window.removeEventListener("storage", change);
  }, []);
  useEffect(() => { setDialogKey(null); }, [key]);
  return {
    identity, labels: wallpaperLabels(locale), value: viewer && bot ? resolveWallpaper(storage(), identity) : DEFAULT_WALLPAPER,
    available: !!viewer && !!bot, open: dialogKey === key,
    show: () => setDialogKey(key), close: () => setDialogKey(null),
    save: (scope: WallpaperScope, value: Wallpaper | undefined) => {
      if (!writeWallpaper(storage(), identity, scope, value)) return false;
      refresh(v => v + 1); setDialogKey(null); return true;
    },
  };
}

function dataSaving() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

export function ChatWallpaperLayer({ value, active }: { value: Wallpaper; active: boolean }) {
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const reducedData = useMedia("(prefers-reduced-data: reduce)");
  const highContrast = useMedia("(forced-colors: active)");
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [saveData, setSaveData] = useState(dataSaving);
  const [failed, setFailed] = useState(false);
  const media = wallpaperMedia(value.asset);
  useEffect(() => { setFailed(false); }, [media.video]);
  useEffect(() => {
    const sync = () => { setVisible(document.visibilityState === "visible"); setSaveData(dataSaving()); };
    document.addEventListener("visibilitychange", sync);
    const connection = (navigator as Navigator & { connection?: EventTarget }).connection;
    connection?.addEventListener("change", sync);
    return () => { document.removeEventListener("visibilitychange", sync); connection?.removeEventListener("change", sync); };
  }, []);
  if (!active || value.kind === "none" || highContrast) return null;
  const animate = value.kind === "video" && visible && !reduced && !reducedData && !saveData && !failed && value.intensity > 0;
  const style = { "--wallpaper-opacity": value.intensity / 100, "--wallpaper-blur": value.blur + "px" } as CSSProperties;
  return <div className="chat-wallpaper-layer" style={style} aria-hidden="true">
    <img src={media.poster} alt="" draggable={false} />
    {animate && <video key={media.video} src={media.video} poster={media.poster} autoPlay muted loop playsInline preload="none" tabIndex={-1} onError={() => setFailed(true)} />}
  </div>;
}

export function ChatWallpaperDialog({ identity, onClose, onSave }: {
  identity: WallpaperIdentity; onClose: () => void;
  onSave: (scope: WallpaperScope, value: Wallpaper | undefined) => boolean;
}) {
  const locale = useStore(s => s.locale);
  const l = wallpaperLabels(locale);
  const [scope, setScope] = useState<WallpaperScope>("conversation");
  const initial = () => readWallpaper(storage(), identity, "conversation");
  const [draft, setDraft] = useState<Wallpaper | undefined>(initial);
  const [error, setError] = useState(false);
  const selectScope = (next: WallpaperScope) => { setScope(next); setDraft(readWallpaper(storage(), identity, next)); setError(false); };
  const choose = (kind: string) => {
    if (kind === "inherit") setDraft(undefined);
    else if (kind === "none" || kind === "image" || kind === "video") setDraft({ ...(draft ?? DEFAULT_WALLPAPER), kind });
  };
  return <Modal title={l[0]} onClose={onClose} size="sm" className="xfield-wallpaper-modal">
    <div className="wallpaper-settings">
      <div className="wallpaper-intro"><img src="/xfield/icons/wallpaper-96.webp" alt="" width={44} height={44}/><p className="muted small">{l[1]}</p></div>
      <label className="field">{l[2]}<select value={scope} onChange={e => selectScope(e.target.value as WallpaperScope)}>
        <option value="conversation">{l[3]}</option><option value="agent">{l[4]}</option><option value="global">{l[5]}</option>
      </select></label>
      <label className="field">{l[0]}<select value={draft?.kind ?? "inherit"} onChange={e => choose(e.target.value)}>
        <option value="inherit">{l[6]}</option><option value="none">{l[7]}</option><option value="image">{l[8]}</option><option value="video">{l[9]}</option>
      </select></label>
      {draft && draft.kind !== "none" && <>
        <div className="wallpaper-gallery" role="group" aria-label="X-Field">
          {WALLPAPER_ASSETS.map(asset => <button key={asset} type="button" className="wallpaper-tile" aria-pressed={(draft.asset ?? "companions") === asset} onClick={() => setDraft({ ...draft, asset: asset as WallpaperAsset })}>
            <img src={wallpaperMedia(asset).poster} alt="" loading="lazy" />
            <span>{asset === "companions" ? "Companions" : asset === "light" ? "X-Field Light" : "X-Field Dark"}</span>
          </button>)}
        </div>
        <img className="wallpaper-preview" src={wallpaperMedia(draft.asset).poster} alt="" style={{ opacity: draft.intensity / 100, filter: "blur(" + draft.blur + "px)" }} />
        <label className="field">{l[10]} · {draft.intensity}%<input type="range" min="0" max="100" value={draft.intensity} onChange={e => setDraft({ ...draft, intensity: Number(e.target.value) })} /></label>
        <label className="field">{l[11]} · {draft.blur}px<input type="range" min="0" max="16" value={draft.blur} onChange={e => setDraft({ ...draft, blur: Number(e.target.value) })} /></label>
        {draft.kind === "video" && <p className="muted small">{l[15]}</p>}
      </>}
      {error && <p role="alert">{l[14]}</p>}
      <div className="wallpaper-actions"><button type="button" className="btn" onClick={onClose}>{l[13]}</button><button type="button" className="btn btn-primary" onClick={() => setError(!onSave(scope, draft))}>{l[12]}</button></div>
    </div>
  </Modal>;
}
