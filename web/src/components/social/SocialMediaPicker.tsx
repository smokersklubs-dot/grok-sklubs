/**
 * Social Studio — choosing media: the images and videos already in the bots' libraries (their creations), or an https
 * address. A chosen library file gets an unguessable link the networks fetch it from (Instagram, Threads, TikTok,
 * Pinterest pull media by URL); nothing is uploaded anywhere before the owner approves and the post goes out.
 */
import { useEffect, useRef, useState } from "react";
import { errText } from "../../api";
import { useSocialApi } from "./socialApi";
import { useT } from "../../i18n";
import { Icon } from "../Icon";
import { EmptyState } from "./SocialBits";
import type { LibraryFile, MediaRow } from "./socialApi";

export function SocialMediaPicker({ onPick, onClose, remoteEnabled, onBusyChange }: { onPick: (m: MediaRow) => void; onClose: () => void; remoteEnabled:boolean; onBusyChange?: (busy:boolean)=>void }) {
  const t = useT();
  const api=useSocialApi();
  const [files, setFiles] = useState<LibraryFile[] | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight=useRef(false);
  const alive=useRef(true), busyChange=useRef(onBusyChange); busyChange.current=onBusyChange;
  useEffect(() => { let active=true;alive.current=true;api<{ files: LibraryFile[] }>("GET", "/social/library").then(r=>{if(active)setFiles(r.files)}).catch(e=>{if(active)setError(errText(e))});return()=>{active=false;alive.current=false;if(inFlight.current)busyChange.current?.(false)}; }, []);
  const add = async (body: Record<string, string>) => {
    if(inFlight.current)return;inFlight.current=true;setBusy(true);busyChange.current?.(true);setError("");
    try { const r = await api<{ media: MediaRow }>("POST", "/social/media", body); if(alive.current)onPick(r.media); } catch (e) { if(alive.current)setError(errText(e)); } finally { inFlight.current=false;if(alive.current){setBusy(false);busyChange.current?.(false);} }
  };
  return (
    <div className="sx-picker" role="group" aria-labelledby="sx-picker-title">
      <div className="home-section-head">
        <h3 id="sx-picker-title"><Icon name="image" size={16} />{t("social.media.title")}</h3>
        <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={onClose}>{t("common.close")}</button>
      </div>
      {error && <p className="sx-error" role="alert">{error}</p>}
      {files === null ? <p className="muted">{t("social.loading")}</p> : files.length === 0
        ? <EmptyState icon="image" title={t("social.media.empty")} text={t("social.media.emptyText")} />
        : (
          <ul className="sx-picker-grid">
            {files.map((f) => (
              <li key={f.botId + f.path}>
                <button type="button" className="sx-picker-item" disabled={busy} onClick={() => void add({ botId: f.botId, path: f.path })}>
                  {f.kind === "image"
                    ? <img src={`/api/bots/${encodeURIComponent(f.botId)}/files/view?path=${encodeURIComponent(f.path)}`} alt="" loading="lazy" />
                    : <span className="sx-picker-video"><Icon name="film" size={22} /></span>}
                  <span className="sx-picker-name">{f.name}</span>
                  <small>{f.botName} · {Math.max(1, Math.round(f.size / 1024))} Ko</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      {!remoteEnabled&&<p className="muted">{t("social.localMediaUnavailable")}</p>}
      {remoteEnabled && <form className="sx-picker-url" onSubmit={(e) => { e.preventDefault(); if (remoteEnabled&&url.trim()) void add({ url: url.trim() }); }}>
        <label className="sx-field">
          <span>{t("social.media.url")}</span>
          <input className="input" disabled={!remoteEnabled} type="url" inputMode="url" placeholder="https://…/image.jpg" value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-small" disabled={!remoteEnabled||busy || !url.trim()}>{t("social.media.addUrl")}</button>
      </form>}
    </div>
  );
}
