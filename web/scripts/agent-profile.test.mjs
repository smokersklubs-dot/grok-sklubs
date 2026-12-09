// Lot C, an agent's profile (src/lib/agentProfile.ts, src/components/AgentProfile*.tsx): the sections kept apart (each
// saves only its own fields, so a model change never alters the identity), the operational state never taken from the
// companion's mood, the capabilities of the agent in the contract's words with their action (lot D: computed by the
// server, server/src/clientshared/capabilities.ts agentCapabilities), the night shift, the
// stable address `?view=agents&agent=<id>`, the big companion only on the profile, and the texts in every language.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { identityOf, nightFor, OPERATIONAL, operationalState, PROFILE_SECTIONS, SECTION_FIELDS, sectionPatch } from "../src/lib/agentProfile.ts";
import { agentCapabilities, memberAgentCapabilities } from "../../server/src/clientshared/capabilities.ts";
import { NOTHING_OPEN, searchFor, workFromSearch } from "../src/lib/destinations.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const bot = (extra = {}) => ({
  id: "b1", kind: "agent", name: "Juno", label: "Cheffe d'orchestre", description: "", instructions: "Sois brève.", shape: "blob", color: "corail",
  character: { type: "companion", companion: "boule-corail" }, model: "claude-code:sonnet", effort: "medium", autonomy: "balanced",
  disabledTools: [], computerMode: "own", telegram: null, pause: null, ...extra,
});

test("the model change never alters the identity: the Cerveau section sends only its own fields", () => {
  const b = bot();
  // A draft holding a typed name AND a new model: saving Cerveau sends the model only.
  const draft = { name: "Someone else", label: "Other role", character: { type: "companion", companion: "etoile-violet" }, model: "openrouter:google/gemini-2.5-flash" };
  const patch = sectionPatch("brain", draft, b);
  assert.deepEqual(patch, { model: "openrouter:google/gemini-2.5-flash" });
  const after = { ...b, ...patch };
  assert.deepEqual(identityOf(after), identityOf(b), "name, role, companion unchanged");
  for (const k of SECTION_FIELDS.identity) assert.equal(SECTION_FIELDS.brain.includes(k), false, `${k} is not a brain field`);
});

test("each section sends only what changed among its fields (trimmed), nothing when nothing changed", () => {
  const b = bot();
  assert.deepEqual(sectionPatch("identity", { name: " Juno 2 ", label: b.label, model: "x:y" }, b), { name: "Juno 2" });
  assert.deepEqual(sectionPatch("identity", { character: { ...b.character } }, b), {}, "the same look, compared by value");
  assert.deepEqual(sectionPatch("identity", { character: { ...b.character, companion: "etoile-violet" } }, b), { character: { type: "companion", companion: "etoile-violet" } });
  assert.deepEqual(sectionPatch("limits", { autonomy: "careful", name: "X" }, b), { autonomy: "careful" });
  assert.deepEqual(sectionPatch("brain", { model: b.model }, b), {});
});

