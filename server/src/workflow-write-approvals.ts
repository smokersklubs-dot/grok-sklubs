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
 *
 * The « Validation humaine » block (kind « approval ») uses the same cards as a pause, in every run (manual included: the
 * block exists to ask). Its row has method GATE_METHOD and no address; it holds the data that reached the block (sealed).
 * Validate → nothing is sent anywhere, the run continues with those data; refuse or expiry → the run stops there.
 */
import { createHash } from "node:crypto";
import { seal, unseal } from "./auth.js";
import { q } from "./db.js";
import { maskSecrets } from "./shared.js";
import { audit, newId, now } from "./store.js";
import { workflowCredentials } from "./workflow-credentials.js";
import { sendRequest, UNCERTAIN_WRITE, type ResolvedRequest } from "./workflow-http.js";
import { connectorWriteHash,type ConnectorWritePin } from "./workflow-native-write-contract.js";

q.run(`CREATE TABLE IF NOT EXISTS workflow_write_approvals (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 draft_id TEXT NOT NULL, revision INTEGER NOT NULL, node_id TEXT NOT NULL, node_label TEXT NOT NULL DEFAULT '', run_id TEXT, source TEXT NOT NULL,
 action_hash TEXT NOT NULL, method TEXT NOT NULL, host TEXT NOT NULL, preview TEXT NOT NULL, request_enc TEXT NOT NULL,
 status TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, decided_at INTEGER, outcome TEXT NOT NULL DEFAULT '')`);
for (const col of ["seq INTEGER NOT NULL DEFAULT 0", "result_enc TEXT", "resume_enc TEXT"]) { try { q.run(`ALTER TABLE workflow_write_approvals ADD COLUMN ${col}`); } catch { /* already there */ } }
q.run("CREATE INDEX IF NOT EXISTS workflow_write_approvals_owner ON workflow_write_approvals(owner_id, status, created_at)");

export const WRITE_APPROVAL = { expireMs: 24 * 3600_000, maxPending: 20 };
/** Method of a « Validation humaine » pause (not an HTTP method: nothing is ever sent for it). */
export const GATE_METHOD = "VALIDATION";
export type WriteStatus = "pending" | "sending" | "done" | "failed" | "uncertain" | "refused" | "expired";
export interface WriteApproval { id: string; draftId: string; revision: number; nodeId: string; nodeLabel: string; runId: string | null; source: string; method: string; host: string; preview: string; status: WriteStatus; createdAt: number; expiresAt: number; decidedAt: number | null; outcome: string }
export class WriteApprovalError extends Error { constructor(public status: number, m: string) { super(m); } }

type Row = { id: string; action_hash: string; draft_id: string; revision: number; node_id: string; node_label: string; run_id: string | null; source: string; method: string; host: string; preview: string; status: WriteStatus; created_at: number; expires_at: number; decided_at: number | null; outcome: string };
const toApproval = (r: Row): WriteApproval => ({ id: r.id, draftId: r.draft_id, revision: r.revision, nodeId: r.node_id, nodeLabel: r.node_label, runId: r.run_id, source: r.source, method: r.method, host: r.host, preview: r.preview, status: r.status, createdAt: r.created_at, expiresAt: r.expires_at, decidedAt: r.decided_at, outcome: r.outcome });

