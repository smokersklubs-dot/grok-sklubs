// Child process for workflow-resume-restart.test.ts: one "life" of the server on a shared DATA_DIR.
import type { WorkflowDraft } from "../../src/workflow-draft.js";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.SESSION_SECRET = "wf-resume-secret-wf-resume-secret";
process.env.NO_SCHEDULER = "1";
const mode = process.argv[2]!;
const origin = process.argv[3]!;
const { users } = await import("../../src/store.js");
const { hashPassword } = await import("../../src/auth.js");
const { runWorkflow, workflowRuns } = await import("../../src/workflow-runner.js");
const { writeApprovals } = await import("../../src/workflow-write-approvals.js");
const out: Record<string, unknown> = {};
if (mode === "hold") {
  const u = users.create("resume-restart@example.test", "R", hashPassword("owner-password-1"), "fr");
  const d: WorkflowDraft = { id: "rr1", ownerId: u.id, version: 1, status: "draft", nodes: [
    { id: "t", kind: "trigger", label: "Départ", config: { input: { id: 9 } } },
    { id: "w", kind: "action", label: "Envoi", config: { operation: { kind: "http", method: "POST", url: origin + "/restart", retries: 0, body: { mode: "input" } } } },
    { id: "p", kind: "action", label: "Garder", config: { operation: { kind: "select", path: "/body/got" } } },
    { id: "r", kind: "report", label: "Rapport" },
  ], edges: [{ id: "e1", source: "t", target: "w" }, { id: "e2", source: "w", target: "p" }, { id: "e3", source: "p", target: "r" }] };
  const run = await runWorkflow(d, u.id, { source: "schedule", revision: 1 });
  out.runId = run.id; out.status = run.status; out.approvalId = writeApprovals.list(u.id, "pending")[0]?.id;
} else if (mode === "approve") {
  const u = users.byEmail("resume-restart@example.test")!;
  const a = writeApprovals.list(u.id, "pending")[0]!;
  const before = workflowRuns.get(u.id, a.runId!)!.status;
  const res = await writeApprovals.decide(u.id, a.id, "approve");
  const run = workflowRuns.get(u.id, a.runId!)!;
  out.before = before; out.approval = res.status; out.status = run.status; out.result = run.result; out.error = run.error;
} else if (mode === "again") {
  const u = users.byEmail("resume-restart@example.test")!;
  out.pending = writeApprovals.list(u.id, "pending").length;
  const all = writeApprovals.list(u.id);
  out.statuses = all.map((x) => x.status);
}
console.log("RESULT " + JSON.stringify(out));
process.exit(0);
