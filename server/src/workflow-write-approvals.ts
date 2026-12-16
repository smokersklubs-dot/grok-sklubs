/**
 * Approval of a workflow's external write (the « Appel à un service » block with POST / PUT / PATCH / DELETE).
 *
 * A run started by nobody (schedule, web address, event) never writes on its own: the block holds the exact request, and the
 * run stops as « awaiting_approval » (not a success, not a failure). The owner sees the request and answers:
 *  - refuse → nothing is sent, ever;
 *  - approve → that exact request is sent ONCE: it is reserved (« sending ») before the call, then closed as done / failed /
 *    uncertain. A request whose outcome is unknown (timeout, dropped connection, server stopped mid-call) is « uncertain »: it is
 *    never sent again, and the owner is told to check the service. At start-up every « sending » becomes « uncertain ».
 *  - no answer → it expires (24 h) and nothing is sent.
 * An approval is bound to the exact request (hash of method, address, body, key reference): new data means a new approval.
 * A manual « Exécuter maintenant » is the owner's own click: it is not held. Owner-scoped everywhere. The held request is
 * sealed at rest; the log only keeps a masked preview.
 */
import { createHash } from "node:crypto";
import { seal, unseal } from "./auth.js";
import { q } from "./db.js";
import { maskSecrets } from "./shared.js";
import { audit, newId, now } from "./store.js";
import { sendRequest, UNCERTAIN_WRITE, type ResolvedRequest } from "./workflow-http.js";

q.run(`CREATE TABLE IF NOT EXISTS workflow_write_approvals (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 draft_id TEXT NOT NULL, revision INTEGER NOT NULL, node_id TEXT NOT NULL, node_label TEXT NOT NULL DEFAULT '', run_id TEXT, source TEXT NOT NULL,
 action_hash TEXT NOT NULL, method TEXT NOT NULL, host TEXT NOT NULL, preview TEXT NOT NULL, request_enc TEXT NOT NULL,
 status TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, decided_at INTEGER, outcome TEXT NOT NULL DEFAULT '')`);
for (const col of ["seq INTEGER NOT NULL DEFAULT 0", "result_enc TEXT", "resume_enc TEXT"]) { try { q.run(`ALTER TABLE workflow_write_approvals ADD COLUMN ${col}`); } catch { /* already there */ } }
q.run("CREATE INDEX IF NOT EXISTS workflow_write_approvals_owner ON workflow_write_approvals(owner_id, status, created_at)");

export const WRITE_APPROVAL = { expireMs: 24 * 3600_000, maxPending: 20 };
export type WriteStatus = "pending" | "sending" | "done" | "failed" | "uncertain" | "refused" | "expired";
export interface WriteApproval { id: string; draftId: string; revision: number; nodeId: string; nodeLabel: string; runId: string | null; source: string; method: string; host: string; preview: string; status: WriteStatus; createdAt: number; expiresAt: number; decidedAt: number | null; outcome: string }
export class WriteApprovalError extends Error { constructor(public status: number, m: string) { super(m); } }

type Row = { id: string; draft_id: string; revision: number; node_id: string; node_label: string; run_id: string | null; source: string; method: string; host: string; preview: string; status: WriteStatus; created_at: number; expires_at: number; decided_at: number | null; outcome: string };
const toApproval = (r: Row): WriteApproval => ({ id: r.id, draftId: r.draft_id, revision: r.revision, nodeId: r.node_id, nodeLabel: r.node_label, runId: r.run_id, source: r.source, method: r.method, host: r.host, preview: r.preview, status: r.status, createdAt: r.created_at, expiresAt: r.expires_at, decidedAt: r.decided_at, outcome: r.outcome });

