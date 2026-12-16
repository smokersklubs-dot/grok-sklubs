import { useEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import { t as tr, useT } from "../i18n";
import type { WorkflowDraft } from "../../../server/src/workflow-draft.js";

type Stored = { draft: WorkflowDraft; revision: number; createdAt: number; updatedAt: number };
type Template = { id: string; name: string; description: string; category: string; needs: string[]; nodes: WorkflowDraft["nodes"] };
type Props = { accountId: string; disabled: boolean; current: WorkflowDraft | null; onCreated: (item: Stored, notice: string) => void; onError: (message: string) => void };

export const EXPORT_FORMAT = "sklubot-workflow";
const uuid = () => crypto.randomUUID().replace(/-/g, "");

/** The file written by « Exporter »: the graph only; saved keys stay on the server, so their references are removed. */
export function exportWorkflow(draft: WorkflowDraft): string {
  const nodes = draft.nodes.map((n) => {
    const op = n.config?.operation as Record<string, unknown> | undefined;
    if (!op || op.kind !== "http" || !("credentialId" in op)) return n;
    const { credentialId: _drop, ...rest } = op;
    return { ...n, config: { ...n.config, operation: rest } };
  });
  return JSON.stringify({ format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(), nodes, edges: draft.edges }, null, 2);
}
/** Reads an exported file (or a bare {nodes, edges}) into a new draft for this account; the server validates it. */
export function importWorkflow(text: string, ownerId: string): WorkflowDraft {
  if (text.length > 500_000) throw Error(tr("workflow.templates.fileTooBig"));
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw Error(tr("workflow.templates.notJson")); }
  const o = data as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.nodes) || !Array.isArray(o.edges)) throw Error(tr("workflow.templates.noWorkflow"));
  if (o.format !== undefined && o.format !== EXPORT_FORMAT) throw Error(tr("workflow.templates.unknownFormat"));
  return { id: "wf_" + uuid(), ownerId, version: 1, status: "draft", nodes: o.nodes as WorkflowDraft["nodes"], edges: o.edges as WorkflowDraft["edges"] };
}

/** « Modèles » (ready-made workflows), plus import from and export to a JSON file. */
export function WorkflowTemplates({ accountId, disabled, current, onCreated, onError }: Props) {
  const t = useT();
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
  async function use(tpl: Template) {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const r = await api<{ item: Stored }>("POST", "/workflow-templates/use", { template: tpl.id }, undefined, accountId);
      onCreated(r.item, t("workflow.templates.copied", { name: tpl.name }) + (tpl.needs.length ? " " + t("workflow.templates.toComplete", { list: tpl.needs.join(", ") }) : ""));
      setOpen(false);
    } catch (e) { onError(errText(e)); } finally { setBusy(false); }
  }
  async function load(f: File) {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const draft = importWorkflow(await f.text(), accountId);
      const r = await api<{ item: Stored }>("POST", "/workflow-drafts", draft, undefined, accountId);
      onCreated(r.item, t("workflow.templates.imported", { file: f.name.slice(0, 80) }));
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
      <button type="button" className="btn" aria-expanded={open} disabled={disabled} onClick={() => setOpen((v) => !v)}>{t("workflow.templates.button")}</button>
      <button type="button" className="btn" disabled={disabled || busy} onClick={() => file.current?.click()}>{t("workflow.templates.import")}</button>
      <button type="button" className="btn" disabled={!current} title={current ? undefined : t("workflow.templates.exportNeedsDraft")} onClick={download}>{t("workflow.templates.export")}</button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); }}/>
    </div>
    {open && <section className="wf-templates" aria-label={t("workflow.templates.aria")}>
      <h3>{t("workflow.templates.title")}</h3>
      <p>{t("workflow.templates.text")}</p>
      {!templates ? <p role="status">{t("workflow.common.loading")}</p> : <ul>{templates.map((tpl) => <li key={tpl.id} className="wf-template">
        <small>{tpl.category} · {t("workflow.common.blocks", { n: tpl.nodes.length })}</small>
        <strong>{tpl.name}</strong>
        <p>{tpl.description}</p>
        {tpl.needs.length > 0 && <p className="wf-http-note">{t("workflow.templates.toComplete", { list: tpl.needs.join(", ") })}</p>}
        <button type="button" className="btn btn-small" disabled={busy || disabled} onClick={() => void use(tpl)}>{t("workflow.templates.use")}</button>
      </li>)}</ul>}
    </section>}
  </>;
}
