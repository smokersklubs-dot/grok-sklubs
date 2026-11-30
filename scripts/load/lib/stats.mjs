// Small statistics helpers for the load suite (no dependency).

/** Percentile (0–100) of a list of numbers, nearest-rank method. */
export function pct(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const rank = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[rank];
}

/** { n, p50, p95, p99, max, mean } rounded to whole milliseconds (or units). */
export function summary(values) {
  if (!values.length) return { n: 0, p50: null, p95: null, p99: null, max: null, mean: null };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const r = (x) => (x === null ? null : Math.round(x));
  return { n: values.length, p50: r(pct(values, 50)), p95: r(pct(values, 95)), p99: r(pct(values, 99)), max: r(Math.max(...values)), mean: r(mean) };
}

/** Collects latencies and errors per action name. */
export class Recorder {
  constructor() { this.ok = new Map(); this.err = new Map(); this.errSamples = new Map(); }
  time(action, ms) { if (!this.ok.has(action)) this.ok.set(action, []); this.ok.get(action).push(ms); }
  fail(action, why) {
    this.err.set(action, (this.err.get(action) ?? 0) + 1);
    const s = this.errSamples.get(action) ?? new Map();
    const key = String(why).slice(0, 160);
    s.set(key, (s.get(key) ?? 0) + 1);
    this.errSamples.set(action, s);
  }
  /** One row per action: count, errors, error %, percentiles. */
  table() {
    const names = [...new Set([...this.ok.keys(), ...this.err.keys()])].sort();
    return names.map((name) => {
      const okN = this.ok.get(name)?.length ?? 0;
      const errN = this.err.get(name) ?? 0;
      return { action: name, ...summary(this.ok.get(name) ?? []), errors: errN, errorPct: okN + errN ? +((100 * errN) / (okN + errN)).toFixed(2) : 0,
        errorKinds: Object.fromEntries([...(this.errSamples.get(name) ?? new Map())].slice(0, 5)) };
    });
  }
}

/** A Markdown table from rows of objects (the given columns, in order). */
export function mdTable(rows, cols) {
  const head = `| ${cols.join(" | ")} |\n|${cols.map(() => "---").join("|")}|`;
  const body = rows.map((r) => `| ${cols.map((c) => (r[c] === null || r[c] === undefined ? "–" : typeof r[c] === "object" ? JSON.stringify(r[c]) : String(r[c]))).join(" | ")} |`).join("\n");
  return `${head}\n${body}`;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs `fn` over `items` with at most `limit` at once. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}
