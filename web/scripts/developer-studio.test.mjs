import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEV_STARTERS, starterHtml, starterPath } from "../src/lib/devStarters.ts";
import { commandLines, COMMAND_TOOLS } from "../src/lib/devJournal.ts";

// Developer Studio (docs/cleanroom/16-bolt-developer-studio.md): starters (DV05), command journal (DV03), the studio's
// wiring to existing engines and honest reasons (DV10). Fictitious data only.
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const texts = { tagline: "Fait avec Ollobu.", strengths: "Qualité|Rapidité|Accompagnement", contact: "Contact", add: "Ajouter", cart: "Panier", total: "Total", metrics: "Visites|Commandes|Satisfaction", sample: "Chiffres d'exemple." };

test("starters: three one-file pages, escaped title, no external resource, deterministic", () => {
  assert.deepEqual([...DEV_STARTERS], ["showcase", "shop", "dashboard"]);
  for (const k of DEV_STARTERS) {
    const html = starterHtml(k, `Démo <b>"x"</b>`, texts, "fr");
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<html lang="fr">/);
    assert.ok(html.includes("Démo &lt;b&gt;&quot;x&quot;&lt;/b&gt;"), `${k}: the title is escaped`);
    assert.ok(!html.includes("<b>"), `${k}: no raw markup from the title`);
    assert.doesNotMatch(html, /\b(src|href)=["']?https?:/i, `${k}: nothing loaded from elsewhere`);
    assert.doesNotMatch(html, /margin-left|margin-right|padding-left|padding-right/, `${k}: logical CSS only`);
    assert.equal(html, starterHtml(k, `Démo <b>"x"</b>`, texts, "fr"));
  }
  assert.match(starterHtml("shop", "Boutique", texts), /data-price="12"/);
  assert.match(starterHtml("dashboard", "Suivi", texts), /role="img" aria-label="Chiffres d&#39;exemple\."/);
  assert.match(starterHtml("showcase", "Vitrine", texts), /Accompagnement/);
  assert.match(starterHtml("showcase", "  ", texts), /<title>Ollobu<\/title>/, "an empty title falls back");
});

test("starter file names: a slug at the library root, a suffix when taken, never a path", () => {
  assert.equal(starterPath("Ma Boutique d'été"), "ma-boutique-d-ete.html");
  assert.equal(starterPath("Ma Boutique d'été", 3), "ma-boutique-d-ete-3.html");
  assert.equal(starterPath("../../etc"), "etc.html");
  assert.equal(starterPath("***"), "projet.html");
});

test("command journal: shell and SSH commands only, oldest first, failures kept", () => {
  const e = (id, at, tool, status) => ({ id, at, tool, status, label: `cmd ${id}`, botId: "b", botName: "Demo", decision: "free", quote: "", reason: "", costUsd: 0, origin: "" });
  const lines = commandLines([e(3, 30, "shell", "failed"), e(2, 20, "web_fetch", "done"), e(1, 10, "ssh_exec", "done"), e(4, 30, "shell", "uncertain")]);
  assert.deepEqual(lines.map((l) => l.id), [1, 3, 4]);
  assert.deepEqual(lines.map((l) => l.status), ["done", "failed", "uncertain"]);
  assert.ok(COMMAND_TOOLS.has("shell") && COMMAND_TOOLS.has("ssh_exec"));
});

test("the studio reuses existing engines and says why anything is off", () => {
  const studio = read("../src/components/DeveloperStudio.tsx");
  const panels = read("../src/components/DeveloperStudioPanels.tsx");
  assert.match(studio, /\/bots\/\$\{enc\(botId\)\}\/developer`/, "server status of the tools");
  assert.match(studio, /terminal\.off\.\$\{status\.terminal\.off\}/, "the terminal's reason shows on its tile");
  assert.match(studio, /devStudio\.noComputer/);
  assert.match(studio, /devStudio\.noAgent/);
  for (const c of ["BotWorktrees", "BotSshComputers", "NativeTerminalPanel", "LibraryTab", "StudioLimits", "openCreation", "openBoard"]) assert.match(studio, new RegExp(c), c);
  assert.match(panels, /writeLibraryText\(botId, file, html, null\)/, "a starter never overwrites a file");
  assert.match(panels, /createCreation\(/);
  assert.match(panels, /saveCreationVersion\(/);
  assert.match(panels, /\/developer\/export\?path=/);
  assert.match(panels, /JobsList botId=\{botId\} withTerminal=\{false\}/, "the terminal is not shown twice");
  assert.match(panels, /devStudio\.previewOff/);
  assert.match(panels, /useStore\.getState\(\)\.user\?\.id !== account/, "the account is revalidated before creating");
  assert.doesNotMatch(studio + panels, /presentation only|no engine/i);
});

test("a reload or a shared link at ?view=developer opens the studio (not only Back/Forward)", () => {
  const route = read("../src/lib/useRoute.ts");
  assert.match(route, /studio: nativeViewFromAddress\(new URLSearchParams\(window\.location\.search\)\.get\("view"\)\)/, "the studio address is read before start-up tidies it");
  assert.match(route, /if \(!wanted && !INITIAL\?\.design && INITIAL\?\.studio && STUDIO_VIEWS\.has\(INITIAL\.studio\)/);
  assert.match(read("./check-responsive.mjs"), /"section=app&mock=xfield&view=developer"/, "the studio is in the responsive check");
});

test("an unexpected status body is no status (the studio never crashes on an older server)", async () => {
  const panels = read("../src/components/DeveloperStudioPanels.tsx");
  assert.match(panels, /export function asDeveloperStatus\(x: unknown\)/);
  assert.match(read("../src/components/DeveloperStudio.tsx"), /setStatus\(asDeveloperStatus\(s\)\)/);
});
