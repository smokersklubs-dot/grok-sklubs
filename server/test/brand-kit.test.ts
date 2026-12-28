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

const { users, sections } = await import("../src/store.js");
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


test("creative direction: only explicitly approved saved kit+brief in the exact account scope reaches companions", () => {
  const b = { audience: "Tea drinkers", objective: "Launch the collection", identity: "Original green logo", scene: "Natural daylight, no reference branding" };
  const draft = saveBrandKit(alice.id, {...good, creativeBrief:b});
  assert.equal(draft.briefApproved,false);
  assert.doesNotMatch(brandBlock(alice.id)!, /Tea drinkers/);
  assert.throws(()=>saveBrandKit(alice.id,{...good, creativeBrief:{...b, objective:"Different"},approveBrief:draft.briefRevision}), BrandKitError);
  const approved = saveBrandKit(alice.id,{...good,creativeBrief:b,approveBrief:draft.briefRevision});
  assert.equal(approved.briefApproved,true);
  assert.match(brandBlock(alice.id)!, /Tea drinkers/);
  const scope=sections.create(alice.id,"Creative project").id;
  assert.equal(brandBlock(alice.id,scope),null);
  const scoped=saveBrandKit(alice.id,{...good,creativeBrief:b},scope);
  assert.notEqual(scoped.briefRevision,approved.briefRevision);
  assert.throws(()=>saveBrandKit(alice.id,{...good,creativeBrief:b,approveBrief:approved.briefRevision},scope),BrandKitError);
  assert.doesNotMatch(brandBlock(alice.id,scope)!,/Tea drinkers/);
  assert.equal(saveBrandKit(alice.id,{...good,creativeBrief:b,approveBrief:scoped.briefRevision},scope).briefApproved,true);
  assert.match(brandBlock(alice.id)!, /scene references inform composition only/i);
  const bob = users.create("bob@example.test","Bob",hashPassword("bob-password-1"),"en");
  assert.equal(brandBlock(bob.id),null);
  const other = saveBrandKit(bob.id,{...good,creativeBrief:b});
  assert.notEqual(other.briefRevision,approved.briefRevision);
  assert.throws(()=>saveBrandKit(bob.id,{...good,creativeBrief:b,approveBrief:approved.briefRevision}),BrandKitError);
  assert.equal(saveBrandKit(alice.id,{...good}).briefApproved,true,"legacy unchanged save preserves approval");
  const changed=saveBrandKit(alice.id,{...good,name:"Other identity"});
  assert.equal(changed.briefApproved,false,"kit change invalidates approval");
  assert.doesNotMatch(brandBlock(alice.id)!, /Tea drinkers/);
  const next=saveBrandKit(alice.id,{...good,creativeBrief:b});
  assert.equal(next.briefApproved,false,"reverting a kit is not approval");
  assert.equal(saveBrandKit(alice.id,{...good,creativeBrief:b,approveBrief:next.briefRevision}).briefApproved,true);
  assert.equal(saveBrandKit(alice.id,{...good,creativeBrief:b,revokeBrief:next.briefRevision}).briefApproved,false);
  assert.throws(()=>saveBrandKit(alice.id,{...good,creativeBrief:{...b,scene:"x".repeat(501)}}),BrandKitError);
  assert.equal(saveBrandKit(alice.id,{...good,creativeBrief:null}).creativeBrief,undefined);
});
