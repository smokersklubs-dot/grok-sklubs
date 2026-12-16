/**
 * Pixel Close V1 — Automatisations (docs/product/mockups-claude-design/10-automatisations.png), on top of the real editor:
 * the route of the open workflow read left to right (trigger → steps → report), and the latest runs of all the account's
 * workflows. Both read the existing data (the draft's nodes and links, GET /workflow-drafts/:id/runs): nothing is run,
 * nothing is invented.
 */
import { useEffect, useState } from "react";
import { api } from "../api";
import { Icon, type IconName } from "./Icon";
import type { WorkflowDraft, WorkflowNodeKind } from "../../../server/src/workflow-draft.js";
import type { WorkflowRun } from "./WorkflowRunPanel";

const KIND_ICON: Record<WorkflowNodeKind, IconName> = { trigger: "clock", condition: "hook", agent: "users", approval: "lock", action: "bolt", report: "send" };
const SHOWN = 6;

/** The nodes in reading order: from the triggers (or nodes nothing points to) along the links, then any left over. */
export function routeOrder(draft: Pick<WorkflowDraft, "nodes" | "edges">): WorkflowDraft["nodes"] {
  const byId = new Map(draft.nodes.map((n) => [n.id, n]));
  const targets = new Set(draft.edges.map((e) => e.target));
  const starts = draft.nodes.filter((n) => n.kind === "trigger" || !targets.has(n.id));
  const seen = new Set<string>();
  const out: WorkflowDraft["nodes"] = [];
  const queue = [...starts];
  while (queue.length) {
    const n = queue.shift()!;
    if (seen.has(n.id)) continue;
    seen.add(n.id); out.push(n);
    for (const e of draft.edges) if (e.source === n.id && !seen.has(e.target)) { const next = byId.get(e.target); if (next) queue.push(next); }
  }
  for (const n of draft.nodes) if (!seen.has(n.id)) out.push(n);
  return out;
}

export function FlowPreview({ draft, labels }: { draft: Pick<WorkflowDraft, "nodes" | "edges">; labels: Record<WorkflowNodeKind, string> }) {
  const order = routeOrder(draft);
  const shown = order.slice(0, SHOWN);
  return (
    <section className="wf-route" aria-label="Aperçu du parcours">
      <ol className="wf-route-list">
        {shown.map((n, i) => (
          <li key={n.id} className="wf-route-step" data-kind={n.kind}>
            {i > 0 && <Icon name="chevronRight" size={14} className="wf-route-arrow" />}
            <span className="wf-route-tile"><Icon name={KIND_ICON[n.kind] ?? "bolt"} size={18} /><strong>{n.label}</strong><small>{labels[n.kind]}</small></span>
          </li>
        ))}
        {order.length > SHOWN && <li className="wf-route-more">+{order.length - SHOWN}</li>}
      </ol>
    </section>
  );
}

type Stored = { draft: WorkflowDraft; revision: number };
type Row = WorkflowRun & { name: string };
const MAX_DRAFTS = 12;
const STATUS: Record<WorkflowRun["status"], string> = { ok: "Réussie", error: "Échec", running: "En cours" };

/** The latest runs across the account's workflows (each workflow's own run log, merged). */
export function RecentRuns({ accountId, drafts, onOpen }: { accountId: string; drafts: Stored[]; onOpen: (draftId: string) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const key = drafts.slice(0, MAX_DRAFTS).map((d) => d.draft.id + ":" + d.revision).join(",");
  useEffect(() => {
    const c = new AbortController();
    setFailed(false);
    Promise.all(drafts.slice(0, MAX_DRAFTS).map((d) =>
      api<{ runs: WorkflowRun[] }>("GET", "/workflow-drafts/" + encodeURIComponent(d.draft.id) + "/runs?limit=5", undefined, c.signal, accountId)
        .then((r) => r.runs.map((run) => ({ ...run, name: d.draft.nodes[0]?.label || "Workflow" })))))
      .then((all) => { if (!c.signal.aborted) setRows(all.flat().sort((a, b) => b.startedAt - a.startedAt).slice(0, 6)); })
      .catch(() => { if (!c.signal.aborted) setFailed(true); });
    return () => c.abort();
  }, [accountId, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="wf-card wf-recent" aria-labelledby="wf-recent-title">
      <h2 id="wf-recent-title"><Icon name="clock" size={18} />Dernières exécutions</h2>
      {failed ? <p className="wf-empty">Exécutions indisponibles pour l’instant.</p>
        : rows === null ? <p role="status">Chargement…</p>
        : rows.length === 0 ? <p className="wf-empty">Aucune exécution pour l’instant : lance « Exécuter maintenant » dans un workflow.</p>
        : <ul className="wf-recent-list">{rows.map((r) => (
          <li key={r.id}><button type="button" className="wf-recent-row" onClick={() => onOpen(r.draftId)}>
            <Icon name="bolt" size={15} />
            <span className="wf-recent-text"><span className="wf-recent-name">{r.name}</span>
              <span className="wf-recent-meta"><span className="wf-rf-badge" data-state={r.status}>{STATUS[r.status]}</span>
              <small>{new Date(r.startedAt).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</small></span></span>
          </button></li>
        ))}</ul>}
    </section>
  );
}
