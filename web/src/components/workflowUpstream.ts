import type { WorkflowDraft } from "../../../server/src/workflow-draft.js";
import type { WorkflowRun } from "./WorkflowRunPanel";
import type { UpstreamFields } from "./WorkflowDataEditor";

/** Ignore canvas position only: data, agent, labels and connections in the producer's
 * dependency graph must still match the saved revision that produced the output. */
function producerSignature(draft: WorkflowDraft, id: string): string {
  const visited = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const next = stack.pop()!;
    if (visited.has(next)) continue;
    visited.add(next);
    for (const edge of draft.edges) if (edge.target === next) stack.push(edge.source);
  }
  const nodes = draft.nodes.filter(n => visited.has(n.id)).map(({position: _position, ...n}) => n).sort((a,b)=>a.id.localeCompare(b.id));
  const edges = draft.edges.filter(e=>visited.has(e.target)).map(e=>[e.source,e.target]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return JSON.stringify({nodes,edges});
}

/** Observe a node only if the run and its producer graph still match. */
export function workflowRunStep(draft: WorkflowDraft, saved: WorkflowDraft, revision: number, id: string, run: WorkflowRun | null) {
  if (!run || run.draftId !== saved.id || draft.id !== saved.id || run.revision !== revision) return undefined;
  if (producerSignature(draft,id)!==producerSignature(saved,id)) return undefined;
  return run.steps.find(s=>s.nodeId===id);
}

/** Historical output is a sample, never authority to run. Scope it to the saved workflow
 * and revision. Multiple incoming branches cannot be treated as one arbitrary sample:
 * the runner applies its own branch and merge rules. Still show each known field set. */
export function workflowUpstream(draft: WorkflowDraft, saved: WorkflowDraft, revision: number, nodeId: string, run: WorkflowRun | null): UpstreamFields {
  if (!run || run.draftId !== saved.id || draft.id !== saved.id || run.revision !== revision) return [];
  const parents = [...new Set(draft.edges.filter(e=>e.target===nodeId).map(e=>e.source))];
  return parents.flatMap(id=>{
    const step = workflowRunStep(draft,saved,revision,id,run);
    if (!step || step.status!=="ok" || step.uncertain || !step.fields?.length) return [];
    let value: unknown,joinSample:unknown;
    if (!step.partial && typeof step.output==="string") {
      try { joinSample=JSON.parse(step.output); if(parents.length===1)value=joinSample; } catch { /* prefixed or truncated output is not valid JSON */ }
    }
    return [{nodeId:id,label:draft.nodes.find(n=>n.id===id)?.label ?? step.label,fields:step.fields,value,joinSample,partial:step.partial}];
  });
}
