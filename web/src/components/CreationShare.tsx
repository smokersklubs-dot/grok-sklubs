/**
 * « Partager » on a création's page (Pixel Close mockup 06-atelier: Partager beside the title). A création is shared
 * through the page it publishes, with the pages' existing sharing (server/src/routes.ts /pages, pageroutes.ts): its
 * address, who may open it (anyone with the link, or the owner only), and the shared pages settings for the rest
 * (signed links, new address). A création without a published page has nothing to share by link yet: the panel says so.
 */
import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { CreationDetail, SharedPage } from "../types";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";
import "./OwnerPages.css";

/** The published page of the current version (else of the cover), when there is one. */
export function sharedPageToken(cr: Pick<CreationDetail, "versions" | "currentVersionId" | "cover">): string | null {
  const current = cr.versions.find((v) => v.id === cr.currentVersionId);
  const page = current?.files.find((f) => f.kind === "page" && f.pageToken);
  return page?.pageToken ?? (cr.cover?.kind === "page" ? cr.cover.pageToken ?? null : null);
}

export function CreationShare({ cr }: { cr: CreationDetail }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const token = sharedPageToken(cr);
  return (
    <div className="creation-share">
      <button type="button" className="btn" aria-expanded={open} aria-controls="creation-share-panel" onClick={() => setOpen((v) => !v)}><Icon name="send" size={15} />{t("creation.share")}</button>
      {open && <div id="creation-share-panel" className="creation-share-panel" role="region" aria-label={t("creation.share")}>
        {token ? <SharePageLink token={token} /> : <p className="muted small">{t("creation.shareNone")}</p>}
        <button type="button" className="link small" onClick={() => useStore.getState().openAppSettings("pages")}>{t("creation.shareManage")}</button>
      </div>}
    </div>
  );
}

function SharePageLink({ token }: { token: string }) {
  const t = useT();
  const showToast = useStore((s) => s.showToast);
  const [page, setPage] = useState<SharedPage | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    api<{ pages: SharedPage[] }>("GET", "/pages").then((r) => !dead && setPage(r.pages.find((p) => p.token === token) ?? null), (e: unknown) => !dead && setError(errText(e)));
    return () => { dead = true; };
  }, [token]);
  if (error && page === undefined) return <ErrorNote>{error}</ErrorNote>;
  if (page === undefined) return <p className="muted small" role="status">…</p>;
  // A page of a bot shared with this account belongs to its owner: only they decide who may open it.
  if (page === null) return <p className="muted small">{t("creation.shareNotOwner")}</p>;
  const setVisibility = async (visibility: SharedPage["visibility"]) => {
    setBusy(true); setError(null);
    try { await api("PATCH", `/pages/${encodeURIComponent(token)}`, { visibility }); setPage({ ...page, visibility }); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(page.url); showToast(t("common.copied")); } catch (e) { setError(errText(e)); }
  };
  return (
    <>
      <div className="creation-share-url">
        <input className="input" readOnly value={page.url} aria-label={page.title} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn-small btn-primary" onClick={() => void copy()}><Icon name="copy" size={14} />{t("pages.copy")}</button>
      </div>
      <fieldset className="creation-share-vis" disabled={busy}>
        <legend className="small">{t("pages.visibility")}</legend>
        {(["link", "private"] as const).map((v) => (
          <label key={v} className="check-row"><input type="radio" name={`share-${token}`} checked={page.visibility === v} onChange={() => void setVisibility(v)} />{t(`pages.vis.${v}`)}</label>
        ))}
      </fieldset>
      {error && <ErrorNote>{error}</ErrorNote>}
    </>
  );
}
