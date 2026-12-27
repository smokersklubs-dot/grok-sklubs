import type { BuiltinTool } from "./tools.js";

/**
 * Two small, exact helpers for cross-border work (docs/CAS-PACKAGING-FRANCE-CHINE.md): a quote check and a time
 * conversion between two cities. Nothing here reads or sends anything; the numbers are the caller's, the rates are never
 * guessed (a missing customs rate stays « unknown » and is asked for).
 */

const num = (v: unknown): number | null => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN; return Number.isFinite(n) ? n : null; };
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const fmt = (n: number) => r2(n).toFixed(2);

export interface QuoteInput { unit: number; qty: number; transport: number; customsPct: number | null; customsBase: "goods" | "goods_plus_transport"; marginPct: number | null }
export interface QuoteResult { goods: number; transport: number; customs: number | null; cost: number | null; onCost: { price: number; perPiece: number } | null; onPrice: { price: number; perPiece: number } | null }

/** Pure calculation. Margin « on cost » = cost × (1 + m); « on price » = cost ÷ (1 − m) (the margin is m of the selling price). */
export function quote(i: QuoteInput): QuoteResult {
  const goods = i.unit * i.qty;
  const customs = i.customsPct === null ? null : (i.customsBase === "goods" ? goods : goods + i.transport) * (i.customsPct / 100);
  const cost = customs === null ? null : goods + i.transport + customs;
  const m = i.marginPct === null ? null : i.marginPct / 100;
  const pc = (price: number) => ({ price, perPiece: price / i.qty });
  return {
    goods, transport: i.transport, customs, cost,
    onCost: cost !== null && m !== null ? pc(cost * (1 + m)) : null,
    onPrice: cost !== null && m !== null && m < 1 ? pc(cost / (1 - m)) : null,
  };
}

/** Offset of a zone from UTC at an instant, in minutes. */
function offsetMin(zone: string, t: number): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(t));
  const g = (k: string) => Number(p.find((x) => x.type === k)!.value);
  return Math.round((Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - Math.floor(t / 1000) * 1000) / 60000);
}
const wall = (zone: string, t: number) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t));

/** The instant for a wall-clock time ("2027-01-12T09:00") in a zone. */
export function instantOf(local: string, zone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(local.trim());
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let t = guess - offsetMin(zone, guess) * 60000;
  t = guess - offsetMin(zone, t) * 60000;
  return t;
}

export function convertTime(local: string | null, from: string, to: string, nowMs: number): { from: string; to: string; diffHours: number } {
  const t = local ? instantOf(local, from) : nowMs;
  if (t === null) throw new Error("Give the time as YYYY-MM-DDTHH:MM (for example 2027-01-12T09:00).");
  return { from: `${wall(from, t)} (${from})`, to: `${wall(to, t)} (${to})`, diffHours: (offsetMin(to, t) - offsetMin(from, t)) / 60 };
}

