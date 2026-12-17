import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Charte de marque » (brandkit.ts): checked on save (hex colours, readable text, font names, a library logo), given to
// every bot in its instructions, and as brand.css to artifact_create with theme "brand". Refusals in the owner's language.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-brandkit-"));
process.env.SESSION_SECRET = "brand-kit-secret-brand-kit-secret-01";
process.env.NO_SCHEDULER = "1";

const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { brandKit, saveBrandKit, clearBrandKit, brandBlock, brandCss, BrandKitError } = await import("../src/brandkit.js");
const { tr } = await import("../src/i18n.js");

const alice = users.create("alice@example.test", "Alice", hashPassword("alice-password-1"), "fr");
const good = { name: "SKLUBS", colors: { primary: "#1F3A5F", accent: "#d9822b", background: "#fbfaf7", text: "#1b1b1b" }, fonts: { heading: "Space Grotesk", body: "Inter" }, logo: "~/files/brand/logo.svg", tone: "direct,\nchaleureux", avoid: "dégradés violets" };

test("a kit is checked, kept and given to the bots", () => {
  assert.equal(brandBlock(alice.id), null, "no kit: nothing in the instructions");
  assert.equal(brandCss(alice.id), null);
  const k = saveBrandKit(alice.id, good);
  assert.equal(k.colors.primary, "#1f3a5f");
  assert.equal(k.logo, "brand/logo.svg");
  assert.equal(k.tone, "direct, chaleureux", "one line, no line break in the instructions");
  const block = brandBlock(alice.id)!;
  for (const part of ["SKLUBS", "#1f3a5f", "Space Grotesk", "~/files/brand/logo.svg", "direct, chaleureux", "Never: dégradés violets"]) assert.ok(block.includes(part), part);
  assert.match(brandCss(alice.id)!, /--brand-primary:#1f3a5f;.*--brand-font-heading:"Space Grotesk", system-ui/);
  assert.deepEqual(brandKit(alice.id)?.fonts, { heading: "Space Grotesk", body: "Inter" });
});

test("bad values are refused, in the owner's language", () => {
  const refuse = (input: Record<string, unknown>, re: RegExp) => assert.throws(() => saveBrandKit(alice.id, input), (e: unknown) => e instanceof BrandKitError && re.test(e.message));
  refuse({ ...good, colors: { ...good.colors, accent: "orange" } }, /#rrggbb/);
  refuse({ ...good, colors: { ...good.colors, text: "#eeeeee" } }, /not readable enough/);
  refuse({ ...good, fonts: { heading: "x;}body{display:none", body: "" } }, /font name/);
  refuse({ ...good, logo: "../../etc/passwd" }, /library/);
  assert.match(tr("fr", "Give each colour as #rrggbb."), /Donne chaque couleur/);
  for (const l of ["de", "es", "it", "pt", "zh", "ja", "ar", "hi"]) assert.notEqual(tr(l, "The logo must be a file of the library, such as brand/logo.svg."), "The logo must be a file of the library, such as brand/logo.svg.", l);
  assert.equal(brandKit(alice.id)?.colors.accent, "#d9822b", "a refused save changes nothing");
});

test("the kit can be removed", () => {
  assert.equal(clearBrandKit(alice.id), true);
  assert.equal(brandBlock(alice.id), null);
  assert.equal(clearBrandKit(alice.id), false);
});
