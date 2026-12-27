import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "ollobu-checkin-"));
process.env.SESSION_SECRET = "checkin-test-secret-checkin-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
for (const k of ["AUX_MODEL","FALLBACK_MODEL","FALLBACK_MODELS","DEMO_MODE","HOSTED_MODE","OPENROUTER_API_KEY","ANTHROPIC_API_KEY","OPENAI_API_KEY","XAI_API_KEY"]) delete process.env[k];
const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { bots, settings, rows, history } = await import("../src/store.js");
const { fireCheckin } = await import("../src/scheduler.js");
const { enqueue, onTurnEvent } = await import("../src/agent/loop.js");
const { getLive, subscribe } = await import("../src/bus.js");
let answer = "Rien de neuf.";
let sources: { url: string; title: string }[] | undefined;
let approval = false;
let calls = 0;
const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
registerProvider({
  id: "script", label: "Script", models: ["script-1"], available: () => true,
  async runTurn(req) {
    if (req.system.length < 2000) return { content: [{ type: "text", text: "[]" }], stopReason: "end", model: "script-1", usage };
    calls++;
    if (approval) return { content: [{ type: "tool_use", id: "ask", name: "ask_user", input: { question: "Dois-je valider ce devis ?", options: ["Oui","Non"] } }], stopReason: "tool_use", model: "script-1", usage };
    req.onText?.(answer.slice(0, 5)); req.onText?.(answer.slice(5));
    return { content: [{ type: "text", text: answer }], stopReason: "end", model: "script-1", usage, sources };
  },
});
let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
  return {status: res.status, json: await res.json() as any};
}
await call("POST", "/auth/signup", { email: "checkin@example.invalid", name: "Camille", password: "password-1", locale: "fr" });
const user = (await call("GET", "/me")).json.user.id as string;
const bot = (await call("GET", "/bots")).json.bots.find((b: any) => b.primary);
await call("PATCH", `/bots/${bot.id}`, {model: "script:script-1"});
const replies: string[] = [];
const delivered: string[] = [];
onTurnEvent(e=> { if (e.bot.id === bot.id && e.type === "reply") replies.push(e.text); });
subscribe(user, e => { if (e.type === "rows" && e.botId === bot.id) for (const r of e.rows) if (r.body.kind === "message" && r.body.role === "assistant") delivered.push(r.body.text); });
const messages = () => rows.all(bot.id,bots.byId(bot.id)!.generation).filter(r=>r.body.kind==="message"&&r.body.role==="assistant");
async function wait(before: number) {
  for (let i=0;i<800;i++) { if (calls>before && !getLive(bot.id).running) return; await new Promise(r=>setTimeout(r,25)); }
  throw Error("check-in did not finish");
}
async function run(text: string, checkin = true) {
  answer = text; const before=calls;
  if (checkin) fireCheckin(user,settings.checkins(user).quietStreak);
  else enqueue(bot.id,{kind:"system",text:"A generic background report",unattended:true,report:true});
  await wait(before);
}
test("a streamed no-news scheduled check-in never creates or emits a chat reply", async () => {
  const before=messages().length, n=replies.length, d=delivered.length, streak=settings.checkins(user).quietStreak, count=calls, unread=bots.byId(bot.id)!.unread;
  await run("Rien de neuf.");
  assert.equal(messages().length,before); assert.equal(replies.length,n); assert.equal(delivered.length,d);
  assert.equal(settings.checkins(user).quietStreak,streak+1);
  assert.equal(calls,count+1,"no empty-reply retry");
  await run("没有变化。");
  assert.equal(messages().length,before); assert.equal(replies.length,n); assert.equal(delivered.length,d);
  assert.equal(settings.checkins(user).quietStreak,streak+2);
  assert.equal(bots.byId(bot.id)!.unread,unread);
  assert.ok(JSON.stringify(history.load(bot.id,bots.byId(bot.id)!.generation)).includes("Rien de neuf"),"history retained");
});
test("real changes, action, error, question or citation stay visible, even with no-news prefix", async () => {
  for (const words of ["Rien de neuf. Le client a validé le devis.", "Aucun changement. Merci de confirmer le paiement.", "Nothing new. Backup failed.", "Rien de neuf. Puis-je déplacer le rendez-vous ?"]) {
    const before=messages().length;
    await run(words);
    assert.equal(messages().length,before+1);
    assert.equal(replies.at(-1),words);
    assert.equal(settings.checkins(user).quietStreak,0);
  }
  sources=[{url:"https://example.invalid/source",title:"Evidence"}];
  const before=messages().length;
  await run("Nothing new.");
  assert.equal(messages().length,before+1);
  assert.equal(replies.at(-1),"Nothing new.");
  sources=undefined;
});
test("generic system report is not a check-in and leaves quiet streak alone", async () => {
  settings.saveCheckins(user,{...settings.checkins(user),quietStreak:4});
  const before=messages().length;
  await run("Rien de neuf.",false);
  assert.equal(messages().length,before+1);
  assert.equal(replies.at(-1),"Rien de neuf.");
  assert.equal(settings.checkins(user).quietStreak,4);
});
test("check-in question card still reaches the owner", async () => {
  const before=rows.all(bot.id,bots.byId(bot.id)!.generation).filter(r=>r.body.kind==="card").length, count=calls;
  approval=true; fireCheckin(user,4); await wait(count); approval=false;
  assert.ok(rows.all(bot.id,bots.byId(bot.id)!.generation).filter(r=>r.body.kind==="card").length>before);
  assert.equal(settings.checkins(user).quietStreak,0);
});
