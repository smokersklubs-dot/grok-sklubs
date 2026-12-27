import { useEffect, useMemo, useState } from "react";
import { enc, errText } from "../api";
import { tn, useT } from "../i18n";
import { diffStats, foldDiff, isEditable, lineDiff } from "../lib/atelier";
import { versionText } from "../lib/atelierApi";
import { dateTime, relTime } from "../lib/format";
import type { Atelier } from "../lib/useAtelier";
import { conflictOf, restoreCreationVersion } from "../lib/workApi";
import { useStore } from "../store";
import type { CreationDetail, CreationVersion, VersionFile } from "../types";
import { VersionFileView } from "./CreationVersion";
import { Icon } from "./Icon";
import { BotName } from "./WorkParts";
import { ErrorNote, Loading, useTick } from "./ui";

/**
 * The Atelier's « Versions » tab: the versions, newest first (author, date, summary), « Restaurer » an older one as a new
 * version (a 409 shows the newer one), and the comparison of two of them — or of a version and the person's draft —
 * stacked and readable on a phone: « Différences » (a line diff per text file, the unchanged parts folded) or one side
 * at a time (A / B toggle), never two thumbnails side by side.
 */
type Side = string; // a version id, or "draft"
type Mode = "diff" | "a" | "b";

export function AtelierVersions({ cr, a, shownId, onShow, onChange, compare, setCompare }: {
  cr: CreationDetail; a: Atelier; shownId: string | null; onShow: (id: string) => void; onChange: (c: CreationDetail) => void;
  compare: { a: Side; b: Side } | null; setCompare: (c: { a: Side; b: Side } | null) => void;
}) {
  const t = useT();
  const now = useTick(60_000);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ from: CreationVersion; latest: CreationVersion | null } | null>(null);
  const restore = async (v: CreationVersion, base: string | null) => {
    setBusy(v.id); setError(null);
    try { const r = await restoreCreationVersion(cr.id, v.id, base); onChange(r.creation); onShow(r.version.id); setConflict(null); useStore.getState().showToast(t("creation.restored", { n: v.n, m: r.version.n })); }
    catch (e) {
      const c = conflictOf(e);
      if (c?.code === "version_conflict") setConflict({ from: v, latest: c.latest }); else setError(errText(e));
    } finally { setBusy(null); }
  };
  const sourceZip = async (v: CreationVersion) => {
    const account=useStore.getState().user?.id;
    if(!account||!cr.access.owner||cr.kind!=="app"||busy)return;
    setBusy(v.id);setError(null);
    try{
      const res=await fetch(`/api/creations/${enc(cr.id)}/versions/${enc(v.id)}/source-package`,{credentials:"same-origin",headers:{"X-Sklubot-Account":account}});
      if(useStore.getState().user?.id!==account)return;
      if(!res.ok){setError(t(res.status===413?"creation.sourceZipLarge":res.status===429?"creation.sourceZipBusy":"creation.sourceZipUnavailable"));return;}
      if(res.headers.get("content-type")!=="application/zip")throw Error(t("creation.sourceZipUnavailable"));
      const blob=await res.blob();if(useStore.getState().user?.id!==account)return;
      const url=URL.createObjectURL(blob),link=document.createElement("a");
      link.href=url;link.download=`ollobu-source-v${v.n}.zip`;document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),2000);
    }catch{if(useStore.getState().user?.id===account)setError(t("creation.sourceZipUnavailable"));}
    finally{setBusy(null);}
  };
  const canCompare = cr.versions.length > 1 || a.dirty;
  const startCompare = (v: CreationVersion) => {
    // An older version against the current one; the current one against the draft (or the version before it).
    if (v.id !== cr.currentVersionId && cr.currentVersionId) return setCompare({ a: v.id, b: cr.currentVersionId });
    const prev = cr.versions.find((x) => x.id !== v.id);
    if (a.dirty) setCompare({ a: v.id, b: "draft" }); else if (prev) setCompare({ a: prev.id, b: v.id });
  };
  return (
    <div className="atelier-versions">
      {compare && <Compare cr={cr} a={a} sides={compare} onSides={setCompare} />}
      {conflict && (
        <div className="work-conflict" role="alert">
          <p className="work-conflict-head"><Icon name="alert" size={16} />{conflict.latest ? t("creation.conflict.version", { n: conflict.latest.n, who: conflict.latest.author.name }) : t("creation.conflict.versionNone")}</p>
          <div className="row-gap">
            {conflict.latest && <button type="button" className="btn btn-small" onClick={() => onShow(conflict.latest!.id)}>{t("creation.conflict.see", { n: conflict.latest.n })}</button>}
            <button type="button" className="btn btn-small btn-accent" disabled={!!busy} onClick={() => void restore(conflict.from, conflict.latest?.id ?? null)}>{t("creation.conflict.restoreAnyway", { n: conflict.from.n })}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConflict(null)}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {cr.kind==="app"&&cr.access.owner&&cr.versions.some(v=>v.files.length>0&&v.files.every(f=>f.kind==="library"))&&<p className="muted small">{t("creation.sourceZipNote")}</p>}
      {cr.versions.length ? (
        <ol className="version-list">
          {cr.versions.map((v) => {
            const current = v.id === cr.currentVersionId;
            return (
              <li key={v.id} className={`version-row${v.id === shownId ? " is-shown" : ""}`}>
                <button type="button" className="version-open" onClick={() => onShow(v.id)} aria-current={v.id === shownId ? "true" : undefined}>
                  <span className="version-n">v{v.n}</span>
                  <span className="version-text-col">
                    <span className="version-summary">{v.summary || t("creation.noSummary")}</span>
                    <span className="home-row-meta">
                      {v.author.kind === "bot" ? <BotName botId={v.author.id} size={16} /> : <span>{v.author.name}</span>} · <time dateTime={new Date(v.createdAt).toISOString()} title={dateTime(v.createdAt)}>{relTime(v.createdAt, now)}</time>
                      {v.files.length > 0 && <> · {tn("creation.files", v.files.length)}</>}
                    </span>
                  </span>
                  {current && <span className="status-chip is-info"><Icon name="star" size={13} />{t("creation.current")}</span>}
                </button>
                <span className="version-actions">
                  {cr.kind==="app"&&cr.access.owner&&v.files.length>0&&v.files.every(f=>f.kind==="library")&&<button type="button" className="btn btn-small btn-ghost" disabled={!!busy} title={t("creation.sourceZipNote")} onClick={()=>void sourceZip(v)}><Icon name="download" size={14}/>{t("creation.sourceZip")}<span className="sr-only"> — v{v.n}</span></button>}
                  {canCompare && <button type="button" className="btn btn-small btn-ghost" onClick={() => startCompare(v)}><Icon name="eye" size={14} />{t("atelier.compare")}<span className="sr-only"> — v{v.n}</span></button>}
                  {!current && cr.access.canEdit && (
                    <button type="button" className="btn btn-small btn-ghost" disabled={!!busy} onClick={() => void restore(v, cr.currentVersionId)}>
                      <Icon name="undo" size={14} />{t("creation.restore")}<span className="sr-only"> — v{v.n}</span>
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      ) : <p className="muted">{t("creations.noVersion")}</p>}
    </div>
  );
}

/** The comparison of two sides: their files, a diff per text file or one whole side at a time. */
function Compare({ cr, a, sides, onSides }: { cr: CreationDetail; a: Atelier; sides: { a: Side; b: Side }; onSides: (s: { a: Side; b: Side } | null) => void }) {
  const t = useT();
  const [mode, setMode] = useState<Mode>("diff");
  const [texts, setTexts] = useState<Record<string, string | null | { error: string }>>({});
  const versionOf = (s: Side): CreationVersion | null => (s === "draft" ? a.base : cr.versions.find((v) => v.id === s) ?? null);
  const filesOf = (s: Side): VersionFile[] => versionOf(s)?.files ?? [];
  const label = (s: Side) => (s === "draft" ? t("atelier.draft") : `v${versionOf(s)?.n ?? "?"}`);
  const paths = useMemo(() => [...new Set([...filesOf(sides.a), ...filesOf(sides.b)].map((f) => f.path))], [sides.a, sides.b, cr.versions, a.base]); // eslint-disable-line react-hooks/exhaustive-deps
  // The texts of each side's text files, as each version recorded them (the draft: as typed).
  useEffect(() => {
    let live = true;
    for (const s of [sides.a, sides.b]) {
      if (s === "draft") continue;
      for (const f of filesOf(s).filter(isEditable)) {
        const key = `${s}:${f.path}`;
        if (key in texts) continue;
        versionText(cr.id, s, f.path).then((r) => { if (live) setTexts((m) => ({ ...m, [key]: r.exact ? r.text : null })); }, (e: unknown) => { if (live) setTexts((m) => ({ ...m, [key]: { error: errText(e) } })); });
      }
    }
    return () => { live = false; };
  }, [sides.a, sides.b]); // eslint-disable-line react-hooks/exhaustive-deps
  const textAt = (s: Side, path: string): string | null | undefined | { error: string } => {
    const f = filesOf(s).find((x) => x.path === path);
    if (!f) return undefined;
    if (s === "draft") return a.textOf(path);
    return texts[`${s}:${path}`];
  };
  const options = [...(a.dirty ? [{ id: "draft", label: t("atelier.draft") }] : []), ...cr.versions.map((v) => ({ id: v.id, label: `v${v.n} — ${v.summary || t("creation.noSummary")}` }))];
  return (
    <section className="atelier-compare" aria-labelledby="atelier-compare-title">
      <header className="atelier-compare-head">
        <h3 id="atelier-compare-title"><Icon name="eye" size={16} />{t("atelier.compareTitle", { a: label(sides.a), b: label(sides.b) })}</h3>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => onSides(null)}>{t("common.close")}</button>
      </header>
      <div className="atelier-compare-pick">
        {(["a", "b"] as const).map((k) => (
          <label key={k} className="work-filter">
            <span className="work-filter-label">{k === "a" ? t("atelier.sideA") : t("atelier.sideB")}</span>
            <select className="input input-small" value={sides[k]} onChange={(e) => onSides({ ...sides, [k]: e.target.value })}>
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        ))}
        <div className="atelier-modes" role="group" aria-label={t("atelier.compareMode")}>
          {(["diff", "a", "b"] as const).map((m) => (
            <button key={m} type="button" className={`atelier-mode${mode === m ? " is-active" : ""}`} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === "diff" ? t("atelier.mode.diff") : m === "a" ? `${t("atelier.sideA")} · ${label(sides.a)}` : `${t("atelier.sideB")} · ${label(sides.b)}`}
            </button>
          ))}
        </div>
      </div>
      <ul className="atelier-diff-files">
        {paths.map((p) => {
          const fa = filesOf(sides.a).find((f) => f.path === p), fb = filesOf(sides.b).find((f) => f.path === p);
          return <li key={p}><FileCompare cr={cr} path={p} fa={fa} fb={fb} ta={textAt(sides.a, p)} tb={textAt(sides.b, p)} mode={mode} labels={[label(sides.a), label(sides.b)]} /></li>;
        })}
      </ul>
    </section>
  );
}

type TextState = string | null | undefined | { error: string };
const isText = (x: TextState): x is string => typeof x === "string";

function FileCompare({ cr, path, fa, fb, ta, tb, mode, labels }: { cr: CreationDetail; path: string; fa?: VersionFile; fb?: VersionFile; ta: TextState; tb: TextState; mode: Mode; labels: [string, string] }) {
  const t = useT();
  const text = (fa ? isEditable(fa) : true) && (fb ? isEditable(fb) : true);
  const diff = useMemo(() => (text && mode === "diff" && (isText(ta) || !fa) && (isText(tb) || !fb) ? lineDiff(isText(ta) ? ta : "", isText(tb) ? tb : "") : null), [text, mode, ta, tb, fa, fb]);
  const stats = diff ? diffStats(diff) : null;
  const status = !fa ? t("atelier.fileAdded") : !fb ? t("atelier.fileRemoved") : stats ? (stats.added || stats.removed ? t("atelier.diffStats", { added: stats.added, removed: stats.removed }) : t("atelier.same"))
    : sameRef(fa, fb) ? t("atelier.same") : t("atelier.fileChanged");
  const one = mode === "a" ? fa : mode === "b" ? fb : null;
  const oneText = mode === "a" ? ta : tb;
  const err = [ta, tb].find((x): x is { error: string } => !!x && typeof x === "object");
  return (
    <article className="atelier-diff-file">
      <header className="atelier-diff-head"><Icon name="file" size={14} /><span className="truncate atelier-diff-path">{path}</span><span className="muted small">{status}</span></header>
      {err && <ErrorNote>{err.error}</ErrorNote>}
      {mode === "diff" ? (
        diff ? <DiffView lines={diff} labels={labels} />
          : text && (ta === null || tb === null) ? <p className="muted small">{t("atelier.textLost")}</p>
          : text ? <Loading />
          : <p className="muted small">{t("atelier.useToggle")}</p>
      ) : !one ? <p className="muted small">{mode === "a" ? t("atelier.notInA") : t("atelier.notInB")}</p>
        : text ? (isText(oneText) ? <pre className="version-text"><code>{oneText}</code></pre> : oneText === null ? <p className="muted small">{t("atelier.textLost")}</p> : <Loading />)
        : <VersionFileView botId={cr.botId} creationId={cr.id} f={one} />}
    </article>
  );
}
const sameRef = (a: VersionFile, b: VersionFile) => a.kind === b.kind && a.digest === b.digest && a.pageVersion === b.pageVersion && a.renderId === b.renderId;

/** A stacked line diff: a sign, the line number and the text; long unchanged parts folded. */
function DiffView({ lines, labels }: { lines: ReturnType<typeof lineDiff>; labels: [string, string] }) {
  const t = useT();
  const chunks = foldDiff(lines);
  if (!lines.some((l) => l.op !== "same")) return null;
  return (
    <div className="atelier-diff" role="table" aria-label={t("atelier.diffLabel", { a: labels[0], b: labels[1] })}>
      {chunks.map((c, i) => c.kind === "fold" ? (
        <div key={i} className="atelier-diff-fold" role="row"><span role="cell">{tn("atelier.sameLines", c.count)}</span></div>
      ) : c.lines.map((l, j) => (
        <div key={`${i}-${j}`} className={`atelier-diff-line is-${l.op}`} role="row">
          <span className="atelier-diff-sign" role="cell" aria-label={l.op === "add" ? t("atelier.added") : l.op === "del" ? t("atelier.removed") : undefined}>{l.op === "add" ? "+" : l.op === "del" ? "−" : ""}</span>
          <span className="atelier-diff-n" role="cell">{l.op === "add" ? l.b : l.a}</span>
          <code className="atelier-diff-text" role="cell">{l.text || " "}</code>
        </div>
      )))}
    </div>
  );
}