export const calcTools: BuiltinTool[] = [
  {
    spec: {
      name: "quote_check",
      description: "Check a quote's arithmetic exactly: goods (unit price × quantity), transport, customs and the margin. The customs rate and the customs base are NOT guessed: if the user gave no rate, leave it out and ask them (their customs agent gives it). The margin can apply to the cost (cost × (1 + m)) or to the selling price (cost ÷ (1 − m)): without margin_mode you get both, and you must say which one the user means, or ask. Use it before any quote leaves; it sends nothing.",
      inputSchema: { type: "object", properties: {
        unit_price: { type: "number", description: "Price of one piece" },
        quantity: { type: "number", description: "Number of pieces" },
        transport: { type: "number", description: "Transport cost for the whole order (default 0)" },
        customs_rate_percent: { type: "number", description: "Customs duty in percent, only if the user gave it" },
        customs_base: { type: "string", enum: ["goods", "goods_plus_transport"], description: "What the duty applies to (default goods_plus_transport; confirm with the customs agent)" },
        margin_percent: { type: "number", description: "Margin in percent" },
        margin_mode: { type: "string", enum: ["on_cost", "on_price"], description: "Margin on the cost or on the selling price. Leave out to see both." },
        currency: { type: "string", description: "Currency symbol or code for the answer (default €)" },
      }, required: ["unit_price", "quantity"] },
    },
    activity: "planning", label: "Checking a quote", group: "tasks", parallel: true,
    run: async (a) => {
      const unit = num(a.unit_price), qty = num(a.quantity), transport = num(a.transport) ?? 0, pct = num(a.customs_rate_percent), margin = num(a.margin_percent);
      if (unit === null || qty === null || unit < 0 || qty <= 0 || transport < 0 || (pct !== null && pct < 0) || (margin !== null && margin < 0)) return { content: "Give a unit price, a quantity above 0, and non-negative numbers.", isError: true };
      const cur = typeof a.currency === "string" && a.currency.trim() ? a.currency.trim().slice(0, 4) : "€";
      const r = quote({ unit, qty, transport, customsPct: pct, customsBase: a.customs_base === "goods" ? "goods" : "goods_plus_transport", marginPct: margin });
      const L = [`Goods: ${fmt(r.goods)} ${cur} (${qty} × ${fmt(unit)})`, `Transport: ${fmt(r.transport)} ${cur}`];
      if (r.customs === null) L.push("Customs: UNKNOWN — no rate given. Ask the user (or their customs agent) for the rate and what it applies to; do not guess.");
      else L.push(`Customs: ${fmt(r.customs)} ${cur} (${pct}% of ${a.customs_base === "goods" ? "goods" : "goods + transport"})`, `Total cost: ${fmt(r.cost!)} ${cur}`);
      if (r.cost !== null && margin === null) L.push("No margin given: ask which margin and whether it is on the cost or on the selling price.");
      const mode = a.margin_mode === "on_cost" || a.margin_mode === "on_price" ? a.margin_mode : null;
      if (r.onCost && mode !== "on_price") L.push(`Margin ${margin}% ON COST: price ${fmt(r.onCost.price)} ${cur} (${fmt(r.onCost.perPiece)} per piece)`);
      if (r.onPrice && mode !== "on_cost") L.push(`Margin ${margin}% ON SELLING PRICE: price ${fmt(r.onPrice.price)} ${cur} (${fmt(r.onPrice.perPiece)} per piece)`);
      if (!mode && r.onCost && r.onPrice) L.push("The two results differ: say which rule you used, or ask the user which one they mean.");
      return { content: L.join("\n"), summary: "Quote checked" };
    },
  },
  {
    spec: {
      name: "time_in_zones",
      description: "Convert a time between two places, daylight saving included (e.g. Paris and Shanghai), or show the difference now. Use it to propose a call or to say when a partner will read a message. Zones are IANA names such as Europe/Paris, Asia/Shanghai, America/New_York.",
      inputSchema: { type: "object", properties: {
        time: { type: "string", description: "Local time in from_zone, YYYY-MM-DDTHH:MM. Leave out for now." },
        from_zone: { type: "string", description: "IANA zone of the given time (default Europe/Paris)" },
        to_zone: { type: "string", description: "IANA zone to convert to (default Asia/Shanghai)" },
      } },
    },
    activity: "planning", label: "Converting a time", group: "tasks", parallel: true,
    run: async (a) => {
      const from = typeof a.from_zone === "string" && a.from_zone.trim() ? a.from_zone.trim() : "Europe/Paris";
      const to = typeof a.to_zone === "string" && a.to_zone.trim() ? a.to_zone.trim() : "Asia/Shanghai";
      try {
        const r = convertTime(typeof a.time === "string" && a.time.trim() ? a.time : null, from, to, Date.now());
        const d = r.diffHours;
        return { content: `${r.from}  =  ${r.to}\n${to} is ${d >= 0 ? "+" : ""}${d} h from ${from} at that date.`, summary: "Time converted" };
      } catch (e) {
        return { content: e instanceof RangeError ? "Unknown time zone: use an IANA name such as Europe/Paris." : (e instanceof Error ? e.message : "Could not convert."), isError: true };
      }
    },
  },
];
