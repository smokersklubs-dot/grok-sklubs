// Task 20 (plan V1): account export and deletion end to end, with fictional data only.
// Two accounts are filled (bots, memories, skills, vault through the routes; a routine and a message through the store);
// A exports, then deletes itself. Then every column of every table is searched for any of A's ids (account, bots,
// routines, skills, memories, vault items) or its e-mail address, exact or inside a text (JSON); B's rows are counted
// before and after. Not seeded here: connectors, team folder, voice clones, design docs, workspaces.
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

const tables = () => q.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((t) => t.name);
const columns = (table: string) => q.all<{ name: string }>(`SELECT name FROM pragma_table_info('${table.replace(/'/g, "''")}')`).map((c) => c.name);
/** Every id that belongs to an account: itself, its bots, and their routines, skills, memories; its vault items. */
function idsOf(userId: string): string[] {
  const botIds = q.all<{ id: string }>("SELECT id FROM bots WHERE user_id = ?", userId).map((r) => r.id);
  const childIds = (table: string) => botIds.flatMap((b) => q.all<{ id: string }>(`SELECT id FROM ${table} WHERE bot_id = ?`, b).map((r) => String(r.id)));
  return [userId, ...botIds, ...childIds("routines"), ...childIds("skills"), ...childIds("memories"), ...q.all<{ id: string }>("SELECT id FROM vault WHERE user_id = ?", userId).map((r) => String(r.id))];
}
/** Rows of any table holding one of the needles in any column, exactly or inside a longer text. */
function leftovers(needles: string[]): string[] {
  const found: string[] = [];
  for (const t of tables()) for (const c of columns(t)) {
    const where = needles.map(() => `(CAST("${c}" AS TEXT) = ? OR instr(CAST("${c}" AS TEXT), ?) > 0)`).join(" OR ");
    const n = q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${t}" WHERE ${where}`, ...needles.flatMap((x) => [x, x]))!.n;
    if (n) found.push(`${t}.${c}: ${n}`);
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
  // Long, unique values only (UUIDs, the address), so a match is never a coincidence.
  const needlesA = [...idsOf(a.id), "alice@example.invalid"].filter((x) => x.length >= 12);
  const needlesB = [...idsOf(b.id), "bruno@example.invalid"].filter((x) => x.length >= 12);
  assert.ok(needlesA.length >= 6, `A's ids collected: ${needlesA.length}`);
  assert.ok(bots.list(a.id, true).some((x) => x.id === botA.id));
  assert.ok(leftovers(needlesA).length >= 6, "before deletion the search finds A's rows (the probe works)");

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

  const before = leftovers(needlesB);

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
  assert.equal(relogin.status, 401, "the deleted account cannot sign in");
  assert.equal(users.byEmail("alice@example.invalid"), null);
  assert.deepEqual(leftovers(needlesA), [], "no column of any table still holds an id or the address of the deleted account");

  // ── B is untouched ──
  const afterB = leftovers(needlesB).filter((x) => !/^(sessions|audit)\./.test(x)); // B's own use since adds log lines
  assert.deepEqual(afterB, before.filter((x) => !/^(sessions|audit)\./.test(x)), "the same rows of B exist before and after");
  const expB = await callB("GET", "/export/data");
  assert.equal(expB.status, 200);
  const ebB = expB.json.bots.find((x: any) => x.id === botB.id);
  assert.ok(ebB?.memories.some((m: any) => JSON.stringify(m).includes("Souvenir fictif BBB")));
  assert.ok(ebB.skills.some((s: any) => s.name === "Skill BBB"));
  assert.match(JSON.stringify(ebB.conversations), /Message fictif BBB/);
  assert.ok(expB.json.vault.some((v: any) => v.name === "Login BBB"));
});
