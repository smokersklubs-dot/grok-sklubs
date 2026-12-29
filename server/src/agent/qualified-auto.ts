import { difficultyOf } from "./requestdifficulty.js";

/** Only measurements from the dedicated, deterministic conversation qualification campaign. */
export const AUTO_BENCH_SUITE = "ollobu-auto-v1";
export const AUTO_MODEL = "auto";
const MIN_CASES = 5;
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
  for (const v of raw) {
    if (!v || typeof v !== "object" || v.suite !== AUTO_BENCH_SUITE || v.method !== "conversation" || v.level !== level ||
        typeof v.model !== "string" || !available.includes(v.model) || typeof v.run !== "string" || typeof v.mission !== "string" ||
        typeof v.status !== "string" ||
        !finite(v.ts) || v.ts > nowSeconds + 60 || nowSeconds - v.ts > MAX_AGE_SECONDS) continue;
    const groups = runs.get(v.model) ?? new Map<string, Row[]>();
    const rows = groups.get(v.run) ?? [];
    rows.push({ ...v, exact: v.exact === true, seconds: finite(v.seconds) && v.seconds > 0 ? v.seconds : Infinity } as Row); groups.set(v.run, rows); runs.set(v.model, groups);
  }
  const scores = [...runs].flatMap(([model, groups]) => {
    const latest = [...groups.values()].sort((a,b) => Math.max(...b.map(r=>r.ts))-Math.max(...a.map(r=>r.ts)))[0]!;
    if ((latest.length < MIN_CASES || new Set(latest.map(r=>r.mission)).size !== latest.length) || latest.some(r=>r.status !== "succeeded" || !Number.isFinite(r.seconds))) return [];
    const exact = latest.filter(r=>r.exact).length / latest.length;
    if (exact < (level === "easy" ? 1 : .9)) return [];
    const times = latest.map(r=>r.seconds).sort((a,b)=>a-b);
    return [{model, exact, seconds: times[Math.floor(times.length/2)]!}];
  });
  scores.sort((a,b) => level === "easy" ? a.seconds-b.seconds || b.exact-a.exact || a.model.localeCompare(b.model)
    : b.exact-a.exact || a.seconds-b.seconds || a.model.localeCompare(b.model));
  return scores[0]?.model ?? null;
}
