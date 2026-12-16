/**
 * The « Lecture de connecteur » block of the workflow runner (workflow-runner.ts): one read-only operation of a connector
 * the owner already set up (HTTP API connector, remote MCP tool, built-in app), pinned by its capability id and schema hash.
 *
 * Operation, stored in an action node's config:
 *   { operation: { kind: "connector_read", bot_id, capability_id, schema_hash, input } }
 *  - bot_id: the agent whose connectors and rules apply (it must belong to the owner).
 *  - input: the arguments; a string « {{/json/pointer}} » is filled from the block's input (same syntax as the HTTP block).
 * The read goes through the same chain as any native tool call (authorize → bindCall → runReserved) on a turn that is
 * tainted from the start: the owner's rules (blocked / needs approval), the contract check and the outbound guard all
 * apply. A refusal, an approval request, a timeout or any error fails the block; a read is never retried here.
 * The answer is external data: it feeds the next blocks only, never an agent. At most MAX_READS per run.
 */
import { bots, users } from "./store.js";
import { universalCapabilitySources } from "./universal-capability-source.js";
import { capabilityProjection } from "./universal-capabilities.js";
import { preflightOperation } from "./universal-operation-contract.js";
import { boundedJson, type Json } from "./workflow-data.js";

export const MAX_READS = 5;
export const READ_TIMEOUT_MS = 20_000;
export interface ConnectorReadOp { kind: "connector_read"; botId: string; capabilityId: string; schemaHash: string; input: Record<string, Json> }

const bad = (m: string): never => { throw new Error(`Lecture de connecteur : ${m}`); };
const ID = /^[A-Za-z0-9_.:-]{1,120}$/;
const HASH = /^[a-f0-9]{64}$/;

/** Strict parse: unknown keys are refused, so a stored block means exactly what the editor showed. */
export function parseConnectorReadOp(raw: unknown): ConnectorReadOp {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad("opération invalide.");
  const o = raw as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => !["kind", "bot_id", "capability_id", "schema_hash", "input"].includes(k));
  if (extra.length) bad("réglage inconnu.");
  if (o.kind !== "connector_read") bad("opération invalide.");
  if (typeof o.bot_id !== "string" || !ID.test(o.bot_id)) bad("choisis l'agent dont les connecteurs sont utilisés.");
  if (typeof o.capability_id !== "string" || !ID.test(o.capability_id)) bad("capacité invalide.");
  if (typeof o.schema_hash !== "string" || !HASH.test(o.schema_hash)) bad("empreinte du contrat invalide : vérifie le contrat dans l'éditeur.");
  const input = o.input === undefined ? {} : o.input;
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("les arguments doivent être un objet.");
  return { kind: "connector_read", botId: o.bot_id as string, capabilityId: o.capability_id as string, schemaHash: o.schema_hash as string, input: boundedJson(input) as Record<string, Json> };
}

/** Contract check only: no network call, no grant. A write or unknown operation is never a pinned read. */
export function preflightConnectorRead(ownerId: string, op: ConnectorReadOp): void {
  const sources = universalCapabilitySources(ownerId, op.botId); // throws when the agent is not the owner's or not eligible
  const cap = capabilityProjection(sources).find((c) => c.id === op.capabilityId);
  if (!cap) bad("cette capacité n'existe plus.");
  if (cap!.effect !== "read-declared") bad("seule une opération déclarée en lecture seule peut être utilisée ici.");
  try { preflightOperation(sources, op.capabilityId, op.schemaHash, op.input); }
  catch (e) { bad(`${(e as Error).message} Vérifie de nouveau le contrat dans l'éditeur.`); }
}

/** One real read through the native chain. Any refusal or failure throws: nothing else runs. */
export async function runConnectorRead(ownerId: string, op: ConnectorReadOp, input: Record<string, Json>, label: string, signal?: AbortSignal, timeoutMs = READ_TIMEOUT_MS): Promise<Json> {
  const bot = bots.owned(ownerId, op.botId);
  const user = users.byId(ownerId);
  if (!bot || !user) return bad("l'agent n'est plus disponible.");
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, timeoutMs);
  try {
    const [{ newTurn }, { dispatchUniversalRead }] = await Promise.all([import("./agent/loop.js"), import("./agent/universal-read-dispatch.js")]);
    const turn = await newTurn(bot, user, 0, ctl.signal, false, { kind: "routine", name: label, text: "", tainted: true });
    turn.tainted = true; turn.scheduledWork = true; // external data is untrusted from the first read
    const { attempted, output } = await dispatchUniversalRead(turn, op.capabilityId, op.schemaHash, input);
    if (!attempted || output.isError || ctl.signal.aborted) bad("refusée, indisponible ou en échec ; rien d'autre n'a été exécuté.");
    const value = output.structured?.value;
    if (value === undefined) bad("le service n'a pas renvoyé de données exploitables.");
    return boundedJson(value);
  } finally { clearTimeout(timer); signal?.removeEventListener("abort", stop); }
}
