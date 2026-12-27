import { createHash } from "node:crypto";

/** Stable task-scoped directory and branch; no user input is interpolated into shell code. */
export function workspaceIdentity(taskId: string) {
  const key = createHash("sha256").update(taskId).digest("hex").slice(0, 32);
  return { folder: "developer-workspaces/" + key, branch: "sklubot/task-" + key };
}

export function workspaceCanPrepare(task: { state: string; armed: number; botId: string | null },
  delivery: { phase: string; prNumber: number | null }): boolean {
  return task.state === "waiting" && task.armed === 0 && !!task.botId &&
    ["idle", "refused"].includes(delivery.phase) && delivery.prNumber === null;
}

/** Base receipt comes from the actual successful Git subprocess, never a project folder name. */
export function workspaceBaseReceipt(stdout: string): string | null {
  const sha = stdout.trim();
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(sha) ? sha : null;
}

/** Execute ONLY inside the existing Linux bot sandbox. No network, no checkout hooks, no push,
 * no external inputs as shell code, no automatic deletion of failed/partial work. */
export const WORKSPACE_SCRIPT = [
  'set -eu',
  'umask 077',
  'src="$1"; dst="$2"; branch="$3"; origin="$4"',
  'export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 GIT_ASKPASS=/bin/false',
  'git_safe() { git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c protocol.ext.allow=never -c protocol.file.allow=always -c submodule.recurse=false "$@"; }',
  'test -d "$src/.git" && test ! -L "$src/.git" && test ! -L "$src"',
  'parent="$(dirname "$dst")"; test ! -L "$parent"; mkdir -p -- "$parent"; test ! -L "$parent"',
  'test ! -e "$dst" && test ! -L "$dst"',
  'head="$(git_safe -C "$src" rev-parse --verify "HEAD^{commit}")"',
  'git_safe clone --no-local --no-hardlinks --no-checkout -- "$src" "$dst"',
  'git_safe -C "$dst" remote set-url origin "$origin"',
  'git_safe -C "$dst" checkout --no-recurse-submodules -b "$branch" "$head"',
  'test "$(git_safe -C "$dst" rev-parse --verify "HEAD^{commit}")" = "$head"',
  'test "$(git_safe -C "$dst" symbolic-ref --short HEAD)" = "$branch"',
  'test ! -e "$dst/.git/objects/info/alternates" && test ! -L "$dst/.git/objects/info/alternates"',
  'printf "%s\n" "$head"',
].join("\n");
