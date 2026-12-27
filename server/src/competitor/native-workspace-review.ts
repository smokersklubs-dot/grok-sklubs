import type { WorkspaceReview } from "../workboardtypes.js";

export const REVIEW_LIMIT = 192 * 1024;
const MAGIC = "ollobu-workspace-review-v1";
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** Only inside the bot's Linux computer. No shell interpolation of input, no remote access,
 * no hooks, diff programs, text converters or checkout. Compare committed changes to the
 * recorded base; never pretend that dirty work or automated tests were included. */
export const WORKSPACE_REVIEW_SCRIPT = [
  'set -eu',
  'dst="$1"; base="$2"; expected="$3"',
  'git_safe() { env -i PATH=/usr/bin:/bin LC_ALL=C GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 GIT_OPTIONAL_LOCKS=0 GIT_NO_REPLACE_OBJECTS=1 GIT_NO_LAZY_FETCH=1 git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.pager=cat -c protocol.allow=never -c submodule.recurse=false -C "$dst" "$@"; }',
  'test -d "$dst/.git" && test ! -L "$dst/.git" && test ! -L "$dst"',
  'test ! -e "$dst/.git/objects/info/alternates" && test ! -L "$dst/.git/objects/info/alternates"',
  'head="$(git_safe rev-parse --verify "HEAD^{commit}")"',
  'branch="$(git_safe symbolic-ref --short HEAD)"',
  'test "$branch" = "$expected"',
  'test "$(git_safe rev-parse --verify "$base^{commit}")" = "$base"',
  'git_safe merge-base --is-ancestor "$base" "$head"',
  'commits="$(git_safe rev-list --count "$base..$head")"',
  'status="$(git_safe status --porcelain --untracked-files=normal --ignore-submodules=dirty)"',
  'dirty=0; test -z "$status" || dirty=1',
  'printf "%s\\n%s\\n%s\\n%s\\n%s\\n%s\\n" "' + MAGIC + '" "$base" "$head" "$branch" "$commits" "$dirty"',
  'git_safe diff --no-color --no-ext-diff --no-textconv --submodule=short --ignore-submodules=dirty "$base" "$head" --',
  'test "$(git_safe rev-parse --verify "HEAD^{commit}")" = "$head"',
  'test "$(git_safe symbolic-ref --short HEAD)" = "$branch"',
  'test "$(git_safe status --porcelain --untracked-files=normal --ignore-submodules=dirty)" = "$status"',
].join("\n");

/** docker's capped output may discard its first bytes; fail closed rather than displaying a partial diff. */
export function parseWorkspaceReview(stdout: string, expected: { baseCommit: string; branch: string }, now: number): WorkspaceReview | null {
  if (Buffer.byteLength(stdout) > REVIEW_LIMIT) return null;
  const lines=stdout.split("\n");
  const [magic,baseCommit,headCommit,branch,count,dirty]=lines;
  if (magic!==MAGIC || baseCommit!==expected.baseCommit || !SHA.test(baseCommit) || !SHA.test(headCommit) ||
      branch!==expected.branch || !/^\d{1,9}$/.test(count) || !["0","1"].includes(dirty)) return null;
  const commits=Number(count), diff=lines.slice(6).join("\n");
  if ((commits===0)!==(baseCommit===headCommit)) return null;
  return {baseCommit,headCommit,branch,commits,dirty:dirty==="1",diff,checkedAt:now,tests:"not_run"};
}
