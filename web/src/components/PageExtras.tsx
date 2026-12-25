import { useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { ErrorNote, Loading, Modal } from "./ui";
import { diffRemarkMessage, REMARK_MAX, type DiffPick } from "../lib/remarks";
import { quickSend } from "../lib/quicksend";
import "./Comfort7.css";
import "./Remarks.css";

interface DiffLine { op: "same" | "add" | "del" | "fold"; text: string; a?: number; b?: number; count?: number }
interface Diff { lines: DiffLine[]; added: number; removed: number; truncated: boolean }

/** L157 « Comparer »: what changed between a version and the current page (or two versions), line by line. */
export function PageDiffButton({ token, from, n, botId, title }: { token: string; from: number; n: number; botId?: string; title?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ html: Diff; files: (Diff & { name: string })[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const show = () => {
    setOpen(true); setError(null);
    api<{ html: Diff; files: (Diff & { name: string })[] }>("GET", `/pages/${encodeURIComponent(token)}/diff?from=${from}&to=current`).then(setData, (e) => setError(errText(e)));
  };
  return (
    <>
      <button type="button" className="btn btn-small" onClick={show}><Icon name="history" size={13} /> {t("c7.page.compare")}</button>
      {open && (
        <Modal title={t("c7.page.diffTitle", { n })} onClose={() => setOpen(false)} size="xl">
          <div className="modal-body">
            <ErrorNote>{error}</ErrorNote>
            {!data && !error && <Loading />}
            {data && <>
              {botId && <p className="muted small">{t("remarks.diffHint")}</p>}
              <DiffView name="index.html" d={data.html} botId={botId} title={title} />
              {data.files.map((f) => <DiffView key={f.name} name={f.name} d={f} botId={botId} title={title} />)}
            </>}
          </div>
        </Modal>
      )}
    </>
  );
}

/**
 * One file's changes. With `botId` (« Relecture », idea from Orca's annotated diff review, no code reused): a click on
 * an added or removed line picks it (again: unpicks it); a box then takes one remark for the picked lines, and
 * « Envoyer » sends the page, the file, those lines and the remark to the bot that made the page (lib/remarks.ts).
 */
function DiffView({ name, d, botId, title }: { name: string; d: Diff; botId?: string; title?: string }) {
  const t = useT();
  const [picked, setPicked] = useState<number[]>([]);
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i].sort((a, b) => a - b)));
  const send = async () => {
    if (!botId) return;
    const lines: DiffPick[] = picked.map((i) => d.lines[i]).filter((l) => l && (l.op === "add" || l.op === "del"))
      .map((l) => ({ op: l.op as "add" | "del", text: l.text, line: l.op === "add" ? l.b : l.a }));
    const text = diffRemarkMessage(t("remarks.diffHead", { title: title ?? "" }), name, lines, remark);
    if (!text) return;
    setBusy(true);
    const ok = await quickSend(botId, text);
    setBusy(false);
    if (ok) { setPicked([]); setRemark(""); useStore.getState().showToast(t("passage.sent")); }
  };
  return (
    <section className="diff" aria-label={name}>
      <p className="diff-head small"><strong>{name}</strong> <span className="diff-add">+{d.added}</span> <span className="diff-del">−{d.removed}</span>{d.truncated && <span className="muted"> · {t("c7.page.diffCut")}</span>}</p>
      {d.added + d.removed === 0 ? <p className="muted small">{t("c7.page.same")}</p> : (
        <pre className="diff-body">{d.lines.map((l, i) => l.op === "fold"
          ? <span key={i} className="diff-fold">{t("c7.page.fold", { n: l.count ?? 0 })}{"\n"}</span>
          : botId && l.op !== "same"
            ? <span key={i} role="button" tabIndex={0} aria-pressed={picked.includes(i)} className={`diff-${l.op} diff-pick${picked.includes(i) ? " is-picked" : ""}`} onClick={() => toggle(i)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(i); } }}><span className="diff-sign" aria-label={l.op === "add" ? t("c7.page.added") : t("c7.page.removed")}>{l.op === "add" ? "+" : "−"}</span>{l.text}{"\n"}</span>
            : <span key={i} className={`diff-${l.op}`}><span className="diff-sign" aria-label={l.op === "add" ? t("c7.page.added") : l.op === "del" ? t("c7.page.removed") : undefined}>{l.op === "add" ? "+" : l.op === "del" ? "−" : " "}</span>{l.text}{"\n"}</span>)}</pre>
      )}
      {botId && picked.length > 0 && (
        <form className="remark-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea className="input remark-input" autoFocus rows={2} maxLength={REMARK_MAX} value={remark} placeholder={t("remarks.diffPlaceholder", { n: picked.length })} aria-label={t("remarks.diffPlaceholder", { n: picked.length })} onChange={(e) => setRemark(e.target.value)} />
          <div className="remark-actions">
            <button type="button" className="btn btn-small btn-ghost" onClick={() => { setPicked([]); setRemark(""); }}>{t("common.cancel")}</button>
            <button type="submit" className="btn btn-small btn-accent" disabled={busy || !remark.trim()}>{t("passage.send")}</button>
          </div>
        </form>
      )}
    </section>
  );
}

/** L157: one HTML file that opens offline, an A4 sheet to save as PDF, a picture of the whole page or of one element
 * (`capture`: only where the server has a browser). */
export function PageExports({ token, title, capture }: { token: string; title: string; capture: boolean }) {
  const t = useT();
  const [capturing, setCapturing] = useState(false);
  const [selector, setSelector] = useState("");
  const [dark, setDark] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enc = encodeURIComponent(token);
  const take = async () => {
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/pages/${enc}/capture`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ selector, dark, width: 1280 }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = `${title.replace(/[^\w-]+/g, "-").slice(0, 60) || "page"}.png`; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      useStore.getState().showToast(t("c7.page.captured"));
      setCapturing(false);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <div className="page-exports">
      <a className="btn btn-small" href={`/api/pages/${enc}/standalone`} download><Icon name="download" size={13} /> {t("c7.page.standalone")}</a>
      <a className="btn btn-small" href={`/api/pages/${enc}/a4`} target="_blank" rel="noopener noreferrer"><Icon name="file" size={13} /> {t("c7.page.a4")}</a>
      {capture && <button type="button" className="btn btn-small" aria-expanded={capturing} onClick={() => setCapturing((v) => !v)}><Icon name="image" size={13} /> {t("c7.page.capture")}</button>}
      {capture && capturing && (
        <div className="page-capture">
          <label className="small">{t("c7.page.selector")}<input className="input" value={selector} maxLength={200} placeholder={t("c7.page.selectorPh")} onChange={(e) => setSelector(e.target.value)} /></label>
          <label className="small toggle-line"><input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} /> {t("c7.page.dark")}</label>
          <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => void take()}>{busy ? "…" : t(selector.trim() ? "c7.page.captureEl" : "c7.page.captureFull")}</button>
        </div>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </div>
  );
}
