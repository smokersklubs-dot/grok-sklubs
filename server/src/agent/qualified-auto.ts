import { difficultyOf } from "./requestdifficulty.js";

/** Only measurements from the dedicated, deterministic conversation qualification campaign. */
export const AUTO_BENCH_SUITE = "ollobu-auto-v1";
export const AUTO_MODEL = "auto";
// Exact manifest: legacy arithmetic-only runs cannot qualify the revised benchmark.
export const AUTO_CASE_IDS = {
  easy: ["easy-arithmetic-v2", "easy-extraction-v2", "easy-format-v2", "easy-classify-v2", "easy-sort-v2"],
  normal: ["normal-inventory-v2", "normal-transform-v2", "normal-schedule-v2", "normal-code-v2", "normal-constraints-v2"],
  hard: ["hard-dependencies-v2", "hard-debug-v2", "hard-reconcile-v2", "hard-permissions-v2", "hard-resource-v2"],
} as const;
const MAX_AGE_SECONDS = 7 * 86400;
type Bucket = "easy" | "normal" | "hard";
type Row = { model: string; run: string; mission: string; level: Bucket; status: string; exact: boolean; seconds: number; ts: number };
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A new model must be observed live, allowed and qualified on distinct cases of the requested class.
 * The latest run for a model must be complete: no old-success cherry-picking or mixed run results.
 * On easy requests prefer speed among exact models; on other requests prioritize correctness. */
export function chooseQualifiedModel(available: readonly string[], raw: unknown, text: string, nowSeconds = Date.now() / 1000): string | null {
  if (!Array.isArray(raw)) return null;
  const level = difficultyOf(text);
  const runs = new Map<string, Map<string, Row[]>>();
  const invalidAt = new Map<string, number>();
  for (const v of raw) {
    if (!v || typeof v !== "object" || v.suite !== AUTO_BENCH_SUITE || v.method !== "conversation" ||
        typeof v.model !== "string" || !available.includes(v.model)) continue;
    if (finite(v.ts) && nowSeconds - v.ts > MAX_AGE_SECONDS) continue;
    // Dropping a malformed recent row could promote an older successful run.
    // Invalidate only the affected alias until a newer complete run supersedes it.
    if (!finite(v.ts) || v.ts > nowSeconds + 60 || !["easy","normal","hard"].includes(v.level) ||
        typeof v.run !== "string" || !v.run.trim() || typeof v.mission !== "string" || typeof v.status !== "string") {
      invalidAt.set(v.model, Math.max(invalidAt.get(v.model) ?? -Infinity, finite(v.ts) ? v.ts : Infinity));
      continue;
    }
    const groups = runs.get(v.model) ?? new Map<string, Row[]>();
    const rows = groups.get(v.run) ?? [];
    rows.push({ ...v, exact: v.exact === true, seconds: finite(v.seconds) && v.seconds > 0 ? v.seconds : Infinity } as Row); groups.set(v.run, rows); runs.set(v.model, groups);
  }
  const scores = [...runs].flatMap(([model, groups]) => {
    const sorted = [...groups.values()].sort((a,b) => Math.max(...b.map(r=>r.ts))-Math.max(...a.map(r=>r.ts)));
    // A tie between two run timestamps is ambiguous; do not cherry-pick either.
    if (sorted.length > 1 && Math.max(...sorted[0]!.map(r=>r.ts)) === Math.max(...sorted[1]!.map(r=>r.ts))) return [];
    const campaign = sorted[0]!;
    if ((invalidAt.get(model) ?? -Infinity) >= Math.max(...campaign.map(r => r.ts))) return [];
    const expected = Object.values(AUTO_CASE_IDS).flat() as readonly string[];
    if (campaign.length !== expected.length || new Set(campaign.map(r=>r.mission)).size !== expected.length ||
        campaign.some(r=>!(AUTO_CASE_IDS[r.level] as readonly string[]).includes(r.mission))) return [];
    const latest = campaign.filter(r => r.level === level);
    if (latest.some(r=>r.status !== "succeeded" || !Number.isFinite(r.seconds))) return [];
    const exact = latest.filter(r=>r.exact).length / latest.length;
    if (exact < (level === "easy" ? 1 : .9)) return [];
    const times = latest.map(r=>r.seconds).sort((a,b)=>a-b);
    return [{model, exact, seconds: times[Math.floor(times.length/2)]!}];
  });
  scores.sort((a,b) => level === "easy" ? a.seconds-b.seconds || b.exact-a.exact || a.model.localeCompare(b.model)
    : b.exact-a.exact || a.seconds-b.seconds || a.model.localeCompare(b.model));
  return scores[0]?.model ?? null;
}
