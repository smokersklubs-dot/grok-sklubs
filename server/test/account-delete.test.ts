import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

/**
 * CPT-10 « Exporter mes données / Supprimer mon compte ». Two fictional accounts, Alice and Bruno, each with a bot and rows
 * in every table the cascades do not reach. The export shows only the caller's data and no secret; the deletion needs the
 * password, then removes everything of Alice (rows, append-only trails, files) and leaves Bruno's rows untouched.
 */
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-cpt10-"));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = "cpt10-test-secret-cpt10-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.EMAIL_VERIFICATION = "0";

const { api } = await import("../src/routes.js");
const { users, bots } = await import("../src/store.js");
const { createSession, SESSION_COOKIE, hashPasswordAsync } = await import("../src/auth.js");
const { q, db } = await import("../src/db.js");
const { ACCOUNT_KEYED, BOT_KEYED } = await import("../src/accountpurge.js");

const call = async (token: string | null, method: string, route: string, payload?: unknown) => {
  const headers: Record<string, string> = {};
  if (token) headers.cookie = `${SESSION_COOKIE}=${token}`;
  if (payload !== undefined) headers["content-type"] = "application/json";
  const res = await api.request(route, { method, headers, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
};

const hash = await hashPasswordAsync("alice-password-1");
const alice = users.create("alice.cpt10@example.invalid", "Alice Fictive", hash);
const bruno = users.create("bruno.cpt10@example.invalid", "Bruno Fictif", await hashPasswordAsync("bruno-password-1"));
const aBot = bots.create(alice.id, { name: "Aide Alice" });
const bBot = bots.create(bruno.id, { name: "Aide Bruno" });
const aToken = createSession(alice.id).token;
const bToken = createSession(bruno.id).token;

/** One row in a table, every required column filled; the key and owner columns point at the given account. */
let n = 0;
function seed(table: string, key: string, value: string, owner: { user: string; bot: string }): void {
  const cols = q.all<{ name: string; type: string; notnull: number; dflt_value: unknown; pk: number }>(`PRAGMA table_info("${table}")`);
  const names: string[] = []; const values: (string | number)[] = [];
  for (const c of cols) {
    let v: string | number | undefined;
    if (c.name === key) v = value;
    else if (["user_id", "owner_id", "owner"].includes(c.name)) v = owner.user;
    else if (["bot_id", "bot", "source_bot_id", "parent_id", "helper_id", "target_bot_id"].includes(c.name)) v = owner.bot;
    else if ((c.notnull && c.dflt_value === null) || c.pk) v = /INT|REAL/i.test(c.type) ? ++n : `cpt10-${++n}`;
    if (v === undefined) continue;
    names.push(`"${c.name}"`); values.push(v);
  }
  try { q.run(`INSERT OR IGNORE INTO "${table}" (${names.join(",")}) VALUES (${names.map(() => "?").join(",")})`, ...values); } catch (err) { throw new Error(`seed ${table}: ${(err as Error).message}`); }
}
const count = (table: string, col: string, v: string) => q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${col}" = ?`, v)!.n;
const lists = [...ACCOUNT_KEYED.map(([t, c]) => [t, c, "user"] as const), ...BOT_KEYED.map(([t, c]) => [t, c, "bot"] as const)];

test("every table of the schema is reached by the deletion, or knowingly kept", () => {
  const tables = q.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((r) => r.name);
  const fks = new Map(tables.map((t) => [t, q.all<{ table: string; on_delete: string }>(`PRAGMA foreign_key_list("${t}")`)]));
  const reach = new Set(["users"]);
  for (let grew = true; grew;) { grew = false; for (const t of tables) if (!reach.has(t) && fks.get(t)!.some((f) => reach.has(f.table) && f.on_delete === "CASCADE")) { reach.add(t); grew = true; } }
  const purged = new Set(lists.map(([t]) => t));
  // Instance-wide tables (operator settings, logs of operators), rows removed by a trigger, or children of purged rows.
  // plan_invites and admin_audit stay without the person's address: account-delete-admin-log.test.ts.
  const kept = new Set(["instance_smtp", "plans", "plan_invites", "admin_audit", "announcements", "announcement_log", "work_events", "rows_fts_map",
    "team_notes", "team_guests", "live_doc_ops", "workflow_draft_revisions"]);
  const missing = tables.filter((t) => !reach.has(t) && !purged.has(t) && !kept.has(t)
    && q.all<{ name: string }>(`PRAGMA table_info("${t}")`).some((c) => /(^|_)(user|owner|bot)(_id)?$|^bot$|^owner$/.test(c.name)));
  assert.deepEqual(missing, [], "a table keyed by account or bot is neither cascaded nor purged (add it to accountpurge.ts)");
});

test("export: the caller's own data only, no secret; deletion: password required, Alice's data gone, Bruno's intact", async () => {
  // Rows in every table the cascades do not reach, for both accounts.
  for (const [t, c, kind] of lists) {
    seed(t, c, kind === "user" ? alice.id : aBot.id, { user: alice.id, bot: aBot.id });
    seed(t, c, kind === "user" ? bruno.id : bBot.id, { user: bruno.id, bot: bBot.id });
  }
  // Work the export used to leave out, and the append-only trails that used to abort the deletion.
  const t0 = Date.now();
  for (const [u, b, tag] of [[alice.id, aBot.id, "alice"], [bruno.id, bBot.id, "bruno"]] as const) {
    q.run("INSERT INTO missions (id, user_id, created_by, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", `mis_${tag}`, u, u, `Mission de ${tag}`, t0, t0);
    q.run("INSERT INTO work_events (object_kind, object_id, rev, actor_kind, actor_id, kind, text, at) VALUES ('mission', ?, 1, 'user', ?, 'created', ?, ?)", `mis_${tag}`, u, `événement ${tag}`, t0);
    q.run("INSERT INTO creations (id, bot_id, slug, title, stage, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?)", `cr_${tag}`, b, `s-${tag}`, `Création de ${tag}`, t0, t0);
    q.run("INSERT INTO creation_versions (id, creation_id, n, author_kind, author_id, summary, created_at) VALUES (?, ?, 1, 'user', ?, ?, ?)", `crv_${tag}`, `cr_${tag}`, u, `version ${tag}`, t0);
    q.run("UPDATE live_docs SET title = ?, text = ? WHERE user_id = ?", `Doc de ${tag}`, `texte ${tag}`, u);
    q.run("UPDATE remote_agents SET token_enc = ? WHERE user_id = ?", `SEALED-TOKEN-${tag}`, u);
    q.run("UPDATE vault_contacts SET data_enc = ? WHERE user_id = ?", `SEALED-CONTACT-${tag}`, u);
    for (const p of [path.join(dir, "creations", b), path.join(dir, "file-versions", b), path.join(dir, "board", u), path.join(dir, "vault-cli", "1password", u)]) {
      mkdirSync(p, { recursive: true }); writeFileSync(path.join(p, "f.txt"), tag);
    }
  }

  // Export: Alice's work is there, Bruno's is not, and neither sealed values nor tokens.
  assert.equal((await call(null, "GET", "/export/data")).status, 401);
  const exp = await call(aToken, "GET", "/export/data");
  assert.equal(exp.status, 200);
  assert.match(exp.text, /Mission de alice/); assert.match(exp.text, /Création de alice/); assert.match(exp.text, /version alice/);
  assert.match(exp.text, /Doc de alice/); assert.match(exp.text, /événement alice/);
  assert.equal(exp.json.user.email, "alice.cpt10@example.invalid");
  assert.doesNotMatch(exp.text, /bruno/i, "nothing of another account");
  assert.doesNotMatch(exp.text, /SEALED-|scrypt\$|cpt10-test-secret/, "no sealed value, password hash or server secret");

  // The deletion asks for the password; a wrong or missing one changes nothing.
  assert.equal((await call(aToken, "DELETE", "/account", {})).status, 401);
  assert.equal((await call(aToken, "DELETE", "/account", { password: "wrong-password" })).status, 401);
  assert.equal((await call(bToken, "DELETE", "/account", { password: "alice-password-1" })).status, 401, "Alice's password does not delete Bruno");
  assert.ok(users.byId(alice.id)); assert.ok(bots.byId(aBot.id));
  const brunoBefore = lists.map(([t, c, kind]) => count(t, c, kind === "user" ? bruno.id : bBot.id));

  const del = await call(aToken, "DELETE", "/account", { password: "alice-password-1" });
  assert.equal(del.status, 200, del.text);
  assert.equal((await call(aToken, "GET", "/bots")).status, 401, "the session went with the account");
  assert.equal(users.byId(alice.id), null); assert.equal(bots.byId(aBot.id), null);
  for (const [t, c, kind] of lists) assert.equal(count(t, c, kind === "user" ? alice.id : aBot.id), 0, `${t}.${c} still holds Alice's rows`);
  for (const [t, c, v] of [["missions", "id", "mis_alice"], ["creations", "id", "cr_alice"], ["creation_versions", "id", "crv_alice"], ["work_events", "object_id", "mis_alice"], ["sessions", "user_id", alice.id]])
    assert.equal(count(t, c, v), 0, `${t} still holds Alice's rows`);
  for (const p of [path.join(dir, "creations", aBot.id), path.join(dir, "file-versions", aBot.id), path.join(dir, "board", alice.id), path.join(dir, "vault-cli", "1password", alice.id)])
    assert.equal(existsSync(p), false, `${p} still exists`);

  // Bruno: every row, trail and file as before, and his session still works.
  assert.deepEqual(lists.map(([t, c, kind]) => count(t, c, kind === "user" ? bruno.id : bBot.id)), brunoBefore);
  for (const [t, c, v] of [["missions", "id", "mis_bruno"], ["creations", "id", "cr_bruno"], ["creation_versions", "id", "crv_bruno"], ["work_events", "object_id", "mis_bruno"]])
    assert.equal(count(t, c, v), 1, `${t}: Bruno's row was touched`);
  for (const p of [path.join(dir, "creations", bBot.id), path.join(dir, "board", bruno.id), path.join(dir, "vault-cli", "1password", bruno.id)]) assert.equal(existsSync(p), true);
  assert.equal((await call(bToken, "GET", "/bots")).status, 200);
  // The append-only guards are back: a version or an event still cannot be erased by hand.
  assert.throws(() => q.run("DELETE FROM creation_versions WHERE id = 'crv_bruno'"), /immutable/);
  assert.throws(() => q.run("DELETE FROM work_events WHERE object_id = 'mis_bruno'"), /immutable/);
  assert.ok(db);
});

test("deleting one bot that has a creation version no longer fails", async () => {
  const other = bots.create(bruno.id, { name: "Second Bruno" });
  const t0 = Date.now();
  q.run("INSERT INTO creations (id, bot_id, slug, title, stage, created_at, updated_at) VALUES ('cr_b2', ?, 's2', 'C2', 'draft', ?, ?)", other.id, t0, t0);
  q.run("INSERT INTO creation_versions (id, creation_id, n, author_kind, author_id, created_at) VALUES ('crv_b2', 'cr_b2', 1, 'user', ?, ?)", bruno.id, t0);
  const r = await call(bToken, "DELETE", `/bots/${other.id}`);
  assert.equal(r.status, 200, r.text);
  assert.equal(bots.byId(other.id), null);
  assert.equal(count("creation_versions", "id", "crv_b2"), 0);
  assert.equal(count("creation_versions", "id", "crv_bruno"), 1, "the other bot's versions stay");
});
