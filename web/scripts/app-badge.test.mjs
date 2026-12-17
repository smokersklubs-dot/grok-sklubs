import assert from "node:assert/strict";
import { test } from "node:test";
import { badgeColor, badgeContrast, badgeHue, badgeLetters } from "../src/lib/appBadge.ts";
import { categoriesOf, categoryOf, filterCatalog } from "../src/lib/appsFilter.ts";

test("badge: initials are stable and readable", () => {
  assert.equal(badgeLetters("Hugging Face"), "HF");
  assert.equal(badgeLetters("GitHub Code"), "GC");
  assert.equal(badgeLetters("Stripe"), "S");
  assert.equal(badgeLetters("Windsor.ai"), "WA");
  assert.equal(badgeLetters("Slack (MCP)"), "SM");
  assert.equal(badgeLetters("éclair"), "É");
  assert.equal(badgeLetters("  "), "?");
  assert.equal(badgeColor("stripe"), badgeColor("stripe"));
  assert.notEqual(badgeHue("stripe"), badgeHue("notion"));
});

test("badge: white text keeps WCAG AA contrast (4.5) on every hue", () => {
  for (let h = 0; h < 360; h++) assert.ok(badgeContrast(h) >= 4.5, `teinte ${h} : ${badgeContrast(h).toFixed(2)}`);
});

const e = (id, name, category, description = "", kind = "catalog") => ({ id, name, category, description, kind, capability: { id: "x", state: "needs_setup", reason: "r", action: null } });
const list = [e("stripe", "Stripe", "Business", "Paiements en ligne"), e("notion", "Notion", "Productivity", "Notes et bases"), e("channel-slack", "Slack", "channel", "", "channel"), e("native-mail", "Mail", "Communication", "", "native"), e("github", "GitHub", "Development", "Code et dépôts")];

test("search ignores case and accents, and every word must match", () => {
  assert.deepEqual(filterCatalog(list, "PAIEMENTS", "").map((c) => c.id), ["stripe"]);
  assert.deepEqual(filterCatalog(list, "depots code", "").map((c) => c.id), ["github"]);
  assert.deepEqual(filterCatalog(list, "notes zzz", "").map((c) => c.id), []);
  assert.equal(filterCatalog(list, "  ", "").length, 5);
});

test("category filter and group counts follow the catalogue's groups", () => {
  assert.equal(categoryOf(list[2]), "channels");
  assert.equal(categoryOf(list[3]), "native");
  assert.deepEqual(filterCatalog(list, "", "Business").map((c) => c.id), ["stripe"]);
  assert.deepEqual(categoriesOf(list).map((g) => g.key), ["channels", "native", "Business", "Development", "Productivity"]);
  assert.deepEqual(filterCatalog(list, "slack", "Business"), []);
});
