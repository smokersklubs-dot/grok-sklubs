import { useCallback, useEffect, useState } from "react";
import { api, errText } from "../api";
/** Same shape as server/src/workflow-write-approvals.ts. */
export type WriteApproval = { id: string; draftId: string; revision: number; nodeId: string; nodeLabel: string; runId: string | null; source: string; method: string; host: string; preview: string; status: "pending" | "sending" | "done" | "failed" | "uncertain" | "refused" | "expired"; createdAt: number; expiresAt: number; decidedAt: number | null; outcome: string };
const LABEL: Record<WriteApproval["status"], string> = { pending: "En attente", sending: "Envoi en cours", done: "Envoyée", failed: "Échec", uncertain: "Incertaine", refused: "Refusée", expired: "Expirée" };
const SOURCE: Record<string, string> = { schedule: "Programmé", webhook: "Adresse web", event: "Événement", manual: "Manuel" };

/**
 * External writes held by unattended runs. Nothing is sent until the owner approves; an approved request is sent once and an
 * unknown outcome is shown as such (never retried). Only this workflow's requests are listed here.
 */
export function WorkflowWriteApprovals({ accountId, draftId, disabled, onDecided }: { accountId: string; draftId: string; disabled: boolean; onDecided?: () => void }) {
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
  return <section className="wf-runtime wf-approvals" aria-label="Écritures à approuver">
    <div className="wf-panel-head">
      <h3>Écritures à approuver</h3>
      <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => void load().catch((e) => setError(errText(e)))}>Actualiser</button>
    </div>
    <p>Une exécution programmée, par adresse web ou sur événement n’écrit jamais seule : elle s’arrête et attend ici. Approuver envoie cette requête exacte une seule fois ; si le résultat est incertain, elle n’est jamais renvoyée. Quand toutes les écritures d’un bloc sont envoyées, la suite du workflow reprend toute seule avec la réponse du service ; un refus, un échec ou une expiration arrête l’exécution.</p>
    {error && <p role="alert">{error}</p>}
    {items === null && !error && <p role="status">Chargement…</p>}
    {items?.length === 0 && <p>Aucune écriture en attente pour ce workflow.</p>}
    {!!items?.length && <ul>{items.map((a) => <li key={a.id} data-status={a.status}>
      <div className="wf-run-step-head"><strong>{a.method} · {a.host}</strong><span className="wf-rf-badge" data-state={a.status}>{LABEL[a.status]}</span></div>
      <small>{a.nodeLabel} · {SOURCE[a.source] ?? a.source} · version {a.revision} · {new Date(a.createdAt).toLocaleString("fr-FR")}{a.status === "pending" ? " · expire le " + new Date(a.expiresAt).toLocaleString("fr-FR") : ""}</small>
      <pre>{a.preview}</pre>
      {a.outcome && <p role={a.status === "failed" || a.status === "uncertain" ? "alert" : "status"}>{a.outcome}</p>}
      {a.status === "pending" && <div className="wf-approval-actions">
        <button type="button" className="btn btn-primary btn-small" disabled={disabled || !!busy} onClick={() => void decide(a.id, "approve")}>{busy === a.id ? "Envoi…" : "Approuver et envoyer"}</button>
        <button type="button" className="btn btn-small" disabled={disabled || !!busy} onClick={() => void decide(a.id, "refuse")}>Refuser</button>
      </div>}
    </li>)}</ul>}
  </section>;
}
