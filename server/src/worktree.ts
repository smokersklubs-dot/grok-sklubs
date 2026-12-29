import { execFile } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { computerKind, resolveInWorkspace, workspaceOf } from "./computer.js";
import { config } from "./config.js";
import { programAvailable } from "./programs.js";
import { DeliveryError, gitEnv, localConfig, projectDir, validBranch } from "./workboardpr.js";
import { audit, clip, type BotRecord } from "./store.js";

/**
 * Worktrees par conversation (« t3code » : chaque fil travaille dans son propre worktree — idée seulement, notre
 * code) : un bot qui code dans un clone de ses fichiers peut ouvrir un worktree lié dédié, y travailler sans
 * toucher le clone d'origine, voir son diff, puis le retirer (la branche est conservée pour la livraison).
 *
 * Même posture que la livraison PR (workboardpr.ts, dont les garde-fous sont réutilisés tels quels) : dossier
 * clone réel validé, réglages git en liste blanche relus avant tout lancement, git exécuté en argv fermés avec
 * hooks désactivés et aucun programme du clone autorisé à tourner. Les opérations sont bornées (sorties
 * tronquées) et confinées au dossier du bot (resolveInWorkspace). La livraison depuis un worktree rejoue le
 * chemin existant (le clone de livraison reste préparé par workboardpr) : ici on crée, on montre, on retire.
 *
 * Un worktree lié garde des chemins absolus du serveur : sur l'ordinateur Linux du bot, qui voit ses fichiers à un
 * autre endroit, git ne peut pas s'en servir, et le serveur ne lance pas git dans des dossiers que cet ordinateur
 * modifie. Rien n'est donc proposé ni exécuté que hors de ce mode, et si git est installé.
 */
export const worktreesOffered = () => config.computer !== "linux" && computerKind() !== "linux" && programAvailable("git");
/** The project's clone, for every operation of this file: refused as a whole where worktrees are not offered. */
function offeredClone(bot: BotRecord, folder: unknown): string {
  if (!worktreesOffered()) throw new DeliveryError(409, "Worktrees are not available on this server.");
  return projectDir(bot.id, typeof folder === "string" ? folder : "");
}
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,49}$/;
const MAX_DIFF_CHARS = 192 * 1024;

/**
 * `at`: the clone itself, or one of its worktrees. Git is told where its folder is, so that it takes its settings from
 * the clone's own file (the one localConfig has just read) and never follows a pointer written in the files.
 */
async function wtGit(dir: string, args: string[], at = dir): Promise<string> {
  const common = path.join(dir, ".git");
  const own = at === dir ? { GIT_DIR: common } : { GIT_DIR: path.join(common, "worktrees", path.basename(readFileSync(path.join(at, ".git"), "utf8").trim())), GIT_WORK_TREE: at };
  const hard = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "credential.helper=", "-c", "http.followRedirects=false", "-c", "protocol.ext.allow=never", "-c", "core.askPass=/bin/false", "-c", "diff.ignoreSubmodules=all", "-c", "core.pager=cat"];
  return new Promise((resolve, reject) => {
    execFile("git", [...hard, ...args], { cwd: at, env: { ...gitEnv("", ""), GIT_COMMON_DIR: common, ...own }, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(clip(String(stderr || err.message).replace(/Authorization:[^\n]*/gi, "Authorization: ***").trim(), 400)));
      else resolve(String(stdout));
    });
  });
}

const relOf = (botId: string, abs: string) => path.relative(workspaceOf(botId), abs).split(path.sep).join("/");
const isDir = (p: string) => { try { return lstatSync(p).isDirectory(); } catch { return false; } };
const isFile = (p: string) => { try { return lstatSync(p).isFile(); } catch { return false; } };

function targetAbs(bot: BotRecord, cloneDir: string, name: string): string {
  return resolveInWorkspace(bot.id, `developer-workspaces/${path.basename(cloneDir)}-${name}`);
}

export interface WorktreeInfo { name: string; branch: string; folder: string; path: string; main: boolean }

