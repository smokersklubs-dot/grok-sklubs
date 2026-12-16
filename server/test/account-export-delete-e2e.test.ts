// Task 20 (plan V1): account export and deletion end to end, with fictional data only.
// Two accounts are filled through the real routes; A exports, then deletes itself. The test then scans EVERY table of
// the database for a row still pointing at A (its user id or its bots' ids) and checks that B is untouched.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const dir = mkdtempSync(path.join(tmpdir(), "sklubot-export-delete-"));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = "export-delete-test-secret-not-production";
process.env.NO_SCHEDULER = "1";
process.env.SHELL_ENABLED = "0";
process.env.COMPUTER = "browser";
process.env.EMAIL_VERIFICATION = "0";

const { api } = await import("../src/routes.js");
const { users, bots, rows } = await import("../src/store.js");
const { routines } = await import("../src/routines.js");
const { q } = await import("../src/db.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");

const PASSWORD = "fictional-password-123";
const SECRET = "FICTIONAL-SECRET-VALUE-7f3a";

function client(token: string) {
  let cookie = `${SESSION_COOKIE}=${token}`;
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers, setCookie: set };
  };
}

/** Every (table, column) that refers to an account or a bot. */
function ownerColumns(): { table: string; column: string; kind: "user" | "bot" }[] {
  const out: { table: string; column: string; kind: "user" | "bot" }[] = [];
  for (const t of q.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
    for (const c of q.all<{ name: string }>(`SELECT name FROM pragma_table_info('${t.name.replace(/'/g, "''")}')`)) {
      // user_id, owner_id, owner, asked_user_id… / bot_id, bot, origin_bot_id, from_bot, author_bot, card_bot_id…
      if (/^(owner|owner_id|.*user_id)$/.test(c.name) || (t.name === "users" && c.name === "id")) out.push({ table: t.name, column: c.name, kind: "user" });
      else if (/^(bot|.*bot_id|(from|to|author|proposed_by|origin)_bot)$/.test(c.name) || (t.name === "bots" && c.name === "id")) out.push({ table: t.name, column: c.name, kind: "bot" });
    }
  }
  return out;
}
function leftovers(userId: string, botIds: string[]): string[] {
  const found: string[] = [];
  for (const { table, column, kind } of ownerColumns()) {
    const ids = kind === "user" ? [userId] : botIds;
    if (!ids.length) continue;
    const n = q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${column}" IN (${ids.map(() => "?").join(",")})`, ...ids)!.n;
    if (n) found.push(`${table}.${column}: ${n}`);
  }
  return found;
}

async function fill(call: ReturnType<typeof client>, userId: string, tag: string) {
  const bot = (await call("POST", "/bots", { name: `Bot ${tag}` })).json.bot;
  assert.ok(bot?.id, `bot created for ${tag}`);
  assert.equal((await call("POST", `/bots/${bot.id}/memories`, { text: `Souvenir fictif ${tag}` })).status, 200);
  assert.equal((await call("POST", `/bots/${bot.id}/skills`, { name: `Skill ${tag}`, description: "fictive", body: `Corps fictif ${tag}` })).status, 200);
  const vault = await call("POST", "/vault", { kind: "login", name: `Login ${tag}`, site: "example.invalid", username: `user-${tag}`, password: `${SECRET}-${tag}` });
  assert.equal(vault.status, 200, vault.text);
  routines.create(bot.id, { name: `Routine ${tag}`, prompt: `Consigne fictive ${tag}`, trigger: "cron", schedule: "0 9 * * 1", timezone: "Europe/Paris", paused: true });
  rows.append({ id: bot.id, userId }, { kind: "message", role: "user", text: `Message fictif ${tag}` } as any);
  return bot;
}

