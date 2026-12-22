import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// A server without the ssh, op, bw or git program, or without a browser, does not show the screens that need them
// (server programs.ts). What was saved earlier can still be removed. Fictitious data only.
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the bot's settings and the studio show SSH computers and worktrees only where the server offers them", () => {
  const settings = read("../src/components/BotSettings.tsx"), studio = read("../src/components/DeveloperStudio.tsx");
  assert.match(settings, /<BotMachineTools bot=\{bot\}>/);
  assert.doesNotMatch(settings, /<BotWorktrees|<BotSshComputers/, "never without asking the server");
  assert.match(studio, /shownOffers\(status\)/);
  assert.match(read("../src/components/BotMachineTools.tsx"), /shownOffers\(/);
});

test("live vaults and captures: shown only where they can work", () => {
  assert.match(read("../src/components/ExtensionsPanels.tsx"), /shownVaults\(/);
  assert.match(read("../src/components/PageVersions.tsx"), /<PageExports [^>]*capture=\{!!page\.capture\}/);
  assert.match(read("../src/components/PageExtras.tsx"), /\{capture && <button/);
});

test("unknown or missing: hidden; saved SSH keys and connected vaults stay removable", async () => {
  const { shownFreeKeys, shownOffers, shownVaults } = await import("../src/lib/serverOffers.ts");
  assert.deepEqual(shownOffers(null), { worktrees: false, ssh: "off" }, "nothing before the server answers");
  assert.deepEqual(shownOffers({ ssh: false, worktrees: false, sshComputers: 0 }), { worktrees: false, ssh: "off" });
  assert.deepEqual(shownOffers({ ssh: false, worktrees: false, sshComputers: 2 }), { worktrees: false, ssh: "remove" });
  assert.deepEqual(shownOffers({ ssh: true, worktrees: true, sshComputers: 0 }), { worktrees: true, ssh: "on" });
  const row = (provider, installed, connected) => ({ provider, installed, connected });
  assert.deepEqual(shownVaults([row("1password", false, false), row("bitwarden", false, true)]).map((p) => p.provider), ["bitwarden"]);
  assert.equal(shownVaults([row("1password", false, false), row("bitwarden", false, false)]).length, 0);
  assert.equal(shownVaults([row("1password", true, false), row("bitwarden", true, true)]).length, 2);
  // The free models card (FreeLLMAPI), off by default: a key saved while it was on can still be taken back.
  const keys = (available, ...connected) => ({ available, providers: connected.map((c) => ({ connected: c })) });
  assert.deepEqual([shownFreeKeys(null), shownFreeKeys(keys(false, false, false)), shownFreeKeys(keys(false, false, true)), shownFreeKeys(keys(true, false, false))], ["off", "off", "remove", "on"]);
  assert.match(read("../src/components/FreeLlmApiCard.tsx"), /shownFreeKeys\(status\)/);
});