export async function createWorktree(bot: BotRecord, folder: unknown, name: unknown, branchRaw?: unknown): Promise<WorktreeInfo> {
  const dir = offeredClone(bot, folder);
  await localConfig(dir);
  const nm = typeof name === "string" ? name.trim() : "";
  if (!NAME_RE.test(nm)) throw new DeliveryError(400, "Give the worktree a short name (letters, digits, dashes, 50 characters at most).");
  const branch = typeof branchRaw === "string" && branchRaw.trim() ? branchRaw.trim() : `sklubot/wt-${nm}`;
  if (!validBranch(branch)) throw new DeliveryError(400, "That branch name is not valid.");
  let target: string;
  try { target = targetAbs(bot, dir, nm); } catch { throw new DeliveryError(400, "That worktree path is not allowed."); }
  if (isDir(target) || isFile(target)) throw new DeliveryError(409, "A worktree named “{name}” already exists for this project.", { name: nm });
  mkdirSync(path.dirname(target), { recursive: true });
  try { await wtGit(dir, ["worktree", "add", "-b", branch, target, "HEAD"]); }
  catch (e) { throw new DeliveryError(409, "The worktree could not be created (the branch or folder may already exist): {detail}", { detail: clip(String((e as Error).message), 200) }); }
  audit(bot.userId, "system", `${bot.name}: worktree ${nm} created in ${relOf(bot.id, dir)}`, bot.id);
  return { name: nm, branch, folder: relOf(bot.id, dir), path: relOf(bot.id, target), main: false };
}

export async function listWorktrees(bot: BotRecord, folder: unknown): Promise<WorktreeInfo[]> {
  const dir = offeredClone(bot, folder);
  await localConfig(dir);
  const out = await wtGit(dir, ["worktree", "list", "--porcelain"]).catch(() => "");
  const items: WorktreeInfo[] = [];
  let cur: { path: string; branch: string } | null = null;
  const flush = () => { if (!cur) return; const main = path.resolve(cur.path) === path.resolve(dir); const base = path.basename(dir); const disp = path.basename(cur.path); const nm = !main && disp.startsWith(`${base}-`) ? disp.slice(base.length + 1) : disp; items.push({ name: nm, branch: cur.branch, folder: relOf(bot.id, dir), path: relOf(bot.id, cur.path), main }); };
  for (const line of out.split("\n")) {
    if (line.startsWith("worktree ")) { flush(); cur = { path: line.slice(9), branch: "" }; }
    else if (cur && line.startsWith("branch refs/heads/")) cur.branch = line.slice("branch refs/heads/".length);
    else if (cur && line === "detached") cur.branch = "(detached)";
  }
  flush();
  return items;
}

async function worktreeDir(bot: BotRecord, folder: unknown, name: unknown): Promise<{ dir: string; target: string }> {
  const dir = offeredClone(bot, folder);
  const nm = typeof name === "string" ? name.trim() : "";
  if (!NAME_RE.test(nm)) throw new DeliveryError(404, "That worktree does not exist.");
  let target: string;
  try { target = targetAbs(bot, dir, nm); } catch { throw new DeliveryError(404, "That worktree does not exist."); }
  if (!isFile(path.join(target, ".git"))) throw new DeliveryError(404, "That worktree does not exist.");
  return { dir, target };
}

/** Current worktree vs HEAD remains the original contract; review adds merge-base vs working copy. */
export interface WorktreeReview {
  baseSha: string; headSha: string; targetSha: string; stat: string; diff: string; truncated: boolean;
  untracked: string[]; untrackedTruncated: boolean;
}
export interface WorktreeDiff { name: string; branch: string; stat: string; diff: string; truncated: boolean; dirty: boolean; review: WorktreeReview }
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const MAX_UNTRACKED_NAMES = 200, MAX_UNTRACKED_CHARS = 16 * 1024;
const boundedDiff = (text: string) => ({ diff: text.slice(0, MAX_DIFF_CHARS), truncated: text.length > MAX_DIFF_CHARS });
/** The review never opens untracked files: only their Git paths, excluding ignored files. */
function boundedUntracked(raw: string): Pick<WorktreeReview, "untracked" | "untrackedTruncated"> {
  const untracked: string[] = []; let size = 0;
  for (const name of raw.split("\0").filter(Boolean)) {
    if (untracked.length >= MAX_UNTRACKED_NAMES || size + name.length > MAX_UNTRACKED_CHARS) return { untracked, untrackedTruncated: true };
    untracked.push(name); size += name.length;
  }
  return { untracked, untrackedTruncated: false };
}

