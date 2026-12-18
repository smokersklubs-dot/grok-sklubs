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
  const [preview, setPreview] = useState<Wallpaper | null>(null); // the dialog's draft, shown live behind it
  const key = JSON.stringify([viewer, bot, generation]);
  useEffect(() => {
    const change = () => refresh(v => v + 1);
    window.addEventListener("storage", change);
    return () => window.removeEventListener("storage", change);
  }, []);
  useEffect(() => { setDialogKey(null); setPreview(null); }, [key]);
  const open = dialogKey === key;
  const saved = viewer && bot ? resolveWallpaper(storage(), identity) : DEFAULT_WALLPAPER;
  return {
    identity, labels: wallpaperLabels(locale), value: open && preview ? preview : saved,
    available: !!viewer && !!bot, open,
    show: () => setDialogKey(key), close: () => { setDialogKey(null); setPreview(null); },
    preview: (value: Wallpaper | undefined) => setPreview(value ?? null),
    save: (scope: WallpaperScope, value: Wallpaper | undefined) => {
      if (!writeWallpaper(storage(), identity, scope, value)) return false;
      refresh(v => v + 1); setDialogKey(null); setPreview(null); return true;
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
  return <div className="chat-wallpaper-layer" data-asset={value.asset ?? "companions"} style={style} aria-hidden="true">
    <img src={media.poster} alt="" draggable={false} />
    {animate && <video key={media.video} src={media.video} poster={media.poster} autoPlay muted loop playsInline preload="none" tabIndex={-1} onError={() => setFailed(true)} />}
    <span className="chat-wallpaper-scrim" />
  </div>;
}

export function ChatWallpaperDialog({ identity, onClose, onSave, onPreview }: {
  identity: WallpaperIdentity; onClose: () => void;
  onSave: (scope: WallpaperScope, value: Wallpaper | undefined) => boolean;
  onPreview?: (value: Wallpaper | undefined) => void;
}) {
  const locale = useStore(s => s.locale);
  const l = wallpaperLabels(locale);
  const [scope, setScope] = useState<WallpaperScope>("conversation");
  const [draft, setDraft] = useState<Wallpaper | undefined>(() => readWallpaper(storage(), identity, "conversation"));
  const [error, setError] = useState(false);
  useEffect(() => { onPreview?.(draft); }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectScope = (next: WallpaperScope) => { setScope(next); setDraft(readWallpaper(storage(), identity, next)); setError(false); };
  const current = draft ?? DEFAULT_WALLPAPER;
  const pickAsset = (asset: WallpaperAsset | "none") => setDraft(asset === "none" ? { ...current, kind: "none" }
    : { ...current, asset, kind: current.kind === "none" ? "image" : current.kind });
  const tileName = (asset: WallpaperAsset) => asset === "companions" ? l[16] : asset === "light" ? l[17] : l[18];
  const scopes: [WallpaperScope, string][] = [["conversation", l[3]], ["agent", l[4]], ["global", l[5]]];
  const on = current.kind !== "none";
  return <Modal title={l[0]} onClose={onClose} size="sm" className="xfield-wallpaper-modal">
    <div className="wallpaper-settings">
      <div className="wallpaper-tiles" role="radiogroup" aria-label={l[21]}>
        <button type="button" role="radio" aria-checked={!on} className="wallpaper-tile is-none" onClick={() => pickAsset("none")}>
          <span className="wallpaper-tile-pic" /><span>{l[7]}</span>
        </button>
        {WALLPAPER_ASSETS.map(asset => <button key={asset} type="button" role="radio" aria-checked={on && (current.asset ?? "companions") === asset} className="wallpaper-tile" onClick={() => pickAsset(asset)}>
          <img className="wallpaper-tile-pic" src={wallpaperMedia(asset).poster} alt="" loading="lazy" />
          <span>{tileName(asset)}</span>
        </button>)}
      </div>
      {on && <>
        <div className="wallpaper-segment" role="radiogroup" aria-label={l[22]}>
          <button type="button" role="radio" aria-checked={current.kind === "image"} onClick={() => setDraft({ ...current, kind: "image" })}>{l[19]}</button>
          <button type="button" role="radio" aria-checked={current.kind === "video"} onClick={() => setDraft({ ...current, kind: "video" })}>{l[20]}</button>
        </div>
        <label className="wallpaper-range"><span><span>{l[10]}</span><output>{current.intensity} %</output></span>
          <input type="range" min="0" max="100" value={current.intensity} onChange={e => setDraft({ ...current, intensity: Number(e.target.value) })} /></label>
        <label className="wallpaper-range"><span><span>{l[11]}</span><output>{current.blur} px</output></span>
          <input type="range" min="0" max="16" value={current.blur} onChange={e => setDraft({ ...current, blur: Number(e.target.value) })} /></label>
        {current.kind === "video" && <p className="muted small">{l[15]}</p>}
      </>}
      <div className="wallpaper-scope" role="radiogroup" aria-label={l[2]}>
        {scopes.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={scope === id} onClick={() => selectScope(id)}>{label}</button>)}
        {scope !== "global" && draft !== undefined && <button type="button" className="wallpaper-inherit" onClick={() => setDraft(undefined)}>{l[6]}</button>}
      </div>
      <p className="muted small">{l[1]}</p>
      {error && <p role="alert">{l[14]}</p>}
      <div className="wallpaper-actions"><button type="button" className="btn" onClick={onClose}>{l[13]}</button><button type="button" className="btn btn-primary" onClick={() => setError(!onSave(scope, draft))}>{l[12]}</button></div>
    </div>
  </Modal>;
}