/** What was reserved when the server stopped is never replayed: its outcome is unknown. */
export function sweepWrites(): number {
  return Number(q.run("UPDATE workflow_write_approvals SET status = 'uncertain', decided_at = COALESCE(decided_at, ?), outcome = ? WHERE status = 'sending'", now(), "Le serveur s'est arrêté pendant l'envoi : " + UNCERTAIN_WRITE).changes);
}
sweepWrites();
/** A run waiting on a block whose every write has an answer (an answer lost to a crash, a stopped server) is closed, never left « awaiting ». */
function settleOrphans(startup = false): void {
  try {
    const rows = q.all<{ owner_id: string; run_id: string; node_id: string }>(`SELECT DISTINCT a.owner_id, a.run_id, a.node_id FROM workflow_write_approvals a
      JOIN workflow_runs r ON r.owner_id = a.owner_id AND r.id = a.run_id AND r.status = 'awaiting_approval'
      WHERE a.run_id IS NOT NULL AND a.status IN ('uncertain', 'failed', 'refused', 'expired')
      AND NOT EXISTS (SELECT 1 FROM workflow_write_approvals b WHERE b.owner_id = a.owner_id AND b.run_id = a.run_id AND b.node_id = a.node_id AND b.status IN ('pending', 'sending'))`);
    for (const d of rows) settleClosed(d.owner_id, d.run_id, d.node_id);
    // A crash after the last answer was committed but before the continuation was claimed must not
    // leave a fictitious pending run forever. Do not replay an external side effect to recover it.
    const cutoff = startup ? now() : now() - 6 * 60_000;
    const complete = q.all<{ owner_id: string; run_id: string; node_id: string }>(`SELECT a.owner_id, a.run_id, a.node_id FROM workflow_write_approvals a
      JOIN workflow_runs r ON r.owner_id = a.owner_id AND r.id = a.run_id AND r.status = 'awaiting_approval'
      WHERE a.run_id IS NOT NULL GROUP BY a.owner_id, a.run_id, a.node_id
      HAVING SUM(CASE WHEN a.status <> 'done' THEN 1 ELSE 0 END) = 0 AND MAX(COALESCE(a.decided_at,a.created_at)) <= ?`, cutoff);
    for (const d of complete) {
      // Only the currently waiting step, not an earlier gate in the same graph.
      if (!currentWaiting(d.owner_id, d.run_id, d.node_id)) continue;
      const rows = group(d.owner_id, d.run_id, d.node_id);
      const message = rows.every(r => r.method === GATE_METHOD)
        ? "Validation enregistrée, mais la reprise a été interrompue : la suite n'a pas été exécutée."
        : "Écriture envoyée, mais la reprise a été interrompue : la suite n'a pas été exécutée. Rien n'est rejoué.";
      closeRun(d.owner_id, d.run_id, d.node_id, message);
      purge(d.owner_id, d.run_id, d.node_id);
    }
    // Measure inactivity from the latest approval, not the original run start: the owner may
    // legitimately answer hours later. A resumed graph has a five-minute drive deadline.
    q.run(`UPDATE workflow_runs SET status = 'error', ended_at = ?, error = ? WHERE status = 'running' AND started_at < ?
      AND EXISTS (SELECT 1 FROM workflow_write_approvals a WHERE a.run_id = workflow_runs.id AND a.owner_id = workflow_runs.owner_id)
      AND NOT EXISTS (SELECT 1 FROM workflow_write_approvals a WHERE a.run_id = workflow_runs.id AND a.owner_id = workflow_runs.owner_id
        AND MAX(a.created_at, COALESCE(a.decided_at,0)) >= ?)`,
      now(), "L'exécution s'est interrompue après une approbation : rien n'est rejoué.", cutoff, cutoff);
    // Cards retained longer than their run's history (or cards of an already closed run)
    // are not actionable. Remove their private continuation and never send from them.
    q.run(`UPDATE workflow_write_approvals SET status = 'expired', decided_at = ?, outcome = ?, resume_enc = NULL, result_enc = NULL
      WHERE status = 'pending' AND (run_id IS NULL OR NOT EXISTS
        (SELECT 1 FROM workflow_runs r WHERE r.id = workflow_write_approvals.run_id
          AND r.owner_id = workflow_write_approvals.owner_id AND r.status IN ('running','awaiting_approval')))`,
      now(), "Annulée : l'exécution est terminée ou introuvable. Rien n'a été envoyé pour cette approbation.");

  } catch { /* the runs table is created by the runner module; nothing to settle before it exists */ }
}
/** A pending approval past its time expires; the run that waited for it is closed (nothing was sent, nothing continues). */
function expireOld(): void {
  settleOrphans();
  const due = q.all<{ owner_id: string; run_id: string | null; node_id: string }>("SELECT DISTINCT owner_id, run_id, node_id FROM workflow_write_approvals WHERE status = 'pending' AND expires_at <= ?", now());
  if (!due.length) return;
  q.run("UPDATE workflow_write_approvals SET status = 'expired', decided_at = ? WHERE status = 'pending' AND expires_at <= ?", now(), now());
  for (const d of due) if (d.run_id) settleClosed(d.owner_id, d.run_id, d.node_id);
}
type GroupRow = { id: string; seq: number; status: WriteStatus; outcome: string; result_enc: string | null; resume_enc: string | null; node_label: string; method: string };
const group = (ownerId: string, runId: string, nodeId: string) => q.all<GroupRow>("SELECT id, seq, status, outcome, result_enc, resume_enc, node_label, method FROM workflow_write_approvals WHERE owner_id = ? AND run_id = ? AND node_id = ? ORDER BY seq, created_at", ownerId, runId, nodeId);
/** A recorded null is legitimate data; a missing, unreadable or malformed answer is not. Never synthesize one. */
function recordedOutput(row: GroupRow): { output: unknown; secrets: string[] } {
  const message = "La réponse enregistrée d'une approbation est introuvable ou illisible. Rien n'est rejoué.";
  try {
    const raw = row.result_enc ? unseal(row.result_enc) : null;
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, "output")) throw Error(message);
    const v = value as { output: unknown; secrets?: unknown };
    if (!Array.isArray(v.secrets) || v.secrets.some(s => typeof s !== "string")) throw Error(message);
    return { output: v.output, secrets: v.secrets as string[] };
  } catch { throw Error(message); }
}
type WaitingStep = { nodeId: string; label: string; status: string; error?: string; uncertain?: boolean; output?: string };
/** A previous terminal approval must never close a newer gate of the same run. */
function currentWaiting(ownerId: string, runId: string, nodeId: string): { steps: WaitingStep[]; step: WaitingStep } | null {
  const run = q.get<{ status: string; steps: string }>("SELECT status, steps FROM workflow_runs WHERE owner_id = ? AND id = ?", ownerId, runId);
  if (!run || run.status !== "awaiting_approval") return null;
  try {
    const steps = JSON.parse(run.steps) as WaitingStep[];
    const step = steps.find(x => x.nodeId === nodeId && x.status === "waiting");
    return step ? {steps, step} : null;
  } catch { return null; }
}
/** Marks only the current held step and run as stopped. */
export function closeRun(ownerId: string, runId: string, nodeId: string, message: string, uncertain = false): void {
  const waiting = currentWaiting(ownerId, runId, nodeId);
  if (!waiting) return;
  const {steps, step} = waiting;
  step.status = "error"; step.error = message; if (uncertain) step.uncertain = true;
  q.run("UPDATE workflow_runs SET status = 'error', ended_at = ?, steps = ?, result = NULL, result_sha256 = NULL, error = ? WHERE owner_id = ? AND id = ? AND status = 'awaiting_approval'", now(), JSON.stringify(steps), `${step.label} : ${message}`.slice(0, 600), ownerId, runId);
}
/** After every answer of a group: if none is still waiting and not all were sent, the run stops here. */
function settleClosed(ownerId: string, runId: string, nodeId: string): void {
  const rows = group(ownerId, runId, nodeId);
  if (!rows.length || rows.some((r) => r.status === "pending" || r.status === "sending") || rows.every((r) => r.status === "done")) return;
  const bad = rows.find((r) => r.status !== "done")!;
  if (bad.method === GATE_METHOD) {
    const why = bad.status === "refused" ? (bad.outcome.startsWith("Annulée") ? bad.outcome : "validation refusée : la suite du workflow n'a pas été exécutée.")
      : bad.status === "expired" ? (bad.outcome.startsWith("Remplacée") ? bad.outcome : "validation expirée : la suite du workflow n'a pas été exécutée.")
      : `${bad.outcome} La suite n'a pas été exécutée.`;
    closeRun(ownerId, runId, nodeId, why.slice(0, 400));
    purge(ownerId, runId, nodeId);
    return;
  }
  const sent = rows.filter((r) => r.status === "done").length;
  const sentNote = sent ? ` ${sent} écriture${sent > 1 ? "s" : ""} déjà envoyée${sent > 1 ? "s" : ""} (jamais rejouée${sent > 1 ? "s" : ""}), les autres non ; ` : "";
  const message = sent ? `${sentNote}la suite du workflow n'a pas été exécutée. ${bad.outcome}`
    : bad.status === "refused" ? "écriture refusée : la suite du workflow n'a pas été exécutée."
    : bad.status === "expired" ? (bad.outcome.startsWith("Remplacée") ? bad.outcome : "approbation expirée : rien n'a été envoyé, la suite n'a pas été exécutée.")
    : bad.status === "uncertain" ? `${bad.outcome} La suite n'a pas été exécutée.`
    : `${bad.outcome} La suite n'a pas été exécutée.`;
  closeRun(ownerId, runId, nodeId, message.slice(0, 400), rows.some((r) => r.status === "uncertain"));
  purge(ownerId, runId, nodeId);
}
/** A card is not permission to send after its run disappeared, was closed, or failed to persist its continuation. */
function requireCurrentApproval(ownerId: string, cur: Row): void {
  if (!cur.run_id) throw new WriteApprovalError(409, "Cette approbation n'est plus liée à une exécution : rien n'a été envoyé.");
  const run = q.get<{ status:string; draft_id:string; revision:number; source:string }>("SELECT status,draft_id,revision,source FROM workflow_runs WHERE owner_id = ? AND id = ?", ownerId, cur.run_id);
  // A run creating its card is not yet durably waiting. It may become ready; do not expire it while still publishing.
  if (run?.status === "running") throw new WriteApprovalError(409, "L'exécution n'est pas encore prête à recevoir cette réponse.");
  const waiting = currentWaiting(ownerId,cur.run_id,cur.node_id);
  const rows = group(ownerId,cur.run_id,cur.node_id);
  let snapshotValid = false;
  try {
    const raw = rows[0]?.resume_enc ? unseal(rows[0].resume_enc) : null;
    const snapshot = raw ? JSON.parse(raw) : null;
    snapshotValid = snapshot?.draft?.ownerId === ownerId && snapshot?.draft?.id === cur.draft_id &&
      snapshot?.opts?.revision === cur.revision && snapshot?.opts?.source === cur.source &&
      Number.isSafeInteger(snapshot?.heldIndex) && snapshot.heldIndex >= 0 &&
      snapshot.heldIndex < (snapshot?.draft?.nodes?.length ?? 0) &&
      Array.isArray(snapshot?.draft?.nodes) && snapshot.draft.nodes.some((n: {id:string}) => n.id === cur.node_id) &&
      Array.isArray(snapshot?.steps) && snapshot.steps.length === snapshot.heldIndex &&
      Array.isArray(snapshot?.results) && Array.isArray(snapshot?.choices) &&
      Number.isFinite(snapshot?.total) && snapshot.total >= 0 && Number.isSafeInteger(snapshot?.calls) && snapshot.calls >= 0;
  } catch { /* Missing/unreadable snapshot means no external send. */ }
  let priorAnswersValid = true;
  try { for (const row of rows) if (row.status === "done") recordedOutput(row); }
  catch { priorAnswersValid = false; }
  if (run?.status === "awaiting_approval" && run.draft_id === cur.draft_id &&
      run.revision === cur.revision && run.source === cur.source && waiting && snapshotValid && priorAnswersValid) return;
  const reason = !priorAnswersValid
    ? "Annulée : une réponse déjà enregistrée est introuvable ou illisible. Rien n'a été envoyé pour cette approbation ; les précédentes ne sont pas rejouées."
    : "Annulée : l'exécution ou son état de reprise est introuvable. Rien n'a été envoyé pour cette approbation.";
  q.run("UPDATE workflow_write_approvals SET status = 'expired', decided_at = ?, outcome = ? WHERE owner_id = ? AND run_id = ? AND node_id = ? AND status = 'pending'",
    now(), reason, ownerId, cur.run_id, cur.node_id);
  closeRun(ownerId, cur.run_id, cur.node_id, reason);
  purge(ownerId, cur.run_id, cur.node_id);
  throw new WriteApprovalError(409, reason);
}

