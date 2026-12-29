/** Public, bounded review metadata returned by worktree.ts. Invalid/older replies never become a branch diff. */
export interface WorktreeReview {
  baseSha: string; headSha: string; targetSha: string; stat: string; diff: string; truncated: boolean;
  untracked: string[]; untrackedTruncated: boolean;
}
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
export const shortCommit = (sha: string) => sha.slice(0, 12);
export function readWorktreeReview(value: unknown): WorktreeReview | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (typeof r.baseSha !== "string" || !SHA.test(r.baseSha) || typeof r.headSha !== "string" || !SHA.test(r.headSha)
    || typeof r.targetSha !== "string" || !SHA.test(r.targetSha) || typeof r.stat !== "string" || typeof r.diff !== "string"
    || r.stat.length > 192 * 1024 || r.diff.length > 192 * 1024 || typeof r.truncated !== "boolean"
    || typeof r.untrackedTruncated !== "boolean" || !Array.isArray(r.untracked) || r.untracked.length > 200
    || !r.untracked.every((name): name is string => typeof name === "string" && !!name && !name.includes("\0"))
    || r.untracked.reduce((size, name) => size + name.length, 0) > 16 * 1024) return null;
  // Copy only the expected public fields, not file bodies or other metadata a response might carry.
  return { baseSha: r.baseSha, headSha: r.headSha, targetSha: r.targetSha, stat: r.stat, diff: r.diff,
    truncated: r.truncated, untracked: [...r.untracked], untrackedTruncated: r.untrackedTruncated };
}