/** What was reserved when the server stopped is never replayed: its outcome is unknown. */
export function sweepWrites(): number {
  return Number(q.run("UPDATE workflow_write_approvals SET status = 'uncertain', decided_at = COALESCE(decided_at, ?), outcome = ? WHERE status = 'sending'", now(), "Le serveur s'est arrêté pendant l'envoi : " + UNCERTAIN_WRITE).changes);
}
sweepWrites();
/** A pending approval past its time expires; the run that waited for it is closed (nothing was sent, nothing continues). */
function expireOld(): void {
  const due = q.all<{ owner_id: string; run_id: string | null; node_id: string }>("SELECT DISTINCT owner_id, run_id, node_id FROM workflow_write_approvals WHERE status = 'pending' AND expires_at <= ?", now());
  if (!due.length) return;
  q.run("UPDATE workflow_write_approvals SET status = 'expired', decided_at = ? WHERE status = 'pending' AND expires_at <= ?", now(), now());
  for (const d of due) if (d.run_id) settleClosed(d.owner_id, d.run_id, d.node_id);
}
type GroupRow = { id: string; seq: number; status: WriteStatus; outcome: string; result_enc: string | null; resume_enc: string | null; node_label: string };
const group = (ownerId: string, runId: string, nodeId: string) => q.all<GroupRow>("SELECT id, seq, status, outcome, result_enc, resume_enc, node_label FROM workflow_write_approvals WHERE owner_id = ? AND run_id = ? AND node_id = ? ORDER BY seq, created_at", ownerId, runId, nodeId);
/** Marks the held step and the run as stopped: the write was refused, expired, replaced, failed or of unknown outcome. */
export function closeRun(ownerId: string, runId: string, nodeId: string, message: string, uncertain = false): void {
  const run = q.get<{ status: string; steps: string }>("SELECT status, steps FROM workflow_runs WHERE owner_id = ? AND id = ?", ownerId, runId);
  if (!run || run.status !== "awaiting_approval") return;
  const steps = JSON.parse(run.steps) as { nodeId: string; label: string; status: string; error?: string; uncertain?: boolean; output?: string }[];
  const step = steps.find((x) => x.nodeId === nodeId);
  if (step) { step.status = "error"; step.error = message; if (uncertain) step.uncertain = true; }
  q.run("UPDATE workflow_runs SET status = 'error', ended_at = ?, steps = ?, result = NULL, error = ? WHERE owner_id = ? AND id = ?", now(), JSON.stringify(steps), `${step?.label ?? "Écriture"} : ${message}`.slice(0, 600), ownerId, runId);
}
/** After every answer of a group: if none is still waiting and not all were sent, the run stops here. */
function settleClosed(ownerId: string, runId: string, nodeId: string): void {
  const rows = group(ownerId, runId, nodeId);
  if (!rows.length || rows.some((r) => r.status === "pending" || r.status === "sending") || rows.every((r) => r.status === "done")) return;
  const bad = rows.find((r) => r.status !== "done")!;
  const message = bad.status === "refused" ? "écriture refusée : la suite du workflow n'a pas été exécutée."
    : bad.status === "expired" ? (bad.outcome.startsWith("Remplacée") ? bad.outcome : "approbation expirée : rien n'a été envoyé, la suite n'a pas été exécutée.")
    : bad.status === "uncertain" ? `${bad.outcome} La suite n'a pas été exécutée.`
    : `${bad.outcome} La suite n'a pas été exécutée.`;
  closeRun(ownerId, runId, nodeId, message.slice(0, 400), bad.status === "uncertain");
}

const hashOf = (r: ResolvedRequest) => createHash("sha256").update(JSON.stringify([r.op.method, r.url, r.bodyText ?? null, r.op.credentialId, r.op.headers])).digest("hex");
function previewOf(r: ResolvedRequest): string {
  const body = r.bodyText === undefined ? "" : "\n" + (r.bodyText.length > 1500 ? r.bodyText.slice(0, 1500) + "…" : r.bodyText);
  return maskSecrets(`${r.op.method} ${r.url}${body}`, "•••").text;
}

