import { text as tx } from "../i18n/lookup.ts";
import type { WorkflowDraft } from "../../../server/src/workflow-draft.js";
import { newUuid } from "../lib/uuid.ts";

export const EXPORT_FORMAT = "sklubot-workflow";
const uuid = () => newUuid().replace(/-/g, "");

/** The file written by « Exporter »: the graph only. Saved keys stay on the server (references removed), pinned test data and bot assignments belong to this account and are left out. */
export function exportWorkflow(draft: WorkflowDraft): string {
  const nodes = draft.nodes.map((n) => {
    const { agentId: _agent, ...node } = n;
    let config = node.config;
    if (config && "pinned" in config) { const { pinned: _pin, ...rest } = config; config = rest; }
    const op = config?.operation as Record<string, unknown> | undefined;
    if (op?.kind === "artifact_record") config = { ...config, operation: { ...op, pageToken: "" } }; // rebind to an owned artifact after import
    if (op && op.kind === "http" && "credentialId" in op) { const { credentialId: _drop, ...rest } = op; config = { ...config, operation: rest }; }
    return config === node.config ? node : { ...node, config };
  });
  return JSON.stringify({ format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(), nodes, edges: draft.edges }, null, 2);
}
/** Reads an exported file (or a bare {nodes, edges}) into a new draft for this account; the server validates it. */
export function importWorkflow(text: string, ownerId: string): WorkflowDraft {
  if (text.length > 500_000) throw Error(tx("workflow.templates.fileTooBig", "File too large (500 KB at most)."));
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw Error(tx("workflow.templates.notJson", "This file is not readable JSON.")); }
  const o = data as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.nodes) || !Array.isArray(o.edges)) throw Error(tx("workflow.templates.noWorkflow", "This file contains no workflow (blocks and links expected)."));
  if (o.format !== undefined && o.format !== EXPORT_FORMAT) throw Error(tx("workflow.templates.unknownFormat", "Unknown workflow format."));
  return { id: "wf_" + uuid(), ownerId, version: 1, status: "draft", nodes: (o.nodes as WorkflowDraft["nodes"]).map(n=>{const op=n?.config?.operation as Record<string,unknown>|undefined;return op?.kind==="artifact_record"?{...n,config:{...n.config,operation:{...op,pageToken:""}}}:n;}), edges: o.edges as WorkflowDraft["edges"] };
}

