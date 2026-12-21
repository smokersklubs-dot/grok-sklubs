import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useStore } from "../store";
import { useMedia } from "../lib/useMedia";
import { DEFAULT_WALLPAPER, WALLPAPER_ASSETS, wallpaperMedia, type WallpaperAsset, readWallpaper, resolveWallpaper, writeWallpaper, type Wallpaper, type WallpaperIdentity, type WallpaperScope } from "../lib/chatWallpaper";
import { wallpaperLabels } from "../lib/wallpaperLabels";
import { onCustomChange, prepareWallpaper, readCustom, removeCustom, saveCustom, WallpaperPrepareError, type CustomWallpaper } from "../lib/wallpaperUpload";
import { Icon } from "./Icon";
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

/** « Mon fond »: the viewer's own photo or video, read from this device, with object URLs revoked when it changes. */
export function useCustomWallpaper(viewer: string) {
  const [state, setState] = useState<{ data: CustomWallpaper; media: string; poster: string } | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => onCustomChange(() => setVersion(v => v + 1)), []);
  useEffect(() => {
    let live = true; let made: { media: string; poster: string } | null = null;
    readCustom(viewer).then(data => {
      if (!live) return;
      if (!data) { setState(null); return; }
      made = { media: URL.createObjectURL(data.media), poster: URL.createObjectURL(data.poster) };
      setState({ data, ...made });
    });
    return () => { live = false; if (made) { URL.revokeObjectURL(made.media); URL.revokeObjectURL(made.poster); } };
  }, [viewer, version]);
  return state;
}

const PAUSE_KEY = "sklubot.wallpaper.paused.v1";
function readPaused() { try { return storage()?.getItem(PAUSE_KEY) === "1"; } catch { return false; } }
function writePaused(v: boolean) { try { if (v) storage()?.setItem(PAUSE_KEY, "1"); else storage()?.removeItem(PAUSE_KEY); } catch { /* a convenience only */ } }