export async function worktreeDiff(bot: BotRecord, folder: unknown, name: unknown): Promise<WorktreeDiff> {
  const { dir, target } = await worktreeDir(bot, folder, name);
  await localConfig(dir);
  // Ref values are captured once, then only validated object IDs enter diff commands. No checkout/rebase.
  const read = (a: string[], at = target) => wtGit(dir, ["--no-optional-locks", ...a], at);
  const commit = async (at: string) => {
    const sha = (await read(["rev-parse", "--verify", "HEAD^{commit}"], at)).trim();
    if (!SHA.test(sha)) throw new DeliveryError(409, "The worktree review is unavailable. Check the repository or retry.");
    return sha;
  };
  try {
    const [headSha, targetSha] = await Promise.all([commit(target), commit(dir)]);
    const baseSha = (await read(["merge-base", "--all", targetSha, headSha])).trim();
    if (!SHA.test(baseSha)) throw new Error("Review requires one unambiguous merge-base.");
    const diffArgs = (sha: string, stat = false) => ["diff", "--no-ext-diff", "--no-textconv", ...(stat ? ["--stat"] : []), sha, "--"];
    const status = await read(["status", "--porcelain"]);
    const [stat, full, branch, reviewStat, reviewFull, untrackedRaw] = await Promise.all([
      read(diffArgs(headSha, true)), read(diffArgs(headSha)), read(["rev-parse", "--abbrev-ref", "HEAD"]),
      read(diffArgs(baseSha, true)), read(diffArgs(baseSha)), read(["ls-files", "--others", "--exclude-standard", "-z"]),
    ]);
    // Do not return an apparently valid snapshot from a changed branch/base or an obvious working-copy race.
    if (await commit(target) !== headSha || await commit(dir) !== targetSha || await read(["status", "--porcelain"]) !== status) throw new Error("The worktree changed during review; retry.");
    return {
      name: path.basename(target), branch: branch.trim(), stat: stat.trim().slice(0, MAX_DIFF_CHARS),
      ...boundedDiff(full), dirty: status.trim().length > 0,
      review: { baseSha, headSha, targetSha, stat: reviewStat.trim().slice(0, MAX_DIFF_CHARS), ...boundedDiff(reviewFull), ...boundedUntracked(untrackedRaw) },
    };
  } catch (e) {
    if (e instanceof DeliveryError) throw e;
    // A Git failure or output cap is not an empty/clean review. Do not return subprocess diagnostics containing paths.
    throw new DeliveryError(409, "The worktree review is unavailable. Check the repository or retry.");
  }
}

export async function removeWorktree(bot: BotRecord, folder: unknown, name: unknown): Promise<{ removed: string; branchKept: string }> {
  const { dir, target } = await worktreeDir(bot, folder, name);
  await localConfig(dir);
  const status = await wtGit(dir, ["status", "--porcelain"], target).catch(() => " ");
  if (status.trim()) throw new DeliveryError(409, "This worktree has uncommitted changes: commit them (or discard them in the worktree) before removing it.");
  const branch = (await wtGit(dir, ["rev-parse", "--abbrev-ref", "HEAD"], target).catch(() => "")).trim();
  try { await wtGit(dir, ["worktree", "remove", target]); }
  catch (e) { throw new DeliveryError(409, "The worktree could not be removed: {detail}", { detail: clip(String((e as Error).message), 200) }); }
  audit(bot.userId, "system", `${bot.name}: worktree ${path.basename(target)} removed (branch ${branch || "?"} kept)`, bot.id);
  return { removed: path.basename(target), branchKept: branch };
}
