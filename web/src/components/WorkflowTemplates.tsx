import { useEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import type { WorkflowDraft } from "../../../server/src/workflow-draft.js";
import { exportWorkflow, importWorkflow } from "./workflowExchange";

type Stored = { draft: WorkflowDraft; revision: number; createdAt: number; updatedAt: number };
type Template = { id: string; name: string; description: string; category: string; needs: string[]; nodes: WorkflowDraft["nodes"] };
type Props = { accountId: string; disabled: boolean; current: WorkflowDraft | null; onCreated: (item: Stored, notice: string) => void; onError: (message: string) => void };

/** « Modèles » (ready-made workflows), plus import from and export to a JSON file. */
export function WorkflowTemplates({ accountId, disabled, current, onCreated, onError }: Props) {
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open || templates) return;
    const c = new AbortController();
    api<{ templates: Template[] }>("GET", "/workflow-templates", undefined, c.signal, accountId).then((r) => setTemplates(r.templates)).catch((e) => { if (!c.signal.aborted) onError(errText(e)); });
    return () => c.abort();
  }, [open, templates, accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function use(t: Template) {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const r = await api<{ item: Stored }>("POST", "/workflow-templates/use", { template: t.id }, undefined, accountId);
      onCreated(r.item, `Modèle « ${t.name} » copié dans un nouveau workflow.${t.needs.length ? " À compléter : " + t.needs.join(", ") + "." : ""}`);
      setOpen(false);
    } catch (e) { onError(errText(e)); } finally { setBusy(false); }
  }
  async function load(f: File) {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const draft = importWorkflow(await f.text(), accountId);
      const r = await api<{ item: Stored }>("POST", "/workflow-drafts", draft, undefined, accountId);
      onCreated(r.item, `Workflow importé depuis « ${f.name.slice(0, 80)} ». Rattache les clés des appels à un service si besoin.`);
    } catch (e) { onError(errText(e)); } finally { setBusy(false); if (file.current) file.current.value = ""; }
  }
  function download() {
    if (!current) return;
    const url = URL.createObjectURL(new Blob([exportWorkflow(current)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = `workflow-${(current.nodes[0]?.label || current.id).replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40)}.json`;
    document.body.append(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <>
    <div className="wf-actions">
      <button type="button" className="btn" aria-expanded={open} disabled={disabled} onClick={() => setOpen((v) => !v)}>Modèles</button>
      <button type="button" className="btn" disabled={disabled || busy} onClick={() => file.current?.click()}>Importer</button>
      <button type="button" className="btn" disabled={!current} onClick={download}>Exporter</button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); }}/>
    </div>
    {open && <section className="wf-templates" aria-label="Modèles de workflows">
      <h3>Modèles prêts à l’emploi</h3>
      <p>Chaque modèle crée un nouveau workflow que tu peux modifier. Les services publics utilisés (Open-Meteo, Frankfurter) sont gratuits et sans clé.</p>
      {!templates ? <p role="status">Chargement…</p> : <ul>{templates.map((t) => <li key={t.id} className="wf-template">
        <small>{t.category} · {t.nodes.length} blocs</small>
        <strong>{t.name}</strong>
        <p>{t.description}</p>
        {t.needs.length > 0 && <p className="wf-http-note">À compléter : {t.needs.join(", ")}</p>}
        <button type="button" className="btn btn-small" disabled={busy || disabled} onClick={() => void use(t)}>Utiliser ce modèle</button>
      </li>)}</ul>}
    </section>}
  </>;
}
