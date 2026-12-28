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

test("review diff includes already committed changes and current edits; untracked paths only, scoped to owner and anchored to merge-base", async () => {
  const baseSha = git(cloneDir, "rev-parse", "HEAD").trim();
  const created = await call("POST", `/bots/${bot.id}/worktrees`, owner, { folder: "projet-test", name: "review" });
  assert.equal(created.status, 200, created.text);
  const wt = wtPath("review");
  writeFileSync(path.join(wt, "a.txt"), "first committed\n");
  git(wt, "add", "a.txt"); git(wt, "commit", "-qm", "first");
  writeFileSync(path.join(wt, "b.txt"), "second committed\n");
  git(wt, "add", "b.txt"); git(wt, "commit", "-qm", "second");
  const headSha = git(wt, "rev-parse", "HEAD").trim();
  writeFileSync(path.join(wt, "b.txt"), "second committed\ncurrent edit\n");
  writeFileSync(path.join(wt, "untracked.txt"), "untracked contents must never be shown\n");
  git(wt, "rm", "a.txt");
  // Advance original clone independently, without changing the worker's comparison base.
  writeFileSync(path.join(cloneDir, "main-only.txt"), "not part of worker\n");
  git(cloneDir, "add", "main-only.txt"); git(cloneDir, "commit", "-qm", "original advance");
  const targetSha = git(cloneDir, "rev-parse", "HEAD").trim();
  const url = `/bots/${bot.id}/worktrees/review/diff?folder=projet-test`;
  const result = await call("GET", url, owner);
  assert.equal(result.status, 200, result.text);
  const d = result.json.diff;
  assert.equal(d.dirty, true);
  assert.match(d.diff, /\+current edit/); // original compatibility: HEAD versus working copy
  assert.doesNotMatch(d.diff, /\+second committed/);
  assert.equal(d.review.baseSha, baseSha);
  assert.equal(d.review.headSha, headSha);
  assert.equal(d.review.targetSha, targetSha);
  assert.equal(d.review.diff, git(wt, "diff", "--no-ext-diff", "--no-textconv", baseSha, "--"));
  assert.match(d.review.diff, /\+second committed/);
  assert.match(d.review.diff, /\-base/);
  assert.match(d.review.diff, /\+current edit/);
  assert.doesNotMatch(d.review.diff, /main-only|untracked contents/);
  assert.deepEqual(d.review.untracked, ["untracked.txt"]);
  assert.equal(d.review.untrackedTruncated, false);
  assert.equal((await call("GET", url, stranger)).status, 404);
  assert.equal((await call("GET", url, null)).status, 401);
  assert.equal(git(wt, "rev-parse", "HEAD").trim(), headSha, "read-only review");
});

test("review remains bounded and does not read ignored or untracked file contents", async () => {
  const created = await call("POST", `/bots/${bot.id}/worktrees`, owner, { folder: "projet-test", name: "review-limits" });
  assert.equal(created.status, 200, created.text);
  const wt = wtPath("review-limits");
  writeFileSync(path.join(wt, ".gitignore"), ".env\n");
  writeFileSync(path.join(wt, ".env"), "not return secret fixture\n");
  for (let i = 0; i < 205; i++) writeFileSync(path.join(wt, `untracked-${i.toString().padStart(3,"0")}.txt`), "untracked content sentinel\n");
  writeFileSync(path.join(wt, "a.txt"), "row\n".repeat(60_000));
  const r = await call("GET", `/bots/${bot.id}/worktrees/review-limits/diff?folder=projet-test`, owner);
  assert.equal(r.status, 200, r.text.slice(0,200));
  assert.equal(r.json.diff.review.truncated, true);
  assert.equal(r.json.diff.review.diff.length, 192 * 1024);
  assert.equal(r.json.diff.review.untrackedTruncated, true);
  assert.equal(r.json.diff.review.untracked.length, 200);
  assert.ok(!r.json.diff.review.untracked.includes(".env"));
  assert.doesNotMatch(r.text, /untracked content sentinel|not return secret fixture/);
});
