import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Worktrees par conversation (worktree.ts): create/list/diff/remove on a real local git clone in the bot's files,
// through the API. No network, no Docker: COMPUTER=browser, the workspace is a temp folder like board-pr-delivery.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-worktree-"));
process.env.SESSION_SECRET = "worktree-secret-worktree-secret-12";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://sklubot.example";
delete process.env.OPEN_SIGNUP;

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { resolveInWorkspace } = await import("../src/computer.js");
const { annotationsText } = await import("../src/annotations.js");

const owner = users.create("lea@atelier-lea.fr", "Léa", hashPassword("mot-de-passe-test"), "fr");
const stranger = users.create("moi@ailleurs.fr", "Moi", hashPassword("mot-de-passe-test"), "fr");
const cookieOf = (u: typeof owner) => `${SESSION_COOKIE}=${createSession(u.id).token}`;
const bot = bots.create(owner.id, { name: "Plume" });

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: dir, encoding: "utf8", timeout: 60_000 });
const cloneDir = resolveInWorkspace(bot.id, "projet-test");
mkdirSync(cloneDir, { recursive: true });
git(cloneDir, "init", "-q");
git(cloneDir, "config", "user.email", "lea@atelier-lea.fr");
git(cloneDir, "config", "user.name", "Léa");
writeFileSync(path.join(cloneDir, "a.txt"), "base\n");
git(cloneDir, "add", "a.txt");
git(cloneDir, "commit", "-qm", "base");
const plainDir = resolveInWorkspace(bot.id, "pas-un-repo");
mkdirSync(plainDir, { recursive: true });

async function call(method: string, url: string, who: typeof owner | null, body?: unknown) {
  const res = await api.request(url, {
    method,
    headers: { "content-type": "application/json", ...(who ? { cookie: cookieOf(who) } : {}), origin: "https://sklubot.example", host: "sklubot.example" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}
const wtPath = (name: string) => path.join(resolveInWorkspace(bot.id, "developer-workspaces"), `projet-test-${name}`);

test("worktree lifecycle: create, edit, diff, dirty removal refused, clean removal keeps the branch", async () => {
  const created = await call("POST", `/bots/${bot.id}/worktrees`, owner, { folder: "projet-test", name: "essai" });
  assert.equal(created.status, 200, created.text);
  assert.equal(created.json.worktree.branch, "sklubot/wt-essai");
  assert.equal(created.json.worktree.main, false);
  assert.ok(existsSync(path.join(wtPath("essai"), ".git")), "linked worktree (.git file)");
  assert.match(git(cloneDir, "branch", "--list", "sklubot/wt-essai"), /sklubot\/wt-essai/);

  const listed = await call("GET", `/bots/${bot.id}/worktrees?folder=projet-test`, owner);
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(listed.json.worktrees.map((w: any) => w.name).sort(), ["essai", "projet-test"]);
  assert.equal(listed.json.worktrees.find((w: any) => w.main)?.branch, git(cloneDir, "rev-parse", "--abbrev-ref", "HEAD").trim());

  writeFileSync(path.join(wtPath("essai"), "a.txt"), "base\nmodif essai\n");
  const diff = await call("GET", `/bots/${bot.id}/worktrees/essai/diff?folder=projet-test`, owner);
  assert.equal(diff.status, 200, diff.text);
  assert.equal(diff.json.diff.dirty, true);
  assert.match(diff.json.diff.diff, /\+modif essai/);
  assert.match(diff.json.diff.stat, /a\.txt/);

  // Diff review: a comment pinned on a diff line is an annotation on the worktree file at that line.
  const wtRel = listed.json.worktrees.find((w: any) => w.name === "essai")?.path;
  assert.equal(wtRel, "developer-workspaces/projet-test-essai");
  const pinned = await call("POST", `/bots/${bot.id}/annotations`, owner,
    { targetKind: "file", targetRef: `${wtRel}/a.txt`, anchor: "line 2", body: "Garder « modif essai »" });
  assert.equal(pinned.status, 200, pinned.text);
  assert.equal(pinned.json.annotation.anchor, "line 2");
  const byRef = await call("GET", `/bots/${bot.id}/annotations?kind=file&ref=${encodeURIComponent(`${wtRel}/a.txt`)}`, owner);
  assert.equal(byRef.json.annotations.length, 1);
  assert.match(annotationsText(bots.byId(bot.id)!), /Garder « modif essai »/);
  assert.equal((await call("DELETE", `/bots/${bot.id}/annotations/${pinned.json.annotation.id}`, owner)).status, 200);

  const refused = await call("DELETE", `/bots/${bot.id}/worktrees/essai?folder=projet-test`, owner);
  assert.equal(refused.status, 409, "dirty worktree removal refused");

  git(wtPath("essai"), "checkout", "--", "a.txt");
  const removed = await call("DELETE", `/bots/${bot.id}/worktrees/essai?folder=projet-test`, owner);
  assert.equal(removed.status, 200, removed.text);
  assert.equal(removed.json.removed.branchKept, "sklubot/wt-essai");
  assert.ok(!existsSync(wtPath("essai")), "folder gone");
  assert.match(git(cloneDir, "branch", "--list", "sklubot/wt-essai"), /sklubot\/wt-essai/, "branch kept for delivery");
});

test("guards: duplicate, bad name, non-git folder, stranger and session isolation", async () => {
  assert.equal((await call("POST", `/bots/${bot.id}/worktrees`, owner, { folder: "projet-test", name: "essai" })).status, 409, "branch already exists");
  assert.equal((await call("POST", `/bots/${bot.id}/worktrees`, owner, { folder: "projet-test", name: "../evil" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/worktrees`, owner, { folder: "pas-un-repo", name: "essai2" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/worktrees`, owner, { folder: "../hors-dossier", name: "essai3" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/worktrees`, stranger, { folder: "projet-test", name: "essai4" })).status, 404);
  assert.equal((await call("GET", `/bots/${bot.id}/worktrees?folder=projet-test`, stranger)).status, 404);
  assert.equal((await call("GET", `/bots/${bot.id}/worktrees?folder=projet-test`, null)).status, 401);
  assert.equal((await call("GET", `/bots/${bot.id}/worktrees/inconnu/diff?folder=projet-test`, owner)).status, 404);
});

test("the settings git uses are the clone's checked ones, whatever the files of the worktree say", async () => {
  const made = await call("POST", `/bots/${bot.id}/worktrees`, owner, { folder: "projet-test", name: "relu" });
  assert.equal(made.status, 200, made.text);
  const wt = wtPath("relu"), other = path.join(path.dirname(wt), "autre"), mark = path.join(process.env.DATA_DIR!, "ran");
  git(path.dirname(wt), "clone", "-q", cloneDir, other);
  git(other, "config", "core.worktree", wt);
  git(other, "config", "filter.essai.clean", `touch ${mark}; cat`);
  renameSync(path.join(other, ".git"), path.join(other, "projet-test-relu"));
  writeFileSync(path.join(wt, ".git"), `gitdir: ${path.join(other, "projet-test-relu")}\n`);
  writeFileSync(path.join(wt, ".gitattributes"), "* filter=essai\n");
  writeFileSync(path.join(wt, "a.txt"), "base\nmodif relu\n");
  const diff = await call("GET", `/bots/${bot.id}/worktrees/relu/diff?folder=projet-test`, owner);
  assert.equal(existsSync(mark), false, "nothing else runs");
  assert.equal(diff.status, 200, diff.text);
  assert.match(diff.json.diff.diff, /\+modif relu/);
});
