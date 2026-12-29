import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// A routine's run on a subscription (Claude Code, Codex) that reaches its time limit: its work goes on in one place only,
// also when the routine works « dans la discussion » (no thread of its own). The engine's computer is a fake here.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-carryon-"));
process.env.SESSION_SECRET = "carryon-secret-carryon-secret-carryon";
delete process.env.NO_SCHEDULER;
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "claude-code:sonnet";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.ENGINE_TURN_TIMEOUT_MINUTES = "0.02"; // 1.2 s
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "OPENROUTER_API_KEY", "ANTHROPIC_AUTH_TOKEN", "FALLBACK_MODELS"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { setEngineHost } = await import("../src/agent/engine.js");
const { resetFailureState } = await import("../src/agent/failures.js");
const { isRunning } = await import("../src/agent/loop.js");
const { routines, runs } = await import("../src/routines.js");
const { botQueue } = await import("../src/store.js");
const { pendingTry } = await import("../src/routinepacing.js");
const { setRoutineOptions } = await import("../src/routineoptions.js");
const { fireRoutine } = await import("../src/scheduler.js");
import type { Row } from "../src/shared.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** `hang`: the next turn does these commands, then never answers until it is stopped. */
let hang: string[] | null = null, turns = 0;
setEngineHost({
  ensure: async () => {}, ready: async () => {}, awake: () => true, kill: async () => {}, writeFile: async () => {}, hold: () => () => {},
  async exec(_bot, _args, _env, _cwd, _input, signal, onLine) {
    const emit = (e: unknown) => onLine(JSON.stringify(e));
    turns++;
    emit({ type: "system", subtype: "init", session_id: "s1" });
    if (hang) {
      const steps = hang;
      hang = null;
      for (const command of steps) {
        emit({ type: "assistant", message: { content: [{ type: "tool_use", id: command, name: "Bash", input: { command } }] } });
        emit({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: command, content: "ok" }] } });
      }
      await new Promise<void>((r) => signal.addEventListener("abort", () => r(), { once: true }));
      return { code: 130, stderr: "" };
    }
    emit({ type: "assistant", message: { content: [{ type: "text", text: "Fait." }] } });
    emit({ type: "result", usage: {} });
    return { code: 0, stderr: "" };
  },
});
after(() => { setEngineHost(null); resetFailureState(); });

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until(probe: () => unknown, label: string, tries = 600) {
  for (let i = 0; i < tries; i++) { if (probe()) return; await sleep(25); }
  throw new Error(`timed out waiting for ${label}`);
}
const idle = (botId: string) => until(() => !isRunning(botId) && !botQueue.unfinished().some((r) => r.bot_id === botId), "the bot to be idle");
await call("POST", "/auth/signup", { email: "carryon@example.com", name: "Lou", password: "password-123", locale: "fr" });
async function limited(name: string, announce: "thread" | "chat", steps: string[]) {
  const bot = (await call("POST", "/bots", { name })).json.bot;
  await call("PATCH", `/bots/${bot.id}`, { model: "claude-code:sonnet" });
  const r = routines.create(bot.id, { name, prompt: "RAPPORT", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
  setRoutineOptions(r.id, { announce });
  hang = steps;
  turns = 0;
  fireRoutine(routines.byId(r.id)!, undefined, { dueAt: Date.now() });
  await until(() => runs.list(r.id)[0].status === "error", "the time limit");
  return { bot, r };
}

for (const announce of ["thread", "chat"] as const) test(`time limit on a subscription, carried on by itself (${announce}): the scheduler does not start the work again`, async () => {
  const { bot, r } = await limited(`Suite ${announce}`, announce, ["make", "ls", "cat out.txt"]);
  await until(() => turns === 2, "the continuation");
  await idle(bot.id);
  assert.equal(pendingTry(r.id), null);
  assert.equal(routines.byId(r.id)!.failures, 0);
});

test("« Continuer » under the time-limit notice, in the main chat: the scheduler's try is dropped", async () => {
  const { bot, r } = await limited("Bouton", "chat", []);
  await idle(bot.id);
  assert.equal(pendingTry(r.id)?.kind, "retry", "nobody took it over yet");
  const notice = ((await call("GET", `/bots/${bot.id}/rows?limit=50`)).json.rows as Row[]).find((x) => x.body.kind === "notice" && x.body.action?.kind === "continue")!;
  assert.equal((await call("POST", `/bots/${bot.id}/rows/${notice.seq}/continue`, {})).status, 200);
  await idle(bot.id);
  assert.equal(turns, 2);
  assert.equal(pendingTry(r.id), null);
});
