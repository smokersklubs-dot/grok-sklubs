import { execFile } from "node:child_process";
import { lstatSync, mkdirSync } from "node:fs";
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
 * autre endroit, git ne peut pas s'en servir. Il n'est donc proposé que hors de ce mode, et si git est installé.
 */
export const worktreesOffered = () => config.computer !== "linux" && computerKind() !== "linux" && programAvailable("git");
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,49}$/;
const MAX_DIFF_CHARS = 192 * 1024;

function wtGit(dir: string, args: string[]): Promise<string> {
  const hard = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "credential.helper=", "-c", "http.followRedirects=false", "-c", "protocol.ext.allow=never", "-c", "core.askPass=/bin/false", "-c", `safe.directory=${dir}`, "-c", "core.pager=cat"];
  return new Promise((resolve, reject) => {
    execFile("git", [...hard, ...args], { cwd: dir, env: { ...gitEnv("", ""), GIT_CEILING_DIRECTORIES: path.dirname(dir) }, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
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
  if (!worktreesOffered()) throw new DeliveryError(409, "Worktrees are not available on this server.");
  const dir = projectDir(bot.id, typeof folder === "string" ? folder : "");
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
  const dir = projectDir(bot.id, typeof folder === "string" ? folder : "");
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
  const dir = projectDir(bot.id, typeof folder === "string" ? folder : "");
  const nm = typeof name === "string" ? name.trim() : "";
  if (!NAME_RE.test(nm)) throw new DeliveryError(404, "That worktree does not exist.");
  let target: string;
  try { target = targetAbs(bot, dir, nm); } catch { throw new DeliveryError(404, "That worktree does not exist."); }
  if (!isFile(path.join(target, ".git"))) throw new DeliveryError(404, "That worktree does not exist.");
  return { dir, target };
}

export interface WorktreeDiff { name: string; branch: string; stat: string; diff: string; truncated: boolean; dirty: boolean }

export async function worktreeDiff(bot: BotRecord, folder: unknown, name: unknown): Promise<WorktreeDiff> {
  const { dir, target } = await worktreeDir(bot, folder, name);
  await localConfig(dir);
  const [status, stat, full, branch] = await Promise.all([
    wtGit(target, ["status", "--porcelain"]),
    wtGit(target, ["diff", "--stat", "HEAD"]).catch(() => ""),
    wtGit(target, ["diff", "HEAD"]).catch(() => ""),
    wtGit(target, ["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => ""),
  ]);
  const truncated = full.length > MAX_DIFF_CHARS;
  return {
    name: path.basename(target), branch: branch.trim(), stat: stat.trim(),
    diff: truncated ? full.slice(0, MAX_DIFF_CHARS) : full, truncated,
    dirty: status.trim().length > 0,
  };
}

export async function removeWorktree(bot: BotRecord, folder: unknown, name: unknown): Promise<{ removed: string; branchKept: string }> {
  const { dir, target } = await worktreeDir(bot, folder, name);
  await localConfig(dir);
  const status = await wtGit(target, ["status", "--porcelain"]).catch(() => " ");
  if (status.trim()) throw new DeliveryError(409, "This worktree has uncommitted changes: commit them (or discard them in the worktree) before removing it.");
  const branch = (await wtGit(target, ["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => "")).trim();
  try { await wtGit(dir, ["worktree", "remove", target]); }
  catch (e) { throw new DeliveryError(409, "The worktree could not be removed: {detail}", { detail: clip(String((e as Error).message), 200) }); }
  audit(bot.userId, "system", `${bot.name}: worktree ${path.basename(target)} removed (branch ${branch || "?"} kept)`, bot.id);
  return { removed: path.basename(target), branchKept: branch };
}
