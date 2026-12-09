/**
 * WF02 — « Demander à {companion} »: from a request in the owner's words, the companion proposes an editable DRAFT
 * workflow. The model answers with a JSON graph over the node registry; the server validates it like any save. When the
 * model is not available or its answer is not a valid graph, the closest template is used instead, and the answer says
 * so (`source: "template"`). A composed workflow is only ever a draft: it is never activated, run or approved here.
 */
import { NODE_DEFS, nodeDef, defaultConfig } from "./clientshared/workflownodes.js";
import { instantiateTemplate, templateById } from "./clientshared/workflowtemplates.js";
import { validateWorkflowGraph, type WorkflowDraft } from "./workflow-graph.js";

export type ComposeAsk = (system: string, prompt: string) => Promise<string>;
export interface Composed { draft: WorkflowDraft; source: "model" | "template"; templateId?: string; note: string }

const CATALOG = NODE_DEFS.map((d) => `${d.type} (${d.category}${d.handles.length > 1 ? `; outputs ${d.handles.join("/")}` : ""}${d.type === "logic.switch" ? "; outputs case_0..case_n/default" : ""}): ${d.fields.map((f) => `${f.key}${f.required ? "*" : ""}`).join(", ") || "no fields"}`).join("\n");
const SYSTEM = `You design automation workflows for SKLUBOT. Answer with ONE JSON object only, no prose:
{"name": string, "nodes": [{"id": string, "type": string, "label": string (French, short), "config": object}], "edges": [{"source": id, "target": id, "sourceHandle"?: string}]}
Rules: exactly one trigger node first; the graph has no cycle (use logic.loop for repetition); at most 12 nodes; ids are short [a-z0-9_]; templates read earlier results as {{nodes.<id>.text}} (agent), {{trigger.payload.<field>}}, {{item}} inside a loop body.
Any send, post, payment, deletion or app write MUST be preceded by a human.approval node. Social content is only ever a social.draft (never published). Leave botId out: the server fills it.
Node types (fields, * required):
${CATALOG}`;

/** The template closest to a request (keywords in French and English). */
export function pickTemplate(request: string): string {
  const r = request.toLowerCase();
  if (/(post|publication|réseau|reseau|social|instagram|linkedin)/.test(r)) return "daily-post";
  if (/(e-?mail|mail|courriel|boîte|inbox)/.test(r)) return "mail-triage";
  if (/(webhook|formulaire|form)/.test(r)) return "webhook-reply";
  if (/(fichier|file|dossier|folder|upload)/.test(r)) return "file-intake";
  if (/(veille|hebdo|weekly|rss|flux|feed|surveill)/.test(r)) return "weekly-watch";
  return "manual-check";
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

/** Turns the model's graph into a draft; null when it is not a valid one. */
export function draftFromModel(raw: unknown, o: { id: string; ownerId: string; botId?: string }): WorkflowDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as { name?: unknown; nodes?: unknown; edges?: unknown };
  if (!Array.isArray(g.nodes) || !Array.isArray(g.edges) || g.nodes.length > 30 || g.edges.length > 60) return null;
  const NEEDS_BOT = new Set(["agent.ask", "agent.delegate", "design.creation", "trigger.email", "trigger.file"]);
  const nodes = [];
  for (const n of g.nodes as Record<string, unknown>[]) {
    const def = typeof n?.type === "string" ? nodeDef(n.type) : undefined;
    if (!def || typeof n.id !== "string") return null;
    const known = new Set(def.fields.map((f) => f.key));
    const given = n.config && typeof n.config === "object" && !Array.isArray(n.config) ? Object.fromEntries(Object.entries(n.config as Record<string, unknown>).filter(([k]) => known.has(k))) : {};
    const config: Record<string, unknown> = { ...defaultConfig(def.type), ...given };
    if (NEEDS_BOT.has(def.type) && o.botId) config.botId = o.botId;
    nodes.push({ id: n.id.slice(0, 80), kind: def.category, type: def.type, label: String(n.label ?? def.type).slice(0, 120) || def.type, config });
  }
  const edges = (g.edges as Record<string, unknown>[]).map((e, i) => ({ id: `e${i + 1}`, source: String(e?.source ?? ""), target: String(e?.target ?? ""), ...(typeof e?.sourceHandle === "string" ? { sourceHandle: e.sourceHandle } : {}) }));
  const draft: WorkflowDraft = { id: o.id, ownerId: o.ownerId, version: 1, status: "draft", name: String(g.name ?? "Workflow").slice(0, 120) || "Workflow", nodes: nodes as WorkflowDraft["nodes"], edges };
  if (!validateWorkflowGraph(draft).ok) return null;
  // Outside actions need no approval node here: the engine itself gates every one of them (workflow-engine.ts).
  return draft;
}

export async function composeWorkflow(request: string, o: { id: string; ownerId: string; botId?: string; ask: ComposeAsk | null }): Promise<Composed> {
  const text = request.trim().slice(0, 2000);
  if (o.ask) {
    try {
      const answer = await o.ask(SYSTEM, `Request: ${text}`);
      const draft = draftFromModel(extractJson(answer), o);
      if (draft) return { draft, source: "model", note: "Proposed by the companion. Review every step, then save; nothing runs until you activate it." };
    } catch { /* falls back to a template */ }
  }
  const templateId = pickTemplate(text);
  const draft = instantiateTemplate(templateById(templateId)!, { id: o.id, ownerId: o.ownerId, botId: o.botId, name: text.slice(0, 80) || undefined }) as WorkflowDraft;
  if (templateId === "manual-check") {
    const ask = draft.nodes.find((n) => n.id === "ask");
    if (ask) ask.config = { ...ask.config, instructions: `${text}\n\n{{trigger.payload.request}}`.slice(0, 4000) };
  }
  return { draft, source: "template", templateId, note: o.ask ? "The companion's answer was not a valid workflow: the closest template was used." : "No model is available: the closest template was used." };
}