test("the operational state comes from the work (card, pause, waiting, running), never from the companion's mood", () => {
  assert.equal(operationalState({ cardState: "error" }), "error");
  assert.equal(operationalState({ pause: { by: "bot" }, live: { running: true, awaiting: null } }), "paused");
  assert.equal(operationalState({ live: { running: true, awaiting: { reason: "approval", since: 1 } } }), "waiting");
  assert.equal(operationalState({ live: { running: true, awaiting: null } }), "working");
  assert.equal(operationalState({}), "idle");
  for (const [s, v] of Object.entries(OPERATIONAL)) assert.ok(v.icon && v.tone, `${s}: a word (command.state), an icon and a tone`);
  const src = read("../src/components/AgentProfile.tsx");
  assert.match(src, /operationalState\(/);
  assert.doesNotMatch(src, /mood[=:(]/, "the profile never reads the companion's mood for the state");
});

test("the agent's capabilities in the contract's words, each with the action that fixes it (lot D: the server's rules)", () => {
  const account = [
    { id: "models", state: "available", reason: "ready", action: { kind: "settings", section: "models" } },
    { id: "computer", state: "available", reason: "computerReady", action: null },
    { id: "telephony", state: "available", reason: "telephonyReady", action: null },
    { id: "images", state: "available", reason: "imagesOn", action: null },
    { id: "video", state: "needs_setup", reason: "videoOff", action: { kind: "connectors" } },
    { id: "voice", state: "available", reason: "voiceServer", action: null },
  ];
  const facts = (extra = {}) => ({ model: "claude-code:sonnet", models: ["claude-code:sonnet"], computerMode: "own", disabledTools: [], families: 15, telephony: { connected: true, number: "+33 1 23 45 67 89" },
    channels: { telegram: "juno_bot", slack: false, discord: { connected: false, online: false }, email: false }, tools: [], apps: [], ...extra });
  const rows = agentCapabilities(account, facts({ disabledTools: ["video", "images"] }));
  const by = (list, id) => list.find((c) => c.id === id);
  assert.deepEqual(["models", "computer", "tools", "telephony", "channel:telegram"].map((id) => by(rows, id).state), ["available", "available", "available", "available", "available"]);
  assert.deepEqual(by(rows, "tools").params, { n: 13, total: 15 });
  assert.equal(by(rows, "telephony").params.number, "+33 1 23 45 67 89");
  assert.deepEqual([by(rows, "images").state, by(rows, "images").reason], ["not_allowed", "agentFamilyOff"]);
  assert.deepEqual(by(rows, "channel:slack").action, { kind: "agentSettings", tab: "channels" });
  const none = agentCapabilities([{ id: "computer", state: "needs_setup", reason: "computerNone", action: null }], facts({ models: null, telephony: { connected: false, number: null } }));
  assert.equal(by(none, "models").state, "temporarily_unavailable", "not known is never « available »");
  assert.deepEqual([by(none, "telephony").state, by(none, "telephony").reason], ["needs_setup", "agentTelConnect"]);
  assert.equal(by(agentCapabilities(account, facts({ telephony: { connected: true, number: null } })), "telephony").reason, "agentTelAssign");
  assert.equal(by(agentCapabilities(account, facts({ model: "gone:model" })), "models").reason, "agentModelMissing");
  const member = memberAgentCapabilities(rows);
  assert.deepEqual([by(member, "telephony").state, by(member, "telephony").reason], ["not_allowed", "sharedHidden"]);
  assert.equal(member.every((c) => c.action === null), true, "nothing to do on someone else's agent");
  // The profile reads the server's projection: no capability is computed in the browser any more.
  assert.doesNotMatch(read("../src/components/AgentProfileSections.tsx"), /api<[^>]*>\("GET", "\/telephony"\)/);
  assert.match(read("../src/components/AgentProfileSections.tsx"), /useAgentCapabilities\(bot\.id\)/);
});

test("the night shift holds this agent's heavy work when it is on and the agent is chosen (none chosen: the whole team)", () => {
  const n = { enabled: true, heavy: true, botIds: [], start: "22:00", end: "07:00" };
  assert.deepEqual(nightFor("b1", n), { on: true, heavy: true, window: "22:00–07:00" });
  assert.equal(nightFor("b1", { ...n, botIds: ["b2"] }).heavy, false);
  assert.equal(nightFor("b1", { ...n, enabled: false }).on, false);
  assert.equal(nightFor("b1", null), null);
});

test("the profile's stable address: ?view=agents&agent=<id>, kept by a reload, dropped elsewhere", () => {
  assert.equal(searchFor("agents", "", null, { ...NOTHING_OPEN, agent: "b1" }), "?view=agents&agent=b1");
  assert.equal(searchFor("missions", "?agent=b1", null, { ...NOTHING_OPEN, agent: "b1" }), "?view=missions");
  assert.equal(workFromSearch("?view=agents&agent=b1").agent, "b1");
  assert.equal(workFromSearch("?view=agents&agent=../x").agent, null);
});

test("the sections are separate, the big companion is on the profile only, BotSettings stays reachable", () => {
  assert.deepEqual([...PROFILE_SECTIONS], ["identity", "voice", "brain", "capabilities", "limits", "activity", "memory"]);
  const profile = read("../src/components/AgentProfile.tsx");
  assert.match(profile, /BotAvatar bot=\{bot\} size=\{96\}/, "the large image on the profile header");
  assert.match(profile, /openBotSettings\(bot\.id\)/, "« Réglages avancés »");
  const card = read("../src/components/TeamCards.tsx");
  assert.match(card, /<details className="team-card-details">/, "« Détails » folds the consumption and the capabilities, as on the owner's mockup (X-Field)");
  assert.match(card, /openAgent\(c\.botId\)/);
  assert.match(card, /BotAvatar bot=\{avatar\} size=\{78\} interactive/, "the companion big and alive on the card (X-Field mockup), the profile keeps the largest");
  const sections = read("../src/components/AgentProfileSections.tsx");
  for (const reuse of ["CompanionPicker", "BotVoicePicker", "BrainPicker", "BotFallbacks", "SubscriptionBadge", "BotCapsField", "BotSpendField"]) assert.match(sections, new RegExp(`<${reuse}\\b`), reuse);
  assert.match(sections, /s\.save\(\{ model \}\)/, "Cerveau saves the model alone");
});

test("every new text exists in the ten dictionaries; Arabic has its plural forms", () => {
  const keys = [...new Set([...read("../src/components/AgentProfileSections.tsx").matchAll(/"(agentp\.[a-zA-Z.]+)"/g)].map((m) => m[1]))];
  for (const s of PROFILE_SECTIONS) keys.push(`agentp.section.${s}`);
  for (const lang of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const dict = read(`../src/i18n/${lang}.ts`);
    for (const k of keys) assert.match(dict, new RegExp(`"${k.replace(/\./g, "\\.")}": "`), `${lang} ${k}`);
  }
  const ar = read("../src/i18n/ar.ts");
  for (const f of ["one", "two", "few", "many", "other"]) assert.match(ar, new RegExp(`"atelier\\.sameLines_${f}": "`));
});