/** What was kept only to resume (answers, snapshot) is dropped once the block is settled. */
function purge(ownerId: string, runId: string, nodeId: string): void {
  q.run("UPDATE workflow_write_approvals SET result_enc = NULL, resume_enc = NULL WHERE owner_id = ? AND run_id = ? AND node_id = ? AND status NOT IN ('pending', 'sending')", ownerId, runId, nodeId);
}

/** The waiting writes that go with these ones: every waiting write of the same older run and block. */
function replaceable(ownerId: string, older: Row[]): Row[] {
  const out = new Map<string, Row>();
  for (const o of older) {
    out.set(o.id, o);
    if (o.run_id) for (const x of q.all<Row>("SELECT * FROM workflow_write_approvals WHERE owner_id = ? AND run_id = ? AND node_id = ? AND status = 'pending'", ownerId, o.run_id, o.node_id)) out.set(x.id, x);
  }
  return [...out.values()];
}
const hashOf = (r: ResolvedRequest) => createHash("sha256").update(JSON.stringify([r.op.method, r.url, r.bodyText ?? null, r.op.credentialId, r.op.headers])).digest("hex");
const gateHash = (nodeId: string, value: unknown) => createHash("sha256").update(JSON.stringify([GATE_METHOD, nodeId, value ?? null])).digest("hex");
/** Everything that goes out and is covered by the approval: method, address, headers (values masked), the saved key's name, body. */
function previewOf(ownerId: string, r: ResolvedRequest): string {
  const heads = Object.entries(r.op.headers ?? {}).slice(0, 20).map(([k, v]) => `${k}: ${String(v).length > 80 ? String(v).slice(0, 80) + "…" : v}`);
  const key = r.op.credentialId ? workflowCredentials.list(ownerId).find((c) => c.id === r.op.credentialId) : null;
  const extra = (heads.length ? "\n" + heads.join("\n") : "") + (r.op.credentialId ? `\nClé enregistrée : ${key ? `${key.name} (${key.host})` : "introuvable"}` : "");
  const body = r.bodyText === undefined ? "" : "\n" + (r.bodyText.length > 1500 ? r.bodyText.slice(0, 1500) + "…" : r.bodyText);
  return maskSecrets(`${r.op.method} ${r.url}${extra}${body}`, "•••").text;
}

