/**
 * WF02 — what a companion may do with the Workflow Studio:
 *  - workflow_list: read the owner's workflows (active or not, last run);
 *  - workflow_create_draft: compose an editable DRAFT from a request (workflow-composer.ts). Never activates it;
 *  - workflow_run: start a run of a saved workflow, only with the owner's permission (a card every time: strict, once).
 *    The run's outside actions still wait for their own bound approvals in the studio.
 * There is no tool to activate, deactivate or approve: those stay the owner's own actions in the studio.
 */
import { randomUUID } from "node:crypto";
import type { BuiltinTool } from "./agent/tools.js";
import { clip } from "./store.js";
import { composeWorkflow } from "./workflow-composer.js";
import { validateWorkflowGraph, type WorkflowDraft } from "./workflow-graph.js";
import { workflowDrafts, workflowEngine, workflowService } from "./workflow-runtime.js";
import { composerAsk, runDraftNow } from "./workflow-run-routes.js";

const ownersOnly = (c: { bot: { userId: string }; user: { id: string } }) => c.bot.userId === c.user.id;

export const workflowTools: BuiltinTool[] = [
  {
    spec: { name: "workflow_list", description: "List the user's Workflow Studio workflows: id, name, draft revision, whether it is active (and which revision), and its last run.", inputSchema: { type: "object", properties: {} } },
    activity: "reading", label: "Lire les workflows", group: "routines", parallel: true,
    run: async (_a, c) => {
      if (!ownersOnly(c)) return { content: "Only the owner's own companions can see the workflows.", isError: true };
      const rows = workflowDrafts.list(c.user.id).map((w) => {
        const act = workflowService.activationOf(c.user.id, w.draft.id);
        const last = workflowEngine.listRuns(c.user.id, w.draft.id, 1)[0];
        return `- ${w.draft.id} « ${(w.draft as WorkflowDraft).name ?? w.draft.nodes[0]?.label ?? "Workflow"} » v${w.revision}, ${w.draft.nodes.length} nodes, ${act ? `ACTIVE (v${act.revision}, ${act.triggerType})` : "draft (not active)"}${last ? `, last run ${last.status}` : ""}`;
      });
      return { content: rows.length ? rows.join("\n") : "No workflow yet.", summary: `${rows.length} workflow(s)` };
    },
  },
  {
    spec: {
      name: "workflow_create_draft",
      description: "Create an editable DRAFT workflow in the Workflow Studio from a description of what to automate (trigger, steps, approvals). The draft is never activated: the user reviews, saves and activates it themselves.",
      inputSchema: { type: "object", properties: { request: { type: "string", description: "What the workflow should do, in the user's words." } }, required: ["request"] },
    },
    activity: "writing", label: "Proposer un workflow", group: "routines", audited: true,
    run: async (a, c) => {
      if (!ownersOnly(c)) return { content: "Only the owner's own companions can create workflows.", isError: true };
      const request = String(a.request ?? "").trim();
      if (!request) return { content: "Describe the workflow to create.", isError: true };
      const composed = await composeWorkflow(request, { id: "wf_" + randomUUID().replace(/-/g, "").slice(0, 24), ownerId: c.user.id, botId: c.bot.id, ask: composerAsk(c.user.id, c.bot.id) });
      try {
        const item = workflowDrafts.create(c.user.id, composed.draft);
        const issues = validateWorkflowGraph(item.draft).issues.length;
        return { content: `Draft ${item.draft.id} « ${composed.draft.name} » created (${composed.draft.nodes.length} steps, ${composed.source === "model" ? "composed" : `from the template ${composed.templateId}`}). It is NOT active. ${issues ? `${issues} field(s) still to fill in the studio.` : ""} Tell the user to open Workflow Studio to review and activate it.`, summary: clip(composed.draft.name ?? "Workflow", 60) };
      } catch (e) { return { content: (e as Error).message, isError: true }; }
    },
  },
  {
    spec: {
      name: "workflow_run",
      description: "Start one run of a saved workflow now (asks the user's permission each time). Outside actions in the run still wait for the user's approval in the studio.",
      inputSchema: { type: "object", properties: { workflowId: { type: "string" }, payload: { type: "object", description: "Optional input, read by the workflow as {{trigger.payload.*}}." } }, required: ["workflowId"] },
    },
    activity: "planning", label: "Exécuter un workflow", group: "routines", audited: true,
    gate: (a) => ({ key: `workflow run: ${String(a.workflowId ?? "")}`, strict: true, once: true, source: "Workflow Studio", title: "Allow {bot} to run the workflow {id}?", reason: "run a workflow", vars: { id: clip(String(a.workflowId ?? ""), 60) } }),
    run: async (a, c) => {
      if (!ownersOnly(c)) return { content: "Only the owner's own companions can run workflows.", isError: true };
      try {
        const run = runDraftNow(c.user.id, String(a.workflowId ?? ""), a.payload && typeof a.payload === "object" ? a.payload : {});
        return { content: `Run ${run.id} started (${run.status}). Steps that act outside wait for the user's approval in Workflow Studio.`, summary: run.id };
      } catch (e) { return { content: (e as Error).message, isError: true }; }
    },
  },
];