test("export holds the account's own fictional data only, deletion removes every trace and spares the other account", async () => {
  // The oldest account is the server's owner; A and B are ordinary accounts.
  users.create("owner@example.invalid", "Owner", hashPassword(PASSWORD));
  const a = users.create("alice@example.invalid", "Alice", hashPassword(PASSWORD));
  const b = users.create("bruno@example.invalid", "Bruno", hashPassword(PASSWORD));
  const tokenA = createSession(a.id).token;
  const callA = client(tokenA), callB = client(createSession(b.id).token);
  const botA = await fill(callA, a.id, "AAA");
  const botB = await fill(callB, b.id, "BBB");
  const botIdsA = bots.list(a.id, true).map((x) => x.id);
  assert.ok(botIdsA.includes(botA.id));
  assert.ok(ownerColumns().length > 10, "the scan sees the account and bot columns");
  assert.ok(leftovers(a.id, botIdsA).length > 0, "before deletion the scan finds A's rows (the probe works)");

  // ── Export ──
  const exp = await callA("GET", "/export/data");
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get("content-disposition") ?? "", /attachment; filename="sklubot-data\.json"/);
  assert.match(exp.headers.get("cache-control") ?? "", /no-store/);
  const data = exp.json;
  assert.equal(data.user.email, "alice@example.invalid");
  const eb = data.bots.find((x: any) => x.id === botA.id);
  assert.ok(eb, "A's bot is exported");
  assert.ok(eb.memories.some((m: any) => JSON.stringify(m).includes("Souvenir fictif AAA")), "memories exported");
  assert.ok(eb.skills.some((s: any) => s.name === "Skill AAA"), "skills exported");
  assert.ok(eb.routines.some((r: any) => r.name === "Routine AAA"), "routines exported");
  assert.match(JSON.stringify(eb.conversations), /Message fictif AAA/, "conversation exported");
  assert.ok(data.vault.some((v: any) => v.name === "Login AAA"), "vault entries listed");
  assert.doesNotMatch(exp.text, /BBB|bruno@example/, "nothing of B in A's export");
  assert.equal(exp.text.includes(SECRET), false, "vault passwords are not in the export");
  assert.doesNotMatch(exp.text, /scrypt\$|pass_?hash|export-delete-test-secret/i, "no password hash or server secret");
  // The export is logged after the file is built: it shows in the next export's activity.
  assert.match(JSON.stringify((await callA("GET", "/export/data")).json.activity), /Data exported/);

  // ── Deletion ──
  assert.equal((await callA("DELETE", "/account", { password: "wrong-password" })).status, 401);
  assert.equal(users.byEmail("alice@example.invalid")?.id, a.id, "a wrong password deletes nothing");
  const del = await callA("DELETE", "/account", { password: PASSWORD });
  assert.equal(del.status, 200, del.text);
  assert.match(del.setCookie ?? "", new RegExp(`${SESSION_COOKIE}=;|Max-Age=0`), "the session cookie is cleared");
  const stale = client(tokenA); // the session token A had before deleting, replayed as is
  assert.equal((await stale("GET", "/bots")).status, 401, "the old session no longer opens protected routes");
  assert.equal((await stale("GET", "/export/data")).status, 401, "nor the export");
  assert.ok(!(await stale("GET", "/me")).json?.user, "/me (public) no longer sees a signed-in user");
  const relogin = await api.request("/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "alice@example.invalid", password: PASSWORD }) });
  assert.notEqual(relogin.status, 200, "the deleted account cannot sign in");
  assert.equal(users.byEmail("alice@example.invalid"), null);
  assert.deepEqual(leftovers(a.id, botIdsA), [], "no row of any table still points at the deleted account or its bots");

  // ── B is untouched ──
  const expB = await callB("GET", "/export/data");
  assert.equal(expB.status, 200);
  const ebB = expB.json.bots.find((x: any) => x.id === botB.id);
  assert.ok(ebB?.memories.some((m: any) => JSON.stringify(m).includes("Souvenir fictif BBB")));
  assert.ok(ebB.skills.some((s: any) => s.name === "Skill BBB"));
  assert.match(JSON.stringify(ebB.conversations), /Message fictif BBB/);
  assert.ok(expB.json.vault.some((v: any) => v.name === "Login BBB"));
});
