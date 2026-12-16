import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { api, errText } from "../api";
import { Icon } from "./Icon";

type Shared = { token: string; url: string; visibility: "link" | "private" };

/**
 * « Partager » in the editor's top bar: the montage's page is either open to anyone with its link or private, and its
 * address can be copied. The same page and setting as « Pages » in the settings (PATCH /pages/:token).
 */
export function StudioShare({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Shared | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    void (async () => {
      try {
        const { projects } = await api<{ projects: { token: string; name: string }[] }>("GET", "/video-studio/projects", undefined, controller.signal);
        const token = projects.find(p => p.name === name)?.token;
        const { pages } = await api<{ pages: Shared[] }>("GET", "/pages", undefined, controller.signal);
        if (!controller.signal.aborted) setPage(pages.find(p => p.token === token) ?? null);
      } catch (e) { if (!controller.signal.aborted) { setError(errText(e)); setPage(null); } }
    })();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => { controller.abort(); document.removeEventListener("pointerdown", away); };
  }, [open, name]);
  const set = async (visibility: Shared["visibility"]) => {
    if (!page) return;
    try { await api("PATCH", "/pages/" + encodeURIComponent(page.token), { visibility }); setPage({ ...page, visibility }); }
    catch (e) { setError(errText(e)); }
  };
  return <div className="studio-share" ref={box} onKeyDown={e => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}>
    <button type="button" className="btn btn-small studio-share-btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(o => !o)}>{tr("studio.share.button")}</button>
    {open && <div className="studio-share-panel" role="dialog" aria-label={tr("studio.share.button")}>
      {page === undefined ? <p role="status">{tr("common.loading")}</p>
        : !page ? <p role="alert">{error || tr("studio.share.none")}</p>
        : <>
          <div className="studio-share-choice" role="radiogroup" aria-label={tr("studio.share.who")}>
            {(["link", "private"] as const).map(v => <button key={v} type="button" role="radio" aria-checked={page.visibility === v} onClick={() => void set(v)}>
              <Icon name={v === "link" ? "globe" : "lock"} size={15} /><span>{tr(`studio.share.${v}`)}</span></button>)}
          </div>
          {page.visibility === "link" && <div className="studio-share-link">
            <input readOnly value={page.url} aria-label={tr("studio.share.address")} onFocus={e => e.currentTarget.select()} />
            <button type="button" className="btn btn-small btn-primary" onClick={() => { navigator.clipboard ? navigator.clipboard.writeText(page.url).then(() => { setError(""); setCopied(true); setTimeout(() => setCopied(false), 1600); }, () => setError(tr("routine.copyFailed"))) : setError(tr("routine.copyFailed")); }}>
              {tr(copied ? "studio.share.copied" : "studio.share.copy")}</button>
          </div>}
          {error && <p role="alert">{error}</p>}
        </>}
    </div>}
  </div>;
}