type HoldAt = { draftId: string; revision: number; nodeId: string; nodeLabel: string; runId: string; source: string; seq?: number };
/** Stores one waiting card (a write or a « Validation humaine » pause); an identical card waiting from an older run of the same block is replaced. */
function place(ownerId: string, at: HoldAt, hash: string, method: string, host: string, preview: string, requestEnc: string, auditText: string): WriteApproval {
  expireOld();
  // The same request waiting from an older run is replaced by this one (a daily workflow does not pile up identical cards); the older run is closed.
  const older = q.all<Row>("SELECT * FROM workflow_write_approvals WHERE owner_id = ? AND draft_id = ? AND node_id = ? AND action_hash = ? AND status = 'pending' AND COALESCE(run_id, '') <> ?", ownerId, at.draftId, at.nodeId, hash, at.runId);
  const freed = replaceable(ownerId, older);
  const pending = q.get<{ c: number }>("SELECT COUNT(*) AS c FROM workflow_write_approvals WHERE owner_id = ? AND status = 'pending'", ownerId)!.c - freed.length;
  if (pending >= WRITE_APPROVAL.maxPending) throw new Error(`Trop d'écritures attendent ton approbation (${WRITE_APPROVAL.maxPending}) : réponds-y avant d'en créer d'autres.`);
  // A replaced write takes its whole block with it (the other waiting writes of that older run), so a loop is never half sent.
  if (freed.length) {
    for (const f of freed) q.run("UPDATE workflow_write_approvals SET status = 'expired', decided_at = ?, outcome = ? WHERE id = ? AND status = 'pending'", now(), "Remplacée par une exécution plus récente : rien n'a été envoyé.", f.id);
    for (const g of new Set(freed.filter((f) => f.run_id).map((f) => `${f.run_id}\u0000${f.node_id}`))) { const [rid, nid] = g.split("\u0000"); settleClosed(ownerId, rid!, nid!); }
  }
  const id = newId("wwa");
  const seq = at.seq ?? 0;
  q.run(`INSERT INTO workflow_write_approvals (id, owner_id, draft_id, revision, node_id, node_label, run_id, source, action_hash, method, host, preview, request_enc, status, created_at, expires_at, seq)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`, id, ownerId, at.draftId, at.revision, at.nodeId, at.nodeLabel.slice(0, 120), at.runId, at.source, hash, method, host, preview, requestEnc, now(), now() + WRITE_APPROVAL.expireMs, seq);
  audit(ownerId, "approval", auditText);
  return writeApprovals.get(ownerId, id)!;
}

