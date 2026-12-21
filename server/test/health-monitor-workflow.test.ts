import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

/**
 * .github/workflows/health-monitor.yml, run here step by step without GitHub: its shell step against a local web server
 * that answers like /api/health (server/src/routes.ts), its script steps against issues kept in memory. A degraded
 * service (HTTP 200, "ok":true, "status":"degraded") must be told once, and only once while it lasts; an outage alerts.
 */
const file = readFileSync(path.join(import.meta.dirname, "..", "..", ".github", "workflows", "health-monitor.yml"), "utf8").split("\n");
interface Step { name: string; when: string; run?: string; script?: string }
const indent = (l: string) => l.length - l.trimStart().length;
/** The steps of the workflow's only job: their name, their `if:` and the text of their `run: |` or `script: |` block. */
const steps: Step[] = [];
for (let i = 0; i < file.length; i++) {
  const name = /^\s*- name: (.+)$/.exec(file[i]);
  if (name) { steps.push({ name: name[1], when: "" }); continue; }
  const last = steps.at(-1);
  if (!last) continue;
  const when = /^\s*if: (.+)$/.exec(file[i]);
  if (when) last.when = when[1];
  const block = /^\s*(run|script): \|$/.exec(file[i]);
  if (!block) continue;
  const lines: string[] = [], base = indent(file[i]);
  while (i + 1 < file.length && (!file[i + 1].trim() || indent(file[i + 1]) > base)) lines.push(file[++i].slice(base + 2));
  last[block[1] as "run" | "script"] = lines.join("\n");
}
/** `steps.health.outputs.x == 'y'` (or !=): the only form of condition this workflow uses. */
const holds = (when: string, out: Record<string, string>) => {
  if (!when) return true;
  const m = /^steps\.health\.outputs\.(\w+) (==|!=) '([^']*)'$/.exec(when);
  assert.ok(m, `a condition this test cannot read: ${when}`);
  return ((out[m![1]] ?? "") === m![3]) === (m![2] === "==");
};

