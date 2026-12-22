import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { WebSocket } from "ws";

// What suspending an account stops (suspension.ts), against a fake `docker` on the PATH:
//  - its turns, its background jobs, its computers (kept, asleep) and its open screens; nothing starts them again;
//  - its public pages and links, only when the operator suspended it — a late payment never takes a customer's pages down;
//  - nothing of the account is deleted; if the person deletes it, the same address cannot open a new account.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-suspend-"));
process.env.DATA_DIR = path.join(root, "data");
Object.assign(process.env, {
  SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "linux", BOT_LINK: "socket",
  HOSTED_MODE: "1", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", FREE_PLAN_COMPUTER: "personal", PUBLIC_URL: "https://bots.example.test", DEFAULT_MODEL: "slow:slow-1", COMPUTER_WAIT_SEC: "1",
});
for (const k of ["PAGES_ORIGIN", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];
const S = path.join(root, "docker"), bin = path.join(root, "bin");
for (const d of [path.join(S, "on"), path.join(S, "made"), bin]) mkdirSync(d, { recursive: true });
writeFileSync(path.join(bin, "docker"), `#!/bin/sh
S="${S}"
last() { for a in "$@"; do :; done; echo "$a"; }
case "$1" in
  version) echo 27.0.0;;
  image) echo "sha256:0123456789abcdef0123";;
  network) echo '{"com.docker.network.bridge.enable_icc":"false"}';;
  ps) for f in "$S"/made/*; do [ -e "$f" ] || continue; n=$(basename "$f"); st=exited; [ -e "$S/on/$n" ] && st=running; printf '%s\\t%s\\n' "$n" "$st"; done;;
  volume) [ "$2" = rm ] && : > "$S/erased"; echo "$(last "$@")";;
  inspect) n=$(last "$@"); [ -e "$S/made/$n" ] || { echo "No such object" >&2; exit 1; }
      case "$*" in *Labels*) echo '{}';; *) [ -e "$S/on/$n" ] && echo true || echo false;; esac;;
  start) n=$(last "$@"); : > "$S/on/$n";;
  stop) n=$(last "$@"); rm -f "$S/on/$n";;
  rm) n=$(last "$@"); rm -f "$S/on/$n" "$S/made/$n";;
  run) n=$(echo "$*" | sed 's/.*--name \\([^ ]*\\) .*/\\1/'); : > "$S/made/$n"; : > "$S/on/$n";;
  exec) case "$*" in *screen-relay*) while [ -e "$S/on/$3" ]; do sleep 0.1; done;; esac;;
esac
exit 0
`);
chmodSync(path.join(bin, "docker"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;

const { api, site } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { config } = await import("../src/config.js");
const { users, bots, pages } = await import("../src/store.js");
const { createSession, hashPassword } = await import("../src/auth.js");
const { initComputer, saveFile, workspaceOf } = await import("../src/computer.js");
const { linuxShell, containerName } = await import("../src/linux.js");
const { jobs } = await import("../src/jobs.js");
const { submitUserMessage, isRunning } = await import("../src/agent/loop.js");
const { registerProvider } = await import("../src/llm/index.js");
const { attachLiveScreens } = await import("../src/vnc.js");
const { createShare } = await import("../src/convshare.js");
const { createBotShare } = await import("../src/botshare.js");
const { publicLinks } = await import("../src/publiclinks.js");
const hosted = await import("../src/hosted.js");
q.run("UPDATE plans SET ai_budget_eur = 2 WHERE id = 'free'");
/** A model that answers only when it is told to stop. */
let cut = 0;
registerProvider({
  id: "slow", label: "Slow", models: ["slow-1"], available: () => true,
  runTurn: (req) => new Promise((_ok, no) => req.signal?.addEventListener("abort", () => { cut++; no(new Error("aborted")); }, { once: true })),
});

const app = new Hono();
app.route("/api", api);
const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }) as unknown as import("node:http").Server;
await new Promise<void>((r) => (server.listening ? r() : server.once("listening", () => r())));
attachLiveScreens(server);
const port = (server.address() as AddressInfo).port;
after(() => { server.closeAllConnections?.(); server.close(); });

const pass = hashPassword("a-long-password");
const operator = users.create("operator@example.test", "Operator", pass, "fr");
const session = (id: string) => `sklubot_session=${createSession(id).token}`;
const call = async (cookie: string, method: string, url: string, body?: unknown) => {
  const r = await api.request(url, { method, headers: { "content-type": "application/json", "accept-language": "fr", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
};
const admin = session(operator.id);
const setStatus = (uid: string, status: string) => call(admin, "PUT", `/admin/customers/${uid}/status`, { status });
const until = async (probe: () => unknown, label: string) => { for (let i = 0; i < 200; i++) { if (await probe()) return; await new Promise((r) => setTimeout(r, 25)); } assert.fail(`timed out: ${label}`); };
const on = (id: string) => existsSync(path.join(S, "on", containerName(id)));
const screen = (botId: string, cookie: string) => new Promise<{ ws: WebSocket | null; status: number }>((ok) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/bots/${botId}/vnc?mode=control`, ["binary"], { headers: { cookie, origin: `http://127.0.0.1:${port}` } });
  ws.on("open", () => ok({ ws, status: 101 }));
  ws.on("unexpected-response", (_q, r) => { ok({ ws: null, status: r.statusCode ?? 0 }); });
  ws.on("error", () => undefined);
});

/** A customer with a bot, everything public a bot can have, and work under way on its computer. */
async function busy(email: string, status: () => void = () => undefined) {
  const user = users.create(email, "Client", pass, "fr");
  hosted.subscriptions.start(user.id, "free"); status();
  const bot = bots.create(user.id, { name: "Actif", primary: true });
  saveFile(bot.id, "pages/offre.html", "<!doctype html><p>Bonjour</p>");
  saveFile(bot.id, "photo.png", Buffer.from("89504e470d0a1a0a", "hex"));
  const page = pages.create(bot, "Offre", "pages/offre.html", config.publicUrl);
  const link = publicLinks.create(user.id, bot.id, "photo.png");
  const open = {
    page: () => site.request(`/p/${page.token}`), link: () => site.request(new URL(link.url!).pathname),
    conversation: () => api.request(`/conv-share/${createdConv}`), bot: () => api.request(`/bot-share/${createdBot}`),
  };
  const tokenOf = (o: any) => String(o.url ?? o.token).split("/").pop()!;
  const createdConv = tokenOf(createShare(bot, bot.generation, 7)), createdBot = tokenOf(createBotShare(user, bot, 7));
  await initComputer(new Map([[bot.id, user.id]]));
  await linuxShell(bot.id, user.id, workspaceOf(bot.id), "true", 10);
  q.run("INSERT INTO bot_jobs (id, bot_id, user_id, command, started_at, thread, origin, tainted) VALUES (?, ?, ?, 'work', ?, 0, '', 0)", `job-${user.id}`, bot.id, user.id, Date.now());
  submitUserMessage(bots.byId(bot.id)!, "Travaille");
  await until(() => isRunning(bot.id), "the turn starts");
  return { user, bot, cookie: session(user.id), public: async () => Object.fromEntries(await Promise.all(Object.entries(open).map(async ([k, f]) => [k, (await f()).status]))) };
}

test("the operator's suspension stops the work, the computer and the screens, and takes the pages and links down", async () => {
  const a = await busy("a@example.test");
  assert.deepEqual(await a.public(), { page: 200, link: 200, conversation: 200, bot: 200 });
  const live = await screen(a.bot.id, a.cookie);
  assert.equal(live.status, 101);
  const closed = new Promise<void>((r) => live.ws!.once("close", () => r()));
  const before = cut;
  assert.equal((await setStatus(a.user.id, "suspended")).status, 200);
  await until(() => !on(a.bot.id), "the computer goes to sleep");
  await until(() => !isRunning(a.bot.id), "the turn stops");
  await until(() => cut > before, "the model's answer is cut"); // the model's side hears of it a moment later
  assert.equal(jobs.running(a.bot.id).length, 0);
  await closed;
  assert.ok(existsSync(path.join(S, "made", containerName(a.bot.id))), "asleep, not removed");
  assert.deepEqual(await a.public(), { page: 410, link: 410, conversation: 410, bot: 410 });
  assert.equal((await screen(a.bot.id, a.cookie)).status, 403);
  await assert.rejects(linuxShell(a.bot.id, a.user.id, workspaceOf(a.bot.id), "true", 10), /suspend/i, "nothing starts it again");
  assert.equal(on(a.bot.id), false);
  // Everything is kept, and comes back with the account.
  assert.equal(existsSync(path.join(S, "erased")), false);
  assert.equal((await setStatus(a.user.id, "active")).status, 200);
  assert.deepEqual(await a.public(), { page: 200, link: 200, conversation: 200, bot: 200 });
  await linuxShell(a.bot.id, a.user.id, workspaceOf(a.bot.id), "true", 10);
  assert.ok(on(a.bot.id));
});

test("a suspension for a late payment stops the work and the computer, never the pages and links", async () => {
  const b = await busy("b@example.test");
  // As the scheduler finds it: a paid plan, its days of grace over.
  q.run("UPDATE plans SET price_eur = 10 WHERE id = (SELECT id FROM plans WHERE id != 'free' LIMIT 1)");
  const paid = q.get<{ id: string }>("SELECT id FROM plans WHERE id != 'free' LIMIT 1")!.id;
  hosted.subscriptions.update(b.user.id, { planId: paid, status: "past_due", periodEnd: Date.now() - 40 * 86_400_000, graceEndsAt: Date.now() - 1000 });
  hosted.hostedTick();
  assert.equal(hosted.suspended(b.user.id), true);
  await until(() => !on(b.bot.id), "the computer goes to sleep");
  assert.equal(jobs.running(b.bot.id).length, 0);
  assert.deepEqual(await b.public(), { page: 200, link: 200, conversation: 200, bot: 200 });
  // A computer that was starting at that moment is found by the next pass.
  writeFileSync(path.join(S, "on", containerName(b.bot.id)), "");
  await initComputer(new Map([[b.bot.id, b.user.id]]));
  hosted.hostedTick();
  await until(() => !on(b.bot.id), "the next pass turns it off");
});

test("an address the operator suspended opens no new account once its account is deleted, except on invitation", async () => {
  const c = await busy("Client.C@example.test");
  await setStatus(c.user.id, "suspended");
  await until(() => !on(c.bot.id), "the computer goes to sleep");
  const moved = await call(c.cookie, "POST", "/account/email", { email: "other@example.test", password: "a-long-password" });
  assert.equal(moved.status, 403, "its address stays the one that was suspended");
  assert.equal((await call(c.cookie, "DELETE", "/account", { password: "a-long-password" })).status, 200);
  assert.equal(users.byEmail("client.c@example.test"), null);
  const signup = (email: string, more: object = {}) => call("", "POST", "/auth/signup", { email, password: "a-long-password", acceptTerms: true, locale: "fr", ...more });
  const again = await signup("client.c+2@example.test");
  assert.equal(again.status, 403);
  assert.match(again.json.error, /adresse/);
  assert.equal((await signup("someone@example.test")).status, 200);
  assert.ok(!q.all("SELECT * FROM held_addresses").some((r) => JSON.stringify(r).includes("client")), "only a fingerprint is kept");
  const invite = await call(admin, "POST", "/admin/invites", { planId: "free", email: "client.c@example.test" });
  assert.equal(invite.status, 200, invite.text);
  const token = new URL(invite.json.invite.link).searchParams.get("plan_invite");
  assert.equal((await signup("client.c@example.test", { planInvite: token })).status, 200, "the operator can let them back in");
  // Twelve months, not more.
  const { sweepHeldAddresses, addressHeld } = await import("../src/heldaddress.js");
  assert.equal(addressHeld("client.c@example.test"), true);
  sweepHeldAddresses(Date.now() + 366 * 86_400_000);
  assert.equal(addressHeld("client.c@example.test"), false);
});