export const writeApprovals = {
  /** How many writes of this account wait for an answer (a loop checks the room before holding any). */
  pendingCount(ownerId: string): number { expireOld(); return q.get<{ c: number }>("SELECT COUNT(*) AS c FROM workflow_write_approvals WHERE owner_id = ? AND status = 'pending'", ownerId)!.c; },
  /** Holds the exact request (one pending approval per block and request: a repeated run reuses it). */
  hold(ownerId: string, at: { draftId: string; revision: number; nodeId: string; nodeLabel: string; runId: string; source: string; seq?: number }, req: ResolvedRequest): WriteApproval {
    expireOld();
    const hash = hashOf(req);
    // The same request waiting from an older run is replaced by this one (a daily workflow does not pile up identical cards); the older run is closed.
    const older = q.all<Row>("SELECT * FROM workflow_write_approvals WHERE owner_id = ? AND draft_id = ? AND node_id = ? AND action_hash = ? AND status = 'pending' AND COALESCE(run_id, '') <> ?", ownerId, at.draftId, at.nodeId, hash, at.runId);
    for (const o of older) {
      q.run("UPDATE workflow_write_approvals SET status = 'expired', decided_at = ?, outcome = ? WHERE id = ? AND status = 'pending'", now(), "Remplacée par une exécution plus récente : rien n'a été envoyé.", o.id);
      if (o.run_id) settleClosed(ownerId, o.run_id, o.node_id);
    }
    const pending = q.get<{ c: number }>("SELECT COUNT(*) AS c FROM workflow_write_approvals WHERE owner_id = ? AND status = 'pending'", ownerId)!.c;
    if (pending >= WRITE_APPROVAL.maxPending) throw new Error(`Trop d'écritures attendent ton approbation (${WRITE_APPROVAL.maxPending}) : réponds-y avant d'en créer d'autres.`);
    const id = newId("wwa");
    const seq = at.seq ?? 0;
    const host = new URL(req.url).host;
    q.run(`INSERT INTO workflow_write_approvals (id, owner_id, draft_id, revision, node_id, node_label, run_id, source, action_hash, method, host, preview, request_enc, status, created_at, expires_at, seq)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`, id, ownerId, at.draftId, at.revision, at.nodeId, at.nodeLabel.slice(0, 120), at.runId, at.source, hash, req.op.method, host, previewOf(req), seal(JSON.stringify(req)), now(), now() + WRITE_APPROVAL.expireMs, seq);
    audit(ownerId, "approval", `Écriture en attente d'approbation : ${req.op.method} ${host}`);
    return writeApprovals.get(ownerId, id)!;
  },
  /** The state of the run when it stopped to wait, sealed on the group's first approval: approving the last write of the block resumes the graph from it. */
  attachResume(ownerId: string, ids: string[], snapshot: unknown): void {
    if (ids[0]) q.run("UPDATE workflow_write_approvals SET resume_enc = ? WHERE owner_id = ? AND id = ?", seal(JSON.stringify(snapshot)), ownerId, ids[0]);
  },
  list(ownerId: string, status?: WriteStatus): WriteApproval[] {
    expireOld();
    const rows = status ? q.all<Row>("SELECT * FROM workflow_write_approvals WHERE owner_id = ? AND status = ? ORDER BY created_at DESC LIMIT 100", ownerId, status)
      : q.all<Row>("SELECT * FROM workflow_write_approvals WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100", ownerId);
    return rows.map(toApproval);
  },
  get(ownerId: string, id: string): WriteApproval | null {
    expireOld();
    const r = q.get<Row>("SELECT * FROM workflow_write_approvals WHERE owner_id = ? AND id = ?", ownerId, id);
    return r ? toApproval(r) : null;
  },
  /** Refuse, or approve and send once. Anything but a pending, unexpired approval of this owner is refused (409/404). */
  async decide(ownerId: string, id: string, decision: "approve" | "refuse", fetcher?: Parameters<typeof sendRequest>[3]): Promise<WriteApproval> {
    expireOld();
    const cur = q.get<Row & { request_enc: string }>("SELECT * FROM workflow_write_approvals WHERE owner_id = ? AND id = ?", ownerId, id);
    if (!cur) throw new WriteApprovalError(404, "Approbation introuvable.");
    if (cur.status !== "pending") throw new WriteApprovalError(409, cur.status === "expired" ? "Cette approbation a expiré : rien n'a été envoyé." : "Cette approbation a déjà reçu une réponse.");
    if (decision === "refuse") {
      if (!Number(q.run("UPDATE workflow_write_approvals SET status = 'refused', decided_at = ?, outcome = ? WHERE id = ? AND owner_id = ? AND status = 'pending'", now(), "Refusée : rien n'a été envoyé.", id, ownerId).changes)) throw new WriteApprovalError(409, "Cette approbation a déjà reçu une réponse.");
      audit(ownerId, "approval", `Écriture refusée : ${cur.method} ${cur.host}`);
      if (cur.run_id) {
        // One refusal stops the whole block: its other waiting writes are cancelled, so nothing is sent for a run that no longer continues.
        q.run("UPDATE workflow_write_approvals SET status = 'refused', decided_at = ?, outcome = ? WHERE owner_id = ? AND run_id = ? AND node_id = ? AND status = 'pending'", now(), "Annulée : une autre écriture du même bloc a été refusée, rien n'a été envoyé.", ownerId, cur.run_id, cur.node_id);
        settleClosed(ownerId, cur.run_id, cur.node_id);
      }
      return writeApprovals.get(ownerId, id)!;
    }
    // Reservation: only one caller can move pending → sending, so a double click or a second tab sends nothing twice.
    if (!Number(q.run("UPDATE workflow_write_approvals SET status = 'sending', decided_at = ? WHERE id = ? AND owner_id = ? AND status = 'pending' AND expires_at > ?", now(), id, ownerId, now()).changes))
      throw new WriteApprovalError(409, "Cette approbation a déjà reçu une réponse ou a expiré.");
    let status: WriteStatus = "failed"; let outcome = ""; let resultEnc: string | null = null;
    try {
      const req = JSON.parse(unseal(cur.request_enc) ?? "null") as ResolvedRequest | null;
      if (!req?.op || !req.url) throw new Error("requête illisible");
      const res = await sendRequest(ownerId, req, AbortSignal.timeout(60_000), fetcher);
      const code = (res.output as { status?: number | null })?.status;
      if (res.uncertain) { status = "uncertain"; outcome = res.failed ?? UNCERTAIN_WRITE; }
      else if (res.failed) { status = "failed"; outcome = `Échec : ${res.failed}`; }
      else { status = "done"; outcome = `Envoyée : le service a répondu ${code ?? "?"}.`; resultEnc = seal(JSON.stringify(res.output)); }
    } catch (e) {
      // The call itself did not run (unreadable request, missing key, refused address): nothing was sent.
      status = "failed"; outcome = `Échec avant l'envoi : ${(e as Error).message}`.slice(0, 400);
    }
    q.run("UPDATE workflow_write_approvals SET status = ?, outcome = ?, result_enc = ? WHERE id = ? AND owner_id = ?", status, maskSecrets(outcome, "•••").text, resultEnc, id, ownerId);
    audit(ownerId, "approval", `Écriture ${status === "done" ? "envoyée" : status === "uncertain" ? "incertaine" : "en échec"} : ${cur.method} ${cur.host}`);
    if (cur.run_id) await settle(ownerId, cur.run_id, cur.node_id, fetcher);
    return writeApprovals.get(ownerId, id)!;
  },
};

/** Once every write of a block has an answer: all sent → the graph resumes after that block; otherwise the run stops (never replays). */
async function settle(ownerId: string, runId: string, nodeId: string, fetcher?: Parameters<typeof sendRequest>[3]): Promise<void> {
  const rows = group(ownerId, runId, nodeId);
  if (!rows.length || rows.some((r) => r.status === "pending" || r.status === "sending")) return;
  if (!rows.every((r) => r.status === "done")) { settleClosed(ownerId, runId, nodeId); return; }
  const snap = rows[0]!.resume_enc ? unseal(rows[0]!.resume_enc) : null;
  if (!snap) { closeRun(ownerId, runId, nodeId, "l'état de l'exécution est introuvable : écriture envoyée, la suite n'a pas été exécutée."); return; }
  const outputs = rows.map((r) => JSON.parse(unseal(r.result_enc ?? "") ?? "null"));
  const { resumeAfterApproval } = await import("./workflow-runner.js");
  try { await resumeAfterApproval(ownerId, runId, nodeId, JSON.parse(snap), outputs, fetcher); }
  catch (e) { closeRun(ownerId, runId, nodeId, `écriture envoyée, mais la suite n'a pas pu reprendre (${(e as Error).message.slice(0, 200)}).`); }
}
