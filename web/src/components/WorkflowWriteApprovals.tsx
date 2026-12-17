import { useCallback, useEffect, useState } from "react";
import { api, errText } from "../api";
import { intlLocale, useT } from "../i18n";
import { SOURCE_KEYS } from "./WorkflowRunPanel";
/** Same shape as server/src/workflow-write-approvals.ts. */
export type WriteApproval = { id: string; draftId: string; revision: number; nodeId: string; nodeLabel: string; runId: string | null; source: string; method: string; host: string; preview: string; status: "pending" | "sending" | "done" | "failed" | "uncertain" | "refused" | "expired"; createdAt: number; expiresAt: number; decidedAt: number | null; outcome: string };
const LABEL = { pending: "workflow.status.waiting", sending: "workflow.approvals.sending", done: "workflow.approvals.done", failed: "workflow.status.error", uncertain: "workflow.status.uncertain", refused: "workflow.approvals.refused", expired: "workflow.approvals.expired" } as const satisfies Record<WriteApproval["status"], string>;
/** « Validation humaine » pause (server GATE_METHOD): nothing is sent, validating lets the run continue. */
const GATE = "VALIDATION";
const SOURCE: Record<string, (typeof SOURCE_KEYS)[keyof typeof SOURCE_KEYS]> = SOURCE_KEYS;

/**
 * External writes held by unattended runs. Nothing is sent until the owner approves; an approved request is sent once and an
 * unknown outcome is shown as such (never retried). Only this workflow's requests are listed here.
 */
export function WorkflowWriteApprovals({ accountId, draftId, disabled, onDecided }: { accountId: string; draftId: string; disabled: boolean; onDecided?: () => void }) {
  const t = useT();
  const [items, setItems] = useState<WriteApproval[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    const r = await api<{ approvals: WriteApproval[] }>("GET", "/workflow-approvals", undefined, signal, accountId);
    setItems(r.approvals.filter((a) => a.draftId === draftId).slice(0, 10));
  }, [accountId, draftId]);
  useEffect(() => {
    const c = new AbortController();
    load(c.signal).catch((e) => { if (!c.signal.aborted) setError(errText(e)); });
    return () => c.abort();
  }, [load]);
  async function decide(id: string, decision: "approve" | "refuse") {
    if (busy || disabled) return;
    setBusy(id); setError("");
    try { await api("POST", "/workflow-approvals/" + encodeURIComponent(id) + "/decision", { decision }, undefined, accountId); await load(); onDecided?.(); }
    catch (e) { setError(errText(e)); await load().catch(() => {}); onDecided?.(); } finally { setBusy(""); }
  }
  return <section className="wf-runtime wf-approvals" aria-label={t("workflow.approvals.title")}>
    <div className="wf-panel-head">
      <h3>{t("workflow.approvals.title")}</h3>
      <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => void load().catch((e) => setError(errText(e)))}>{t("workflow.common.refresh")}</button>
    </div>
    <p>{t("workflow.approvals.text")}</p>
    {error && <p role="alert">{error}</p>}
    {items === null && !error && <p role="status">{t("workflow.common.loading")}</p>}
    {items?.length === 0 && <p>{t("workflow.approvals.none")}</p>}
    {!!items?.length && <ul>{items.map((a) => <li key={a.id} data-status={a.status}>
      <div className="wf-run-step-head"><strong>{a.method === GATE ? t("workflow.approvals.gate") : `${a.method} · ${a.host}`}</strong><span className="wf-rf-badge" data-state={a.status}>{t(a.method === GATE && a.status === "done" ? "workflow.approvals.validated" : LABEL[a.status])}</span></div>
      <small>{a.nodeLabel} · {SOURCE[a.source] ? t(SOURCE[a.source]!) : a.source} · {t("workflow.common.version", { n: a.revision })} · {new Date(a.createdAt).toLocaleString(intlLocale())}{a.status === "pending" ? " · " + t("workflow.approvals.expires", { date: new Date(a.expiresAt).toLocaleString(intlLocale()) }) : ""}</small>
      <pre>{a.preview}</pre>
      {a.outcome && <p role={a.status === "failed" || a.status === "uncertain" ? "alert" : "status"}>{a.outcome}</p>}
      {a.status === "pending" && <div className="wf-approval-actions">
        <button type="button" className="btn btn-primary btn-small" disabled={disabled || !!busy} onClick={() => void decide(a.id, "approve")}>{busy === a.id ? t("workflow.approvals.sendingShort") : t(a.method === GATE ? "workflow.approvals.validate" : "workflow.approvals.approve")}</button>
        <button type="button" className="btn btn-small" disabled={disabled || !!busy} onClick={() => void decide(a.id, "refuse")}>{t("workflow.approvals.refuse")}</button>
      </div>}
    </li>)}</ul>}
  </section>;
}