let answer: { status: number; body: object } = { status: 200, body: {} };
const health = (status: "ok" | "degraded" | "down", code: string) => { answer = { status: status === "down" ? 503 : 200, body: { ok: status !== "down", status, code, version: "1.0.0", commit: "unknown", builtAt: "unknown" } }; };
const server = createServer((_req, res) => { res.writeHead(answer.status, { "content-type": "application/json" }); res.end(JSON.stringify(answer.body)); });
const root = mkdtempSync(path.join(tmpdir(), "sklubot-health-wf-"));
let url = "";
before(async () => {
  mkdirSync(path.join(root, "bin"));
  writeFileSync(path.join(root, "bin", "sleep"), "#!/bin/sh\nexit 0\n", { mode: 0o755 }); // no real wait between two tries
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/health`;
});
after(() => { server.closeAllConnections(); server.close(); rmSync(root, { recursive: true, force: true }); });

interface Issue { number: number; title: string; body: string; labels: string[]; state: "open" | "closed"; comments: string[] }
let issues: Issue[] = [];
const find = (n: number) => issues.find((i) => i.number === n)!;
const github = { rest: { issues: {
  getLabel: async () => ({}), createLabel: async () => ({}),
  listForRepo: async (o: { labels: string; state: string }) => ({ data: issues.filter((i) => i.labels.includes(o.labels) && i.state === o.state).map((i) => ({ ...i })).reverse() }),
  create: async (o: { title: string; body: string; labels: string[] }) => { issues.push({ number: issues.length + 1, state: "open", comments: [], title: o.title, body: o.body, labels: o.labels }); },
  createComment: async (o: { issue_number: number; body: string }) => { find(o.issue_number).comments.push(o.body); },
  update: async (o: { issue_number: number; state?: "open" | "closed"; title?: string }) => { const i = find(o.issue_number); if (o.state) i.state = o.state; if (o.title) i.title = o.title; },
} } };

/** One run of the workflow; returns whether GitHub would mark it as failed (and mail about it). */
async function monitor(): Promise<{ failed: boolean }> {
  const output = path.join(root, "output");
  writeFileSync(output, "");
  const check = steps.find((s) => s.run)!;
  await new Promise<void>((resolve, reject) => {
    const child = spawn("bash", ["-e", "-c", check.run!], { stdio: "inherit", env: { PATH: `${path.join(root, "bin")}:${process.env.PATH}`, URL: url, GITHUB_OUTPUT: output, no_proxy: "127.0.0.1" } });
    child.on("error", reject); child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`the check step ended with ${code}`))));
  });
  const out: Record<string, string> = {};
  const lines = readFileSync(output, "utf8").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const multi = /^(\w+)<<(\w+)$/.exec(lines[i]), one = /^(\w+)=(.*)$/.exec(lines[i]);
    if (multi) { const text: string[] = []; while (lines[++i] !== multi[2]) text.push(lines[i]); out[multi[1]] = text.join("\n"); }
    else if (one) out[one[1]] = one[2];
  }
  let failed = false;
  const core = { setFailed: () => { failed = true; }, warning: () => {}, notice: () => {}, info: () => {} };
  const context = { repo: { owner: "o", repo: "r" }, serverUrl: "https://github.example", runId: 1 };
  for (const s of steps) {
    if (!s.script || !holds(s.when, out)) continue;
    const env = Object.fromEntries(Object.entries(out).map(([k, v]) => [k.toUpperCase(), v]));
    await new Function("github", "context", "core", "process", `return (async () => {${s.script}\n})()`)(github, context, core, { env });
  }
  return { failed };
}
const open = () => issues.filter((i) => i.state === "open");
const skip = process.platform === "win32" ? "Windows host: the step is a POSIX shell script" : false;

test("a healthy service: no ticket, a green run", { skip }, async () => {
  issues = []; health("ok", "ok");
  assert.deepEqual(await monitor(), { failed: false });
  assert.deepEqual(issues, []);
});

test("a service that is down: a ticket and a failed run, closed once it answers again", { skip }, async () => {
  issues = []; health("down", "db_write_failed");
  assert.deepEqual(await monitor(), { failed: true });
  assert.equal(open().length, 1);
  assert.match(open()[0].title, /en panne/);
  health("ok", "ok");
  assert.deepEqual(await monitor(), { failed: false });
  assert.deepEqual(open(), []);
});

test("a degraded service is told once: one ticket, no repeat and no failed run while the reason stays the same", { skip }, async () => {
  issues = []; health("degraded", "no_backup");
  for (let i = 0; i < 4; i++) assert.deepEqual(await monitor(), { failed: false });
  assert.equal(issues.length, 1, "one ticket, not one per run");
  assert.match(issues[0].title, /dégradé.*no_backup/i);
  assert.deepEqual(issues[0].comments, [], "nothing is repeated");
  // Another reason is news: one line on the same ticket, then silence again.
  health("degraded", "disk_low");
  for (let i = 0; i < 3; i++) await monitor();
  assert.equal(issues.length, 1);
  assert.match(issues[0].title, /disk_low/);
  assert.equal(issues[0].comments.length, 1);
  health("ok", "ok");
  await monitor();
  assert.deepEqual(open(), []);
});

test("an outage during a degraded state is an alert of its own, and its end leaves the degraded ticket open", { skip }, async () => {
  issues = []; health("degraded", "no_backup");
  await monitor();
  health("down", "disk_full");
  assert.deepEqual(await monitor(), { failed: true });
  assert.equal(open().length, 2);
  health("degraded", "no_backup");
  assert.deepEqual(await monitor(), { failed: false });
  assert.deepEqual(open().map((i) => /no_backup/.test(i.title)), [true], "the outage is over, the degraded state is not");
});
