import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Quote check and time conversion (agent/tools-calc.ts) on the fictional France–China case of docs/CAS-PACKAGING-FRANCE-CHINE.md.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-calc-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";

const { quote, convertTime, calcTools } = await import("../src/agent/tools-calc.js");
const run = (name: string, args: Record<string, unknown>) => calcTools.find((t) => t.spec.name === name)!.run(args as never, {} as never) as Promise<{ content: string; isError?: boolean }>;

test("the packaging quote: 1,20 € × 500, transport 180, customs 5 % of goods + transport, margin 40 %", () => {
  const r = quote({ unit: 1.2, qty: 500, transport: 180, customsPct: 5, customsBase: "goods_plus_transport", marginPct: 40 });
  assert.equal(r.goods, 600);
  assert.equal(Math.round(r.customs! * 100) / 100, 39);
  assert.equal(Math.round(r.cost! * 100) / 100, 819);
  assert.equal(Math.round(r.onCost!.price * 100) / 100, 1146.6);
  assert.equal(Math.round(r.onCost!.perPiece * 100) / 100, 2.29);
  assert.equal(Math.round(r.onPrice!.price * 100) / 100, 1365);
  assert.equal(Math.round(r.onPrice!.perPiece * 100) / 100, 2.73);
});

test("a missing customs rate is never guessed; without a mode both margins are shown", async () => {
  const a = await run("quote_check", { unit_price: 1.2, quantity: 500, transport: 180, margin_percent: 40 });
  assert.match(a.content, /Customs: UNKNOWN/);
  assert.doesNotMatch(a.content, /ON COST/);
  const b = await run("quote_check", { unit_price: "1,20", quantity: 500, transport: 180, customs_rate_percent: 5, margin_percent: 40 });
  assert.match(b.content, /1146\.60/);
  assert.match(b.content, /1365\.00/);
  assert.match(b.content, /which one/);
  const c = await run("quote_check", { unit_price: 1.2, quantity: 500, transport: 180, customs_rate_percent: 5, margin_percent: 40, margin_mode: "on_price" });
  assert.doesNotMatch(c.content, /ON COST/);
  assert.equal((await run("quote_check", { unit_price: -1, quantity: 5 })).isError, true);
});

test("France–China time: +7 h in winter, +6 h in summer; unknown zones are refused", async () => {
  assert.equal(convertTime("2027-01-12T09:00", "Europe/Paris", "Asia/Shanghai", 0).diffHours, 7);
  assert.equal(convertTime("2027-07-12T09:00", "Europe/Paris", "Asia/Shanghai", 0).diffHours, 6);
  assert.match(convertTime("2027-01-12T09:00", "Europe/Paris", "Asia/Shanghai", 0).to, /16:00/);
  assert.match(convertTime("2027-07-12T09:00", "Europe/Paris", "Asia/Shanghai", 0).to, /15:00/);
  assert.equal((await run("time_in_zones", { time: "2027-01-12T09:00", to_zone: "Mars/Base" })).isError, true);
  assert.equal((await run("time_in_zones", { time: "bientôt" })).isError, true);
  assert.match((await run("time_in_zones", { time: "2027-01-12T09:00" })).content, /\+7 h/);
});
