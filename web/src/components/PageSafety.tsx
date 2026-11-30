import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote } from "./ui";
import "./PageSafety.css";

/* A page's safety, in its editor (Settings → Pages and the workshop panel), server/src/pageroutes.ts:
   - S1: the copy in the bot's files was changed outside the workshop → the live page did not move; the owner may make
     that copy a new version (theirs);
   - S3: a legacy page still loads files from other sites → it keeps its former rules; the owner applies the strict ones
     once it has been redone;
   - S4: its signed addresses still valid, each revocable on its own (and all at once). */

interface Safety { library: "changed" | "missing" | null; legacy: string[] | null }
interface Link { id: string; kind: "page" | "version"; versionId: number | null; createdAt: number; expiresAt: number }
const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

export function PageSafety({ token, links = true }: { token: string; links?: boolean }) {
  const t = useT();
  const showToast = useStore((s) => s.showToast);
  const revision = useStore((s) => s.pageChanges[token] ?? 0);
  const [state, setState] = useState<Safety | null>(null);
  const [list, setList] = useState<Link[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const enc = encodeURIComponent(token);
  useEffect(() => {
    let dead = false;
    api<Safety>("GET", `/pages/${enc}/versions`).then((r) => !dead && setState({ library: r.library ?? null, legacy: r.legacy ?? null }), () => undefined);
    return () => { dead = true; };
  }, [enc, revision, tick]);
  useEffect(() => {
    if (!open) return;
    let dead = false;
    api<{ links: Link[] }>("GET", `/pages/${enc}/links`).then((r) => !dead && setList(r.links ?? []), (e: unknown) => !dead && setError(errText(e)));
    return () => { dead = true; };
  }, [open, enc, tick]);
  const act = async (path: string, done: Key) => {
    setError(null);
    try { await api("POST", `/pages/${enc}${path}`); showToast(t(done)); setTick((x) => x + 1); } catch (e) { setError(errText(e)); }
  };
  return (
    <div className="page-safety">
      {state?.library === "changed" && (
        <div className="callout is-warn page-safety-note" role="status">
          <Icon name="alert" size={15} />
          <div className="page-safety-text">
            <span>{t("pages.libraryChanged")}</span>
            <ConfirmButton className="btn btn-small" label={t("pages.libraryMake")} confirmLabel={t("pages.libraryConfirm")} busyLabel="…" onConfirm={() => act("/library-version", "pages.libraryDone")} />
          </div>
        </div>
      )}
      {state?.legacy && (
        <div className="callout is-warn page-safety-note" role="status">
          <Icon name="alert" size={15} />
          <div className="page-safety-text">
            <span>{t("pages.legacy", { hosts: state.legacy.join(", ") })}</span>
            <ConfirmButton className="btn btn-small" label={t("pages.legacyApply")} confirmLabel={t("pages.legacyConfirm")} busyLabel="…" onConfirm={() => act("/strict", "pages.legacyDone")} />
          </div>
        </div>
      )}
      {links && (
        <>
          <button type="button" className="link small page-safety-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <Icon name="lock" size={12} /> {t("pages.links", { n: list?.length ?? "…" })}
          </button>
          {open && list && (
            <div className="page-safety-links">
              <p className="muted small">{t("pages.linksIntro")}</p>
              {list.length === 0 ? <p className="muted small">{t("pages.linksNone")}</p> : (
                <ul className="page-safety-list">
                  {list.map((l) => (
                    <li key={l.id} className="page-safety-link">
                      <span className="page-safety-link-text">{t(l.kind === "page" ? "pages.link.page" : "pages.link.version")} · <span className="muted">{t("pages.link.until", { time: time(l.expiresAt) })}</span></span>
                      <button type="button" className="btn btn-small" onClick={() => void act(`/links/${l.id}/revoke`, "pages.linkRevoked")}>{t("pages.linkRevoke")}</button>
                    </li>
                  ))}
                </ul>
              )}
              {list.length > 1 && <ConfirmButton className="btn btn-small btn-ghost-danger" label={t("pages.linksRevokeAll")} confirmLabel={t("pages.linksRevokeAllConfirm")} busyLabel="…" onConfirm={() => act("/links/all/revoke", "pages.linkRevoked")} />}
            </div>
          )}
        </>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </div>
  );
}