export const writeApprovals = {
  /** Expires what is overdue and closes the runs left waiting for nothing (called when runs or approvals are read). */
  reconcile(): void { expireOld(); },
  /** How many writes of this account wait for an answer (a loop checks the room before holding any). */
  pendingCount(ownerId: string): number { expireOld(); return q.get<{ c: number }>("SELECT COUNT(*) AS c FROM workflow_write_approvals WHERE owner_id = ? AND status = 'pending'", ownerId)!.c; },
  /** How many waiting writes would be freed if these requests replaced yesterday's identical ones (so a daily loop is not locked out by its own older run). */
  freedBy(ownerId: string, draftId: string, nodeId: string, runId: string, reqs: ResolvedRequest[]): number {
    expireOld();
    const hashes = new Set(reqs.map(hashOf));
    const older = q.all<Row>("SELECT * FROM workflow_write_approvals WHERE owner_id = ? AND draft_id = ? AND node_id = ? AND status = 'pending' AND COALESCE(run_id, '') <> ?", ownerId, draftId, nodeId, runId).filter((r) => hashes.has(r.action_hash));
    return replaceable(ownerId, older).length;
  },
  /** The workflow was deleted: nothing it waits for may be sent any more, and its waiting runs stop. */
  cancelForDraft(ownerId: string, draftId: string): void {
    const rows = q.all<{ run_id: string | null; node_id: string }>("SELECT DISTINCT run_id, node_id FROM workflow_write_approvals WHERE owner_id = ? AND draft_id = ? AND status IN ('pending', 'sending')", ownerId, draftId);
    q.run("UPDATE workflow_write_approvals SET status = 'refused', decided_at = ?, outcome = ? WHERE owner_id = ? AND draft_id = ? AND status = 'pending'", now(), "Annulée : le workflow a été supprimé, rien n'a été envoyé.", ownerId, draftId);
    for (const r of rows) if (r.run_id) settleClosed(ownerId, r.run_id, r.node_id);
    q.run("UPDATE workflow_write_approvals SET result_enc = NULL, resume_enc = NULL WHERE owner_id = ? AND draft_id = ? AND status NOT IN ('pending', 'sending')", ownerId, draftId);
  },
  /** Holds the exact request (one pending approval per block and request: a repeated run reuses it). */
  hold(ownerId: string, at: HoldAt, req: ResolvedRequest): WriteApproval {
    return place(ownerId, at, hashOf(req), req.op.method, new URL(req.url).host, previewOf(ownerId, req), seal(JSON.stringify(req)), `Écriture en attente d'approbation : ${req.op.method} ${new URL(req.url).host}`);
  },
  /** An independently bound native capability: every execution, including manual, requires this exact card. */
  holdConnectorWrite(ownerId:string,at:HoldAt,pin:ConnectorWritePin):WriteApproval{
    if(pin.ownerId!==ownerId||pin.draftId!==at.draftId||pin.revision!==at.revision||pin.nodeId!==at.nodeId||pin.runId!==at.runId)throw Error("Périmètre d'écriture invalide.");
    const exact=(pin.operation==="sheet_append"?"Ajouter des lignes de texte Google Sheets (sans formules)":"Ajouter des libellés Gmail (aucun envoi)")+"\nCompte : "+pin.identity+"\nAgent : "+pin.botId+"\nRévision : "+pin.revision+"\nDonnées externes : vérifie les identifiants avant de valider.\nArguments exacts : "+JSON.stringify(pin.args);
    const preview=maskSecrets(exact,"•••").text;
    if(preview!==exact)throw Error("La demande contient des données qui ne peuvent pas être montrées intégralement.");
    return place(ownerId,at,connectorWriteHash(pin),"CONNECTOR_WRITE",pin.operation==="sheet_append"?"Google Sheets":"Gmail",preview,seal(JSON.stringify(pin)),"Écriture native en attente d'approbation.");
  },
  /** « Validation humaine » : holds the data that reached the block until the owner validates (the run continues with them) or refuses. */
  holdGate(ownerId: string, at: HoldAt, value: unknown, maskedPreview: string): WriteApproval {
    const hash = gateHash(at.nodeId, value);
    const shown = maskedPreview.length > 1500 ? maskedPreview.slice(0, 1500) + "…" : maskedPreview;
    return place(ownerId, at, hash, GATE_METHOD, "", maskSecrets(`Validation : ${at.nodeLabel}\nDonnées reçues : ${shown}`, "•••").text, seal(JSON.stringify({ gate: true, value: value ?? null })), `Validation humaine en attente : ${at.nodeLabel.slice(0, 120)}`);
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
    const gate = cur.method === GATE_METHOD;
    if (decision === "refuse") {
      if (!Number(q.run("UPDATE workflow_write_approvals SET status = 'refused', decided_at = ?, outcome = ? WHERE id = ? AND owner_id = ? AND status = 'pending'", now(), gate ? "Refusée : la suite du workflow n'a pas été exécutée." : "Refusée : rien n'a été envoyé.", id, ownerId).changes)) throw new WriteApprovalError(409, "Cette approbation a déjà reçu une réponse.");
      audit(ownerId, "approval", gate ? `Validation humaine refusée : ${cur.node_label}` : `Écriture refusée : ${cur.method} ${cur.host}`);
      if (cur.run_id) {
        // One refusal stops the whole block: its other waiting writes are cancelled, so nothing is sent for a run that no longer continues.
        q.run("UPDATE workflow_write_approvals SET status = 'refused', decided_at = ?, outcome = ? WHERE owner_id = ? AND run_id = ? AND node_id = ? AND status = 'pending'", now(), "Annulée : une autre écriture du même bloc a été refusée, rien n'a été envoyé.", ownerId, cur.run_id, cur.node_id);
        settleClosed(ownerId, cur.run_id, cur.node_id);
      }
      return writeApprovals.get(ownerId, id)!;
    }
    requireCurrentApproval(ownerId, cur);
    // Reservation: only one caller can move pending → sending, so a double click or a second tab sends nothing twice.
    if (!Number(q.run("UPDATE workflow_write_approvals SET status = 'sending', decided_at = ? WHERE id = ? AND owner_id = ? AND status = 'pending' AND expires_at > ?", now(), id, ownerId, now()).changes))
      throw new WriteApprovalError(409, "Cette approbation a déjà reçu une réponse ou a expiré.");
    if (gate) {
      // Nothing to send: the run continues with the data that reached the block.
      let resultEnc: string | null = null;
      try {
        const held = JSON.parse(unseal(cur.request_enc) ?? "null") as { gate?: boolean; value?: unknown } | null;
        if (held?.gate === true && Object.hasOwn(held, "value") && gateHash(cur.node_id, held.value) === cur.action_hash)
          resultEnc = seal(JSON.stringify({ output: held.value, secrets: [] }));
      } catch { /* An unreadable or changed request must settle as failed, never remain sending. */ }
      const ok = resultEnc !== null;
      q.run("UPDATE workflow_write_approvals SET status = ?, outcome = ?, result_enc = ? WHERE id = ? AND owner_id = ?", ok ? "done" : "failed",
        ok ? "Validée : la suite du workflow continue." : "Échec : données de la validation illisibles ou différentes de la demande approuvée.", resultEnc, id, ownerId);
      audit(ownerId, "approval", `Validation humaine ${ok ? "accordée" : "en échec"} : ${cur.node_label}`);
      if (cur.run_id) await settle(ownerId, cur.run_id, cur.node_id, fetcher);
      return writeApprovals.get(ownerId, id)!;
    }
    if(cur.method==="CONNECTOR_WRITE"){
      let status:WriteStatus="failed",resultEnc:string|null=null;
      try{
        const pin=JSON.parse(unseal(cur.request_enc)??"null") as ConnectorWritePin;
        if(!pin||connectorWriteHash(pin)!==cur.action_hash)throw Error("Périmètre invalide.");
        const {dispatchConnectorWrite}=await import("./workflow-connector-write.js");
        const result=await dispatchConnectorWrite(ownerId,id,pin);
        status=result.status;
        if(status==="done"){
          if(result.output===undefined){status="uncertain";}
          else resultEnc=seal(JSON.stringify({output:result.output,secrets:[]}));
        }
      }catch{status="uncertain";}
      const outcome=status==="done"?"Écriture confirmée par le service.":status==="uncertain"?"Résultat non vérifié : ne pas relancer.":"Refusée : contrat, compte ou autorisation indisponible.";
      q.run("UPDATE workflow_write_approvals SET status=?,outcome=?,result_enc=? WHERE owner_id=? AND id=? AND status='sending'",status,outcome,resultEnc,ownerId,id);
      audit(ownerId,"approval","Écriture native : "+status);
      if(cur.run_id)await settle(ownerId,cur.run_id,cur.node_id,fetcher);
      return writeApprovals.get(ownerId,id)!;
    }
    let status: WriteStatus = "failed"; let outcome = ""; let resultEnc: string | null = null;
    try {
      const req = JSON.parse(unseal(cur.request_enc) ?? "null") as ResolvedRequest | null;
      if (!req?.op || !req.url || req.op.method !== cur.method || hashOf(req) !== cur.action_hash)
        throw new Error("requête illisible ou différente de la demande approuvée");
      const res = await sendRequest(ownerId, req, AbortSignal.timeout(60_000), fetcher);
      const code = (res.output as { status?: number | null })?.status;
      if (res.uncertain) { status = "uncertain"; outcome = res.failed ?? UNCERTAIN_WRITE; }
      else if (res.failed) { status = "failed"; outcome = `Échec : ${res.failed}`; }
      else { status = "done"; outcome = `Envoyée : le service a répondu ${code ?? "?"}.`; resultEnc = seal(JSON.stringify({ output: res.output, secrets: res.secrets })); }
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
  try {
    const snapText = rows[0]!.resume_enc ? unseal(rows[0]!.resume_enc) : null;
    const snap = snapText ? JSON.parse(snapText) : null;
    // « Continuer malgré l'erreur » on a write that certainly failed and of which nothing was sent: the graph goes on with { error }, like a manual run.
    const failedOnly = rows.every((r) => r.status === "failed");
    if (failedOnly && snap?.draft?.nodes?.find((n: { id: string }) => n.id === nodeId)?.config?.onError === "continue") {
      const { resumeAfterApproval } = await import("./workflow-runner.js");
      await resumeAfterApproval(ownerId, runId, nodeId, snap, [], [], fetcher, rows[0]!.outcome.replace(/^Échec : /, ""));
      purge(ownerId, runId, nodeId);
      return;
    }
    if (!rows.every((r) => r.status === "done")) { settleClosed(ownerId, runId, nodeId); return; }
    if (!snap) { closeRun(ownerId, runId, nodeId, "l'état de l'exécution est introuvable : écriture envoyée, la suite n'a pas été exécutée."); purge(ownerId, runId, nodeId); return; }
    const parsed = rows.map(recordedOutput);
    const outputs = parsed.map((p) => p.output as never);
    const secrets = parsed.flatMap((p) => p.secrets);
    const { resumeAfterApproval } = await import("./workflow-runner.js");
    await resumeAfterApproval(ownerId, runId, nodeId, snap, outputs, secrets, fetcher);
  } catch (e) {
    const why = `écriture envoyée, mais la suite n'a pas pu reprendre (${(e as Error).message.slice(0, 200)}).`;
    closeRun(ownerId, runId, nodeId, why);
    q.run("UPDATE workflow_runs SET status = 'error', ended_at = ?, error = ? WHERE owner_id = ? AND id = ? AND status = 'running'", now(), why, ownerId, runId);
  }
  purge(ownerId, runId, nodeId);
}

// Import-time recovery on the persisted database. The runner creates its table afterwards on first boot.
settleOrphans(true);
