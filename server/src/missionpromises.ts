/**
 * Promesses prouvées (idée tirée de Rattle, anthropics/rattle : une fonction annonce ce qu'elle garantit
 * — « ensures » — et le compilateur refuse le programme tant que la preuve manque ; ici l'idée seulement, aucun code repris).
 *
 * Une mission porte une liste de promesses : ce qui doit être vrai quand elle est finie. Le propriétaire ou le bot les
 * écrit ; le bot ne peut marquer la mission « done » que lorsque CHAQUE promesse est rattachée à une preuve qui existe
 * encore au moment de la clôture (missionResultExists la revérifie : une preuve supprimée entre-temps ne compte plus).
 * Une promesse tenue n'est jamais réécrite ; le propriétaire peut retirer une promesse non tenue.
 * Ce contrôle établit l'existence et la provenance d'une preuve, pas sa qualité : le propriétaire juge le contenu.
 *
 * Table créée au chargement ; les lignes partent avec leur mission.
 */
import { q } from "./db.js";
import { clip, now } from "./store.js";
import type { MissionPromise } from "./missiontypes.js";

q.run(`CREATE TABLE IF NOT EXISTS mission_promises (
  id INTEGER PRIMARY KEY AUTOINCREMENT, mission_id TEXT NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  text TEXT NOT NULL, author_kind TEXT NOT NULL, author_id TEXT NOT NULL,
  proof_kind TEXT, proof_ref TEXT, proof_label TEXT NOT NULL DEFAULT '', proof_bot_id TEXT, kept_at INTEGER, created_at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS mission_promises_mission ON mission_promises(mission_id, id)");

export const MAX_PROMISES = 10;
export const PROOF_KINDS = ["execution", "decision", "page", "creation", "file"] as const;
export type ProofLink = { kind: string; ref: string; target_bot_id: string | null };
type Row = { id: number; mission_id: string; text: string; author_kind: string; author_id: string; proof_kind: string | null; proof_ref: string | null; proof_label: string; proof_bot_id: string | null; kept_at: number | null; created_at: number };

const rowsOf = (missionId: string): Row[] => q.all<Row>("SELECT * FROM mission_promises WHERE mission_id = ? ORDER BY id", missionId);
const proofOf = (r: Row): ProofLink | null => r.proof_kind && r.proof_ref ? { kind: r.proof_kind, ref: r.proof_ref, target_bot_id: r.proof_bot_id } : null;

/** Promises of a mission; `verify` (when given) re-checks each attached proof now, so a deleted proof reads as not kept. */
export function listPromises(missionId: string, verify?: (l: ProofLink) => boolean): MissionPromise[] {
  return rowsOf(missionId).map((r) => {
    const proof = proofOf(r);
    const kept = !!proof && (!verify || verify(proof));
    return {
      id: r.id, text: r.text, author: r.author_kind === "bot" ? "bot" : "user", kept,
      proof: proof ? { kind: proof.kind, ref: proof.ref, label: r.proof_label, at: r.kept_at } : null,
      createdAt: r.created_at,
    };
  });
}

/** Adds promises (trimmed, deduplicated, at most MAX_PROMISES per mission). Returns how many were added. */
export function addPromises(missionId: string, texts: unknown, author: { kind: "user" | "bot"; id: string }): { added: number; full: boolean } {
  const list = (Array.isArray(texts) ? texts : [texts]).filter((t): t is string => typeof t === "string")
    .map((t) => clip(t.replace(/\s+/g, " ").trim(), 300)).filter(Boolean);
  const existing = rowsOf(missionId);
  const seen = new Set(existing.map((r) => r.text.toLowerCase()));
  let added = 0;
  let full = false;
  for (const text of list) {
    if (seen.has(text.toLowerCase())) continue;
    if (existing.length + added >= MAX_PROMISES) { full = true; break; }
    q.run("INSERT INTO mission_promises (mission_id, text, author_kind, author_id, created_at) VALUES (?, ?, ?, ?, ?)", missionId, text, author.kind, author.id, now());
    seen.add(text.toLowerCase());
    added++;
  }
  return { added, full };
}

/** Attaches a proof to one promise. The caller has already verified the proof (missionResultExists). */
export function keepPromise(missionId: string, promiseId: number, link: ProofLink, label: string): boolean {
  return q.run(
    "UPDATE mission_promises SET proof_kind = ?, proof_ref = ?, proof_label = ?, proof_bot_id = ?, kept_at = ? WHERE id = ? AND mission_id = ?",
    link.kind, link.ref, clip(label, 200), link.target_bot_id, now(), promiseId, missionId,
  ).changes > 0;
}

/** Removes a promise that is not kept yet (a kept promise stays, with its proof). */
export function removePromise(missionId: string, promiseId: number): "removed" | "kept" | "missing" {
  const r = q.get<Row>("SELECT * FROM mission_promises WHERE id = ? AND mission_id = ?", promiseId, missionId);
  if (!r) return "missing";
  if (r.kept_at != null) return "kept";
  q.run("DELETE FROM mission_promises WHERE id = ?", promiseId);
  return "removed";
}

/** Promises not backed by a proof that still holds now — the reason a « done » is refused. */
export function unkeptPromises(missionId: string, verify: (l: ProofLink) => boolean): MissionPromise[] {
  return listPromises(missionId, verify).filter((p) => !p.kept);
}

/** The lines the bot reads in its brief and in mission_update's state. */
export function promisesText(missionId: string, verify: (link: ProofLink) => boolean): string {
  const list = listPromises(missionId, verify);
  if (!list.length) return "";
  return list.map((p) => `- [${p.kept ? "kept" : p.proof ? "to prove: previous proof unavailable, verify before retrying" : "to prove"}] #${p.id} ${p.text}${p.kept && p.proof ? ` (proof: ${p.proof.kind} ${p.proof.label || p.proof.ref})` : ""}`).join("\n");
}