export function ChatWallpaperLayer({ value, active, viewer = "", quiet = false }: { value: Wallpaper; active: boolean; viewer?: string; quiet?: boolean }) {
  const custom = useCustomWallpaper(value.asset === "custom" ? viewer : "");
  const locale = useStore(s => s.locale);
  const [paused, setPaused] = useState(readPaused);
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const reducedData = useMedia("(prefers-reduced-data: reduce)");
  const highContrast = useMedia("(forced-colors: active)");
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [saveData, setSaveData] = useState(dataSaving);
  const [failed, setFailed] = useState(false);
  const builtin = wallpaperMedia(value.asset === "custom" ? undefined : value.asset);
  const media = value.asset === "custom"
    ? { poster: custom ? (custom.data.kind === "image" ? custom.media : custom.poster) : "", video: custom?.data.kind === "video" ? custom.media : "" }
    : builtin;
  useEffect(() => { setFailed(false); }, [media.video]);
  useEffect(() => {
    const sync = () => { setVisible(document.visibilityState === "visible"); setSaveData(dataSaving()); };
    document.addEventListener("visibilitychange", sync);
    const connection = (navigator as Navigator & { connection?: EventTarget }).connection;
    connection?.addEventListener("change", sync);
    return () => { document.removeEventListener("visibilitychange", sync); connection?.removeEventListener("change", sync); };
  }, []);
  if (!active || value.kind === "none" || highContrast || !media.poster) return null;
  const moving = value.kind === "video" && !!media.video && !reduced && !reducedData && !saveData && !failed && value.intensity > 0;
  const animate = moving && visible && !paused;
  const l = wallpaperLabels(locale);
  const toggle = () => { setPaused(!paused); writePaused(!paused); };
  const style = { "--wallpaper-opacity": value.intensity / 100, "--wallpaper-blur": value.blur + "px" } as CSSProperties;
  return <>
    <div className={`chat-wallpaper-layer${quiet ? " is-quiet" : ""}`} data-asset={value.asset ?? "companions"} style={style} aria-hidden="true">
      <img src={media.poster} alt="" draggable={false} />
      {animate && <video key={media.video} src={media.video} poster={media.poster} autoPlay muted loop playsInline preload="none" tabIndex={-1} onError={() => setFailed(true)} />}
      <span className="chat-wallpaper-scrim" />
    </div>
    {moving && <button type="button" className="chat-wallpaper-pause" aria-pressed={paused} aria-label={paused ? l[32] : l[31]} title={paused ? l[32] : l[31]} onClick={toggle}>
      <Icon name={paused ? "play" : "pause"} size={14} />
    </button>}
  </>;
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
  const custom = useCustomWallpaper(identity.viewer);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<number | null>(null); // preparation progress, 0..1
  const [uploadError, setUploadError] = useState("");
  useEffect(() => { onPreview?.(draft); }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectScope = (next: WallpaperScope) => { setScope(next); setDraft(readWallpaper(storage(), identity, next)); setError(false); };
  const current = draft ?? DEFAULT_WALLPAPER;
  const pickAsset = (asset: WallpaperAsset | "none") => setDraft(asset === "none" ? { ...current, kind: "none" }
    : asset === "custom" ? { ...current, asset, kind: custom?.data.kind === "video" ? "video" : "image" }
    : { ...current, asset, kind: current.kind === "none" ? "image" : current.kind });
  const upload = async (picked: File | undefined) => {
    if (!picked) return;
    setUploadError(""); setBusy(0);
    try {
      const prepared = await prepareWallpaper(picked, p => setBusy(p));
      if (!await saveCustom(identity.viewer, prepared)) { setUploadError(l[14]); return; }
      setDraft({ ...current, asset: "custom", kind: prepared.kind, intensity: current.kind === "none" ? 85 : current.intensity });
    } catch (e) {
      const code = e instanceof WallpaperPrepareError ? e.code : "unreadable";
      setUploadError(code === "too-large" ? l[30] : l[29]);
    } finally { setBusy(null); if (file.current) file.current.value = ""; }
  };
  const remove = async () => {
    await removeCustom(identity.viewer);
    if (current.asset === "custom") setDraft({ ...current, kind: "none", asset: undefined });
  };
  const tileName = (asset: WallpaperAsset) => asset === "companions" ? l[16] : asset === "light" ? l[17] : l[18];
  const scopes: [WallpaperScope, string][] = [["conversation", l[3]], ["agent", l[4]], ["global", l[5]]];
  const on = current.kind !== "none";
  const customOn = on && current.asset === "custom";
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
        {custom
          ? <button type="button" role="radio" aria-checked={customOn} className="wallpaper-tile is-custom" onClick={() => pickAsset("custom")}>
              <img className="wallpaper-tile-pic" src={custom.poster} alt="" />
              <span>{l[23]}</span>
            </button>
          : <button type="button" className="wallpaper-tile is-add" onClick={() => file.current?.click()} disabled={busy !== null}>
              <span className="wallpaper-tile-pic"><Icon name="plus" size={20} /></span>
              <span>{l[23]}</span>
            </button>}
      </div>
      <input ref={file} type="file" hidden accept="image/*,video/mp4,video/webm,video/quicktime,.mov,.m4v" onChange={e => void upload(e.target.files?.[0])} />
      <div className="wallpaper-own">
        {busy !== null
          ? <p className="wallpaper-busy" role="status"><span className="wallpaper-busy-bar"><span style={{ width: `${Math.round(busy * 100)}%` }} /></span>{l[27]} {Math.round(busy * 100)} %</p>
          : <div className="wallpaper-own-actions">
              <button type="button" className="btn btn-small" onClick={() => file.current?.click()}><Icon name={custom ? "refresh" : "upload"} size={14} /> {custom ? l[25] : l[24]}</button>
              {custom && <button type="button" className="btn btn-small btn-ghost" onClick={() => void remove()}>{l[26]}</button>}
            </div>}
        <p className="muted small">{l[28]}</p>
        {uploadError && <p role="alert" className="wallpaper-error">{uploadError}</p>}
      </div>
      {on && <>
        {!(customOn && custom?.data.kind === "image") && <div className="wallpaper-segment" role="radiogroup" aria-label={l[22]}>
          <button type="button" role="radio" aria-checked={current.kind === "image"} onClick={() => setDraft({ ...current, kind: "image" })}>{l[19]}</button>
          <button type="button" role="radio" aria-checked={current.kind === "video"} onClick={() => setDraft({ ...current, kind: "video" })}>{l[20]}</button>
        </div>}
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
