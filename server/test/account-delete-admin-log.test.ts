import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

/**
 * Hosted mode: the administration log is append-only and outlives a customer's account. It names a customer by the
 * account's id; the screen finds the address while the account exists. When the account is deleted, its address leaves
 * the lines written before and the invitations — the lines themselves stay (dates, plans, payment numbers).
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-delete-log-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.EMAIL_VERIFICATION = "0";
process.env.HOSTED_MODE = "1";
process.env.OPEN_SIGNUP = "1";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { DELETION_TEXT } = await import("../src/accountdeletion-text.js");

function client() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: "https://bots.example.test", host: "bots.example.test", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text };
  };
}
const EMAIL = "carla.fictive@example.invalid", OTHER = "bruno.fictif@example.invalid", LOOKALIKE = "x-carla.fictive@example.invalid";
/** Every table and column that holds this text, whatever its case. */
const holding = (text: string) => q.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").flatMap(({ name }) =>
  q.all<{ name: string }>(`PRAGMA table_info("${name}")`).flatMap((c) => {
    try { return q.all<{ v: unknown }>(`SELECT "${c.name}" AS v FROM "${name}" WHERE instr(lower(CAST("${c.name}" AS TEXT)), ?) > 0`, text).map((r) => `${name}.${c.name}: ${String(r.v)}`); }
    catch { return []; }
  })).filter((line) => !line.toLowerCase().includes(`x-${text}`));

const owner = client(), carla = client(), bruno = client();
const inviteOf = async (email: string) => new URL((await owner("POST", "/admin/invites", { planId: "included", email })).json.invite.link).searchParams.get("plan_invite")!;

test("a deleted customer's address is nowhere in the database; the log keeps its lines and stays closed to edits", async () => {
  assert.equal((await owner("POST", "/auth/signup", { email: "owner@example.invalid", password: "mot-de-passe-test" })).status, 200);
  const planInvite = await inviteOf("Carla.Fictive@Example.invalid");
  await inviteOf(EMAIL); // a second one, never used
  await inviteOf(LOOKALIKE);
  const signedUp = await carla("POST", "/auth/signup", { email: EMAIL, password: "mot-de-passe-test", acceptTerms: true, planInvite });
  assert.equal(signedUp.status, 200, signedUp.text);
  const id = signedUp.json.user.id as string;
  assert.equal((await bruno("POST", "/auth/signup", { email: OTHER, password: "mot-de-passe-test", acceptTerms: true })).status, 200);
  const brunoId = q.get<{ id: string }>("SELECT id FROM users WHERE email = ?", OTHER)!.id;

  // Written with the id, shown with the address.
  assert.equal(q.get<{ l: string }>("SELECT actor_label AS l FROM admin_audit WHERE action = 'signup' AND target_id = ?", id)!.l, id);
  const line = (await owner("GET", "/admin/audit")).json.audit.find((e: any) => e.action === "signup" && e.targetId === id);
  assert.deepEqual([line.actorLabel, line.targetEmail], [EMAIL, EMAIL]);
  // Lines of the versions before, with the address in them.
  for (const [who, mail] of [[id, EMAIL], [brunoId, OTHER]])
    q.run("INSERT INTO admin_audit (at, actor_id, actor_label, target_id, action, detail) VALUES (1, ?, ?, ?, 'checkout', 'credit pack 10 € — txn_fictive')", who, mail, who);
  const lines = q.get<{ n: number }>("SELECT count(*) AS n FROM admin_audit")!.n;
  assert.ok(holding(EMAIL).length > 0);

  assert.equal((await carla("DELETE", "/account", { password: "mot-de-passe-test" })).status, 200);
  assert.deepEqual(holding(EMAIL), []);

  assert.equal(q.get<{ n: number }>("SELECT count(*) AS n FROM admin_audit")!.n, lines, "no line is removed");
  assert.deepEqual({ ...q.get("SELECT actor_label, detail FROM admin_audit WHERE action = 'checkout' AND actor_id = ?", id) }, { actor_label: id, detail: "credit pack 10 € — txn_fictive" });
  assert.equal(q.get<{ l: string }>("SELECT actor_label AS l FROM admin_audit WHERE action = 'checkout' AND actor_id = ?", brunoId)!.l, OTHER, "another account's line is untouched");
  assert.ok(q.all<{ detail: string }>("SELECT detail FROM admin_audit WHERE action = 'invite'").some((r) => r.detail.includes(LOOKALIKE)), "a longer address is another address");
  const invites = (await owner("GET", "/admin/invites")).json.invites;
  assert.equal(invites.filter((i: any) => i.email === "" && i.usedAt).length, 1, "the used invitation stays, without the address");
  assert.ok(invites.every((i: any) => i.usedAt || i.email), "an unused invitation never opens to everyone");
  assert.throws(() => q.run("UPDATE admin_audit SET detail = 'x'"), /cannot be edited/);
});

test("an address the account had before leaves too, unless another account has taken it since", async () => {
  const FORMER = "dora.avant@example.invalid", REUSED = "elie.avant@example.invalid";
  const joined = async (email: string) => {
    const who = client();
    const r = await who("POST", "/auth/signup", { email, password: "mot-de-passe-test", acceptTerms: true, planInvite: await inviteOf(email) });
    assert.equal(r.status, 200, r.text);
    return { who, id: r.json.user.id as string };
  };
  const dora = await joined(FORMER), elie = await joined(REUSED);
  for (const [a, now] of [[dora, "dora.apres@example.invalid"], [elie, "elie.apres@example.invalid"]] as const) {
    assert.equal((await a.who("POST", "/account/email", { email: now, password: "mot-de-passe-test" })).json.applied, true);
  }
  await joined(REUSED); // someone else's now
  const others = holding(REUSED).filter((l) => !l.startsWith("audit."));
  for (const a of [dora, elie]) assert.equal((await a.who("DELETE", "/account", { password: "mot-de-passe-test" })).status, 200);
  assert.deepEqual(holding(FORMER), []);
  assert.equal(q.get<{ e: string }>("SELECT email AS e FROM plan_invites WHERE used_by = ?", elie.id)!.e, "", "the deleted account's own invitation loses it");
  assert.equal(holding(REUSED).filter((l) => l.startsWith("admin_audit.")).length, others.filter((l) => l.startsWith("admin_audit.")).length, "the lines about the other account stay readable");
  assert.ok(q.get("SELECT 1 AS x FROM users WHERE email = ?", REUSED));
});

test("the deletion page names the trace the hosted service keeps, in every language, instead of « nothing »", async () => {
  const { site } = await import("../src/routes.js");
  for (const [lang, t] of Object.entries(DELETION_TEXT)) {
    const page = await (await site.request(`/account-deletion?l=${lang}`)).text();
    const shown = (text: string) => page.includes(text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"));
    assert.ok(shown(t.keptHosted) && !shown(t.kept), lang);
  }
  assert.match(DELETION_TEXT.fr.keptHosted, /numéros de paiement\), sans ton nom ni ton adresse/);
});
