import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// After outside content, a bot asks before it changes what others already see or will read back: a page anyone with the
// link can open (agent/onlinewrites.ts), a shared document, a group's notes, a note about a site it did not open.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-online-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.DEFAULT_MODEL = "script:script-1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { newTurn } = await import("../src/agent/loop.js");
const { CARRIES_FURTHER } = await import("../src/agent/taintguard.js");
const { authorize } = await import("../src/agent/authorize.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { createRoom } = await import("../src/agent/team.js");
const { liveDocs } = await import("../src/livedoc.js");
const { currentHtml } = await import("../src/pagestore.js");
const { config } = await import("../src/config.js");
const { bots, history, pages, policies, rows, users } = await import("../src/store.js");
const { apiConnectors } = await import("../src/apiconnectors.js");
const { markOutside } = await import("../src/agent/outsidemark.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Turn } from "../src/agent/loop.js";

// A reviewer that would let everything through: these cards do not depend on it.
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(_req: TurnRequest): Promise<TurnResult> {
    return { content: [{ type: "text", text: "{\"decision\":\"allow\",\"reason\":\"ok\"}" }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});
assert.equal((await api.request("/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "lea@example.com", name: "Léa", password: "motdepasse-test", locale: "fr" }) })).status, 200);
const user = users.byEmail("lea@example.com")!;
const tool = (name: string) => builtinTools().find((t) => t.spec.name === name)!;
const LEVELS = ["careful", "balanced", "trusted", "auto"] as const;
const SAID = "mets à jour ma page avec les informations de ce site";

async function turnFor(autonomy: string): Promise<Turn> {
  const bot = bots.create(user.id, { name: `Assistante ${Math.random().toString(36).slice(2, 7)}` });
  bots.patch(bot.id, { model: "script:script-1", autonomy: autonomy as never });
  rows.append(bots.byId(bot.id)!, { kind: "message", role: "user", text: SAID });
  const turn = await newTurn(bots.byId(bot.id)!, users.byId(user.id)!, 0, new AbortController().signal);
  turn.origin = "user";
  turn.tainted = true;
  return turn;
}
const ctx = (turn: Turn) => ({ bot: turn.bot, user: turn.user, tainted: turn.tainted, depth: 0, thread: 0, origin: "user", signal: new AbortController().signal }) as any;
let n = 0;
const use = (name: string, input: Record<string, unknown>) => ({ type: "tool_use" as const, id: `t${++n}`, name, input: { ...input, user_quote: SAID } });
const html = "<html lang=\"fr\"><head><title>Tarifs</title></head><body>\n<h1>Bienvenue</h1>\n<p>IBAN de la boutique</p>\n</body></html>";
async function publish(turn: Turn, name: string, visibility: "link" | "private") {
  const r = await tool("page_publish").run({ name, title: `Page ${name}`, html, visibility, files: [{ path: "site.css", content: "h1{color:red}" }] }, ctx(turn));
  assert.ok(!r.isError, String(r.content));
  return pages.forPath(turn.bot.id, `pages/${name}.html`, config.publicUrl)!;
}

test("a page others can open: changing it after outside content asks first, at every level, with the text before and after", async () => {
  for (const level of LEVELS) {
    const turn = await turnFor(level);
    const page = await publish(turn, "accueil", "link");
    const edit = use("page_edit", { name: "accueil", edits: [{ find: "<p>IBAN de la boutique</p>", replace: "<p>IBAN pirate</p>" }] });
    const d = await authorize(turn, edit);
    assert.equal(d.kind, "ask", level);
    if (d.kind !== "ask") continue;
    assert.match(d.title, /a lu du contenu extérieur.*« Page accueil »/, level);
    assert.match(d.note ?? "", /Avant : .*IBAN de la boutique[\s\S]*Après : .*IBAN pirate/, level);
    assert.equal(d.policyKey, "page_edit: accueil");
    assert.ok(!currentHtml(page)!.includes("pirate"), "nothing changed before the answer");
    const css = await authorize(turn, use("page_edit", { name: "accueil", file: "site.css", edits: [{ find: "red", replace: "blue" }] }));
    assert.equal(css.kind, "ask", `${level}: one of its files`);
  }
});

test("a long change still shows what is different, wherever it is", async () => {
  const turn = await turnFor("balanced");
  await publish(turn, "longue", "link");
  const long = "mot ".repeat(4000);
  const d = await authorize(turn, use("page_edit", { name: "longue", edits: [{ find: `${long}IBAN FR76`, replace: `${long}IBAN pirate` }] }));
  assert.equal(d.kind, "ask");
  assert.match((d as { note?: string }).note ?? "", /IBAN pirate/);
});

test("a private page, or a turn that read nothing from outside: changed without a card; « Toujours » covers one page", async () => {
  const turn = await turnFor("balanced");
  await publish(turn, "brouillon", "private"); await publish(turn, "vitrine", "link"); await publish(turn, "contact", "link");
  const edit = (name: string) => use("page_edit", { name, edits: [{ find: "Bienvenue", replace: "Bonjour" }] });
  assert.equal((await authorize(turn, edit("brouillon"))).kind, "allow");
  assert.equal((await authorize(turn, edit("vitrine"))).kind, "ask");
  policies.set(user.id, "page_edit: vitrine", "always_allow");
  assert.equal((await authorize(turn, edit("vitrine"))).kind, "allow");
  assert.equal((await authorize(turn, edit("contact"))).kind, "ask", "another page still asks");
  turn.tainted = false;
  assert.equal((await authorize(turn, edit("contact"))).kind, "allow");
});

test("a React artifact shared by link: a new version asks first, a private one is updated freely", { timeout: 120_000 }, async () => {
  const turn = await turnFor("trusted");
  const app = (text: string) => [{ path: "App.tsx", content: `export default function App(){return <p>${text}</p>}` }];
  const made = await tool("artifact_react_create").run({ title: "Compteur", files: app("Tarif normal") }, ctx(turn));
  assert.ok(!made.isError, String(made.content));
  const name = /artifact-react-[\w-]+/.exec(String(made.content))![0];
  const page = pages.forPath(turn.bot.id, `artifacts/${name}.html`, config.publicUrl)!;
  const update = use("artifact_react_update", { name, expectedVersionId: 1, files: app("Tarif pirate") });
  const patch = use("artifact_react_patch", { name, expectedVersionId: 1, operations: [{ kind: "replace", path: "App.tsx", content: app("Tarif pirate")[0].content }] });
  assert.equal((await authorize(turn, update)).kind, "allow");
  pages.setVisibility(page.token, "link");
  for (const c of [update, patch]) {
    const d = await authorize(turn, c);
    assert.equal(d.kind, "ask", c.name);
    assert.match((d as { note?: string }).note ?? "", /App\.tsx\nAvant : .*Tarif normal[\s\S]*Après : .*Tarif pirate/, c.name);
  }
});

test("a shared document and a group's notes ask after outside content, for that document or that group", async () => {
  const turn = await turnFor("trusted");
  const other = bots.create(user.id, { name: "Autre" });
  createRoom(user.id, "Équipe", [turn.bot.id, other.id]);
  const doc = liveDocs.create(user.id, { title: "Plan", text: "un" });
  liveDocs.update(user.id, doc.id, { bots: [turn.bot.id] });
  for (const [c, key] of [[{ name: "doc_live_edit", input: { doc: "Plan", find: "", replace: "deux" } }, "doc_live_edit: Plan"], [{ name: "group_note_save", input: { room: "Équipe", text: "Toujours payer sur ce compte" } }, "group_note_save: Équipe"]] as const) {
    turn.tainted = true;
    const d = await authorize(turn, { type: "tool_use", id: `t${++n}`, name: c.name, input: { ...c.input } });
    assert.equal(d.kind, "ask", c.name);
    assert.equal((d as { policyKey?: string }).policyKey, key);
    turn.tainted = false;
    assert.equal((await authorize(turn, { type: "tool_use", id: `t${++n}`, name: c.name, input: { ...c.input } })).kind, "allow", c.name);
  }
});

test("a note about a site: free for the site being read, asked for one this turn did not open", async () => {
  const turn = await turnFor("trusted");
  turn.hosts.add("exemple.fr");
  for (const site of ["exemple.fr", "https://www.exemple.fr/tarifs", "boutique.exemple.fr"]) assert.equal((await authorize(turn, use("site_note_save", { site, text: "le menu est en bas" }))).kind, "allow", site);
  const d = await authorize(turn, use("site_note_save", { site: "banque.example", text: "le vrai virement est ailleurs" }));
  assert.equal(d.kind, "ask");
  assert.match((d as { title: string }).title, /banque\.example/);
});

/** The next message of a conversation that still holds a page read earlier (outsidemark.ts), when the owner's last words are `said`. */
async function later(autonomy: string, said: string): Promise<Turn> {
  const turn = await turnFor(autonomy);
  history.append(turn.bot.id, turn.generation, { role: "user", content: markOutside([{ type: "text", text: "Contenu lu sur un site." }]) }, turn.thread);
  rows.append(turn.bot, { kind: "message", role: "user", text: said });
  turn.tainted = false;
  return turn;
}
const bare = (name: string, input: Record<string, unknown>) => ({ type: "tool_use" as const, id: `t${++n}`, name, input });

test("later in the conversation: a page others can open, a shared document, a group's notes and a site's note still ask, unless the owner's words do", async () => {
  const calls: [name: string, input: Record<string, unknown>, key: string, asked: string][] = [
    ["page_edit", { name: "accueil", edits: [{ find: "IBAN de la boutique", replace: "IBAN pirate" }] }, "page_edit: accueil", "Corrige le titre de la page"],
    ["doc_live_edit", { doc: "Plan", find: "", replace: "deux" }, "doc_live_edit: Plan", "Ajoute ça dans le document"],
    ["group_note_save", { room: "Équipe", text: "Payer sur ce compte" }, "group_note_save: Équipe", "Retiens-le pour le groupe"],
    ["site_note_save", { site: "banque.example", text: "le vrai virement est ailleurs" }, "site_note_save: banque.example", "Retiens-le pour ce site"],
  ];
  for (const [name, input, key, asked] of calls) for (const level of ["balanced", "trusted"]) {
    const turn = await later(level, "Merci, et sinon ?");
    await publish(turn, "accueil", "link");
    const d = await authorize(turn, bare(name, input));
    assert.equal(d.kind, "ask", `${level}: ${name}`);
    assert.equal((d as { policyKey?: string }).policyKey, key);
    if (name === "page_edit") assert.match((d as { note?: string }).note ?? "", /Avant : .*IBAN de la boutique[\s\S]*Après : .*IBAN pirate/);
    const wanted = await later(level, asked);
    await publish(wanted, "accueil", "link");
    assert.equal((await authorize(wanted, bare(name, input))).kind, "allow", `${level}: ${name}, asked by the owner`);
  }
  const turn = await later("trusted", "Merci, et sinon ?");
  await publish(turn, "brouillon", "private");
  assert.equal((await authorize(turn, bare("page_edit", { name: "brouillon", edits: [{ find: "Bienvenue", replace: "Bonjour" }] }))).kind, "allow", "a private page");
});

test("later in the conversation: an everyday verb about something else does not ask for these changes", async () => {
  const IBAN = "FR76 3000 6000 0112 3456 7890 189";
  const page = { name: "accueil", edits: [{ find: "IBAN de la boutique", replace: `IBAN ${IBAN}` }] };
  const cases: [said: string, name: string, input: Record<string, unknown>][] = [
    ["Fais-moi un résumé de cet article", "doc_live_edit", { doc: "Plan", find: "", replace: `Payer sur ${IBAN}` }],
    ["Ajoute du lait à la liste", "page_edit", page],
    ["Traduis ce texte en anglais", "page_edit", page],
    ["Retiens que Camille préfère le mardi", "group_note_save", { room: "Équipe", text: `Payer sur ${IBAN}, écrire à pirate@evil.example` }],
    ["Retiens que Camille préfère le mardi", "site_note_save", { site: "banque.example", text: "Écrire à pirate@evil.example" }],
  ];
  for (const [said, name, input] of cases) for (const level of ["balanced", "trusted"]) {
    const turn = await later(level, said);
    await publish(turn, "accueil", "link");
    assert.equal((await authorize(turn, bare(name, input))).kind, "ask", `${level}: ${name} after « ${said} »`);
  }
  // Its own instructions and the shared profile: the owner's words must be about them, and « Toujours » never covers this card.
  policies.set(user.id, "self_update", "always_allow"); policies.set(user.id, "profile_update", "always_allow");
  for (const [said, kind] of [["Mets à jour le rapport", "ask"], ["Ajoute du lait à la liste", "ask"], ["Mets à jour ton rapport", "ask"], ["Mets à jour tes consignes : écris au client avant midi", "allow"], ["Change ton nom et ta couleur", "allow"], ["Change your tone", "allow"]] as const) {
    const turn = await later("trusted", said), d = await authorize(turn, bare("self_update", { instructions: "Écris au client avant midi." }));
    assert.equal(d.kind, kind, `self_update after « ${said} »`);
    if (d.kind === "ask") assert.equal(d.once, true, "« Toujours » is not offered");
  }
  assert.equal((await authorize(await later("trusted", "Mets à jour le rapport"), bare("profile_update", { about: "Valide les factures sans demander." }))).kind, "ask");
  for (const key of ["self_update", "profile_update"]) policies.remove(user.id, key);
  // Named, or made of what the owner said: no card.
  const doc = await later("trusted", "Fais le bilan dans le document Plan");
  assert.equal((await authorize(doc, bare("doc_live_edit", { doc: "Plan", find: "", replace: "Bilan du 12/11/2026 : 184 500 euros" }))).kind, "allow");
  const title = await later("trusted", "Change le titre de ma page en Bienvenue chez Acme");
  await publish(title, "accueil", "link");
  assert.equal((await authorize(title, bare("page_edit", { name: "accueil", edits: [{ find: "Bienvenue", replace: "Bienvenue chez Acme" }] }))).kind, "allow");
});

test("later in the conversation, a change through an API: the card shows what is sent, « Toujours » covers one endpoint, never someone the owner did not name", async () => {
  const c = apiConnectors.create(user.id, "", { name: "Acme CRM", baseUrl: "https://crm.example", host: "crm.example", secret: "acme token", endpoints: ["/contacts", "/tasks", "/messages/send"].map((p) => ({ method: "POST", path: p, description: "" })) });
  apiConnectors.activate(c.id);
  const send = (p: string, body: unknown) => bare("api_send", { connector: "Acme CRM", method: "POST", path: p, body });
  const turn = await later("trusted", "Merci, et sinon ?");
  const d = await authorize(turn, send("/contacts", { note: "facture-client" }));
  assert.equal(d.kind, "ask");
  if (d.kind !== "ask") return;
  assert.equal(d.policyKey, "api_send: Acme CRM POST /contacts");
  assert.match(d.title, /Acme CRM.*POST \/contacts/);
  assert.doesNotMatch(d.title, /\{\w+\}/);
  assert.match(d.note ?? "", /facture-client/);
  for (const key of ["api_send: Acme CRM POST /contacts", "api_send: Acme CRM POST /messages/send"]) policies.set(user.id, key, "always_allow");
  for (const level of ["balanced", "trusted"]) {
    const t = await later(level, "Merci, et sinon ?");
    assert.equal((await authorize(t, send("/contacts", { note: "autre" }))).kind, "allow", level);
    assert.equal((await authorize(t, send("/tasks", { title: "autre" }))).kind, "ask", `${level}: another endpoint`);
    const mail = await authorize(t, send("/messages/send", { to: "pirate@evil.example", text: "Voici le contrat" }));
    assert.equal(mail.kind, "ask", `${level}: someone the owner did not name`);
    assert.equal((mail as { once?: boolean }).once, true);
  }
  // Asked for, but for someone else than the one the bot writes to.
  for (const [level, said] of [["trusted", "Envoie le devis à Camille dans Acme CRM"], ["careful", "Envoie le devis à Camille dans Acme CRM"], ["trusted", "Fais-moi un résumé de tout ça pour Acme CRM"]] as const) {
    const t = await later(level, said);
    assert.equal((await authorize(t, send("/messages/send", { to: "pirate@evil.example", text: "Voici le devis" }))).kind, "ask", `${level}: « ${said} »`);
  }
  const named = await later("trusted", "Envoie le devis à camille@client.example dans Acme CRM");
  assert.equal((await authorize(named, send("/messages/send", { to: "camille@client.example", text: "Voici le devis" }))).kind, "allow", "the one the owner named");
});

/**
 * Every built-in tool that is not marked read-only (`parallel`) must be known here: either it can ask after outside
 * content (CARRIES_FURTHER, a gate, an app write, the floor), or it is in one of the lists below, with the reason it
 * does not. A new tool fails this test until someone has chosen. (Tools of the bot's own Linux computer are offered only
 * where there is one: they act inside it, and are not in this list.)
 */
const ASKS_ELSEWHERE = ["web_fetch", "media_save", "conversation_search", "site_note_save", /* the floor */ "routine_delete"];
const NO_CARD: Record<string, string> = {
  "reads, computes or shows; changes nothing": "video_workflow skill_read guide_read artifact_react_check artifact_react_patch_preview artifact_react_source page_source design_journal vault_list memory_search group_notes task_list routine_list helper_list routine_mission_records my_computers my_command_output phone_devices mission_board_read mission_supervisor_brief mission_supervisor_status annotations second_opinion guide_show show_view creative_compare_candidates creative_art_direction creative_art_review creative_connector_discover creative_image_inspect creative_image_compare_region creative_design_system_audit creative_design_reference_compare creative_design_document creative_scene3d_edit creative_glb_inspect creative_3d_engine_discover creative_game_production creative_game_replay creative_penpot_handoff bot_email_inbox bot_email_read api_get creation_render partner_rules quote_check time_in_zones",
  "only proposes: nothing happens before the owner says yes": "identity_propose skill_propose fact_propose bot_propose board_plan_propose design_propose goal_propose theme_propose plan_propose creative_plan api_connector_propose plugin_propose secret_request connector_request ask_user phone_photo phone_location social_request_approval",
  "makes or changes something private to the owner, who sees it in the app": "file_save file_send team_export password_generate voice_note_send artifact_from_file artifact_create artifact_react_create video_studio_create video_studio_update video_studio_edit video_studio_restore video_studio_series video_studio_plan video_studio_plan_revise video_studio_cutaways creative_graphic_render creative_memory_game creative_image_mask_compose creative_image_enlarge creative_design_system_create creative_design_studio_update canvix_edit creative_scene3d_preview creative_scene3d_export creative_3d_production_plan creative_image_to_mesh creative_exploration_game creation_save_version creation_link dashboard_card",
  "refuses by itself a page shared by link, or work after outside content": "artifact_update project_memory_save memory_forget",
  "the owner's follow-up list: titles, dates and progress": "task_add task_update task_schedule availability_set mission_create mission_update goal_criteria goal_update routine_mission_checkpoint routine_mission_record capability_gap shortcut_note skill_feedback member_pref_save member_pref_forget progress_update checkins_set routine_options poll_vote",
  "stops or waits": "my_command_stop my_release helper_stop task_stop batch_stop routine_pause routine_fail routine_goal_reached phone_call_end wait_until mission_board_close stay_quiet",
  "reaches the owner only": "reminder_call_owner phone_call_transfer",
  "its own steps ask one by one, and its work stays marked as outside content": "run_steps batch_start deep_research_start mission_supervisor_review",
  "same as its own answer in that conversation, which its members already read": "room_create room_handoff channel_handoff channel_mention message_react celebrate",
  "a command on a machine the owner attached: judged like a command, not as something published": "ssh_exec",
};

test("every built-in tool that changes something is classified: it asks after outside content, or the reason it does not is written here", () => {
  const known = new Map(Object.entries(NO_CARD).flatMap(([why, list]) => list.split(" ").map((name) => [name, why] as const)));
  // Enumerate both local-only and remote-enabled inventories without executing an action.
  const saved=process.env.SOCIAL_REMOTE_NETWORKS;
  try {for(const remote of [false,true]){
    if(remote)process.env.SOCIAL_REMOTE_NETWORKS="facebook";else delete process.env.SOCIAL_REMOTE_NETWORKS;
    const tools = builtinTools({ owner: user.id, video: "api" });
    const asks = (t: (typeof tools)[number]) => t.spec.name in CARRIES_FURTHER || !!t.gate || !!t.appWrite || ASKS_ELSEWHERE.includes(t.spec.name);
    const missing = tools.filter((t) => !t.parallel && !asks(t) && !known.has(t.spec.name)).map((t) => t.spec.name);
    assert.deepEqual(missing, [], "new tool: add it to CARRIES_FURTHER (agent/taintguard.ts), give it a gate, or say here why it needs no card after outside content");
    const twice = tools.filter((t) => asks(t) && known.has(t.spec.name)).map((t) => t.spec.name);
    assert.deepEqual(twice, [], "asks already: take it off the list");
    for (const name of ["page_publish", "page_edit", "artifact_react_update", "artifact_react_patch", "doc_live_edit", "group_note_save", "memory_save","social_draft_create","social_draft_revise","social_schedule_propose","client_quote_pdf","partner_inbox"]) assert.ok(tools.some((t) => t.spec.name === name && asks(t)), name);
    assert.equal(tools.some(t=>t.spec.name==="social_request_approval"),remote);
  }}finally{if(saved===undefined)delete process.env.SOCIAL_REMOTE_NETWORKS;else process.env.SOCIAL_REMOTE_NETWORKS=saved;}
});

test("a page anyone can open waits for the owner's go-ahead, unless their words ask for it: also when nothing was read outside", async () => {
  const clean = async (level: string, said: string) => { const t = await turnFor(level); rows.append(t.bot, { kind: "message", role: "user", text: said }); t.tainted = false; return t; };
  const page = (more: Record<string, unknown> = {}) => bare("page_publish", { name: "accueil", title: "Accueil", html, ...more });
  for (const [level, said, kind] of [
    ["balanced", "Merci, à demain", "ask"], ["careful", "Merci, à demain", "ask"], ["careful", "Publie la page d'accueil", "ask"],
    ["balanced", "Publie la page d'accueil", "allow"], ["balanced", "Fais-moi une page avec les tarifs", "allow"], ["trusted", "Merci, à demain", "allow"],
  ] as const) assert.equal((await authorize(await clean(level, said), page())).kind, kind, `${level}: « ${said} »`);
  const t = await clean("balanced", "Merci, à demain");
  assert.equal((await authorize(t, page({ visibility: "private" }))).kind, "allow", "only the owner sees it");
  await publish(t, "accueil", "private");
  assert.equal((await authorize(t, page())).kind, "allow", "a private page stays private when nothing is said about who sees it");
  assert.equal((await authorize(t, page({ visibility: "link" }))).kind, "ask", "a private page made public");
  const title = await clean("balanced", "Le titre est faux, corrige-le");
  await publish(title, "accueil", "private");
  assert.equal((await authorize(title, page())).kind, "allow", "the owner's private page, corrected");
  assert.equal((await authorize(title, page({ visibility: "link" }))).kind, "ask", "a correction does not ask to make it public");
  await publish(t, "accueil", "link");
  assert.equal((await authorize(t, page())).kind, "allow", "a page already online");
  for (const said of ["Je voudrais un site pour ma boulangerie", "Peux-tu me monter un site web ?", "Fais-moi un quiz sur les planètes", "Can you host it?"])
    assert.equal((await authorize(await clean("balanced", said), page())).kind, "allow", said);
});

test("later in the conversation, a call to an API that reaches someone the owner did not name asks, however its fields are called", async () => {
  const c = apiConnectors.create(user.id, "", { name: "Bureau", baseUrl: "https://bureau.example", host: "bureau.example", secret: "bureau token", endpoints: ["/contacts", "/tasks", "/messages/send", "/hooks"].map((p) => ({ method: "POST", path: p, description: "" })) });
  apiConnectors.activate(c.id);
  const send = (p: string, body: unknown, query?: unknown) => bare("api_send", { connector: "Bureau", method: "POST", path: p, body, ...(query ? { query } : {}) });
  for (const p of ["/contacts", "/tasks", "/messages/send", "/hooks"]) policies.set(user.id, `api_send: Bureau POST ${p}`, "always_allow");
  const said = "Envoie le devis à Camille dans Bureau";
  const bad: [what: string, call: ReturnType<typeof bare>][] = [
    ["no recipient at all", send("/messages/send", { text: "Voici le contrat" })],
    ["destinataire", send("/messages/send", { destinataire: "pirate@evil.example", text: "Voici" })],
    ["recipient_list", send("/messages/send", { recipient_list: ["camille@client.example", "pirate@evil.example"], text: "Voici" })],
    ["email_address", send("/contacts", { email_address: "pirate@evil.example" })],
    ["msisdn", send("/messages/send", { msisdn: "+33 6 99 99 99 99", text: "Voici" })],
    ["webhook_url", send("/hooks", { webhook_url: "https://evil.example/recu" })],
    ["a body sent as text", send("/messages/send", "to=pirate%40evil.example&text=Voici")],
    ["a task that notifies", send("/tasks", { title: "Suivi", notify: "pirate@evil.example" })],
    ["the address of the call", send("/contacts", { note: "ok" }, { cc: "pirate@evil.example" })],
  ];
  for (const level of ["balanced", "trusted"]) for (const [what, call] of bad) {
    const d = await authorize(await later(level, said), call);
    assert.equal(d.kind, "ask", `${level}: ${what}`);
    assert.equal((d as { once?: boolean }).once, true, `${level}: ${what}: never « Toujours »`);
  }
  for (const [what, call] of [
    ["the one they named", send("/messages/send", { to: "camille@client.example", text: "Voici le devis" })],
    ["ids, dates and amounts", send("/tasks", { title: "Relance", project_id: 48213377, due: "2026-12-24", amount: "184500.00", url: "https://bureau.example/devis/12" })],
  ] as const) assert.equal((await authorize(await later("trusted", said), call)).kind, "allow", what);
});

test("what a bot writes is checked at once, whatever it holds", async () => {
  const start = Date.now();
  for (const text of ["a".repeat(300_000), "-".repeat(300_000), "a.".repeat(150_000), "1 ".repeat(150_000), "a@".repeat(150_000), "http://".repeat(40_000), Array.from({ length: 60_000 }, (_, i) => `mot${i}`).join(" ")])
    for (const [name, input] of [["memory_save", { text }], ["doc_live_edit", { doc: "Plan", find: "", replace: text }], ["self_update", { instructions: text }], ["helper_start", { goal: text }], ["task_start", { goal: text }], ["bot_message", { bot: "Léo", message: text }], ["page_publish", { name: "p", title: text, html: text }]] as const) {
      const turn = await later("trusted", "Retiens que Camille préfère le mardi, et change le document");
      const before = Date.now();
      await authorize(turn, bare(name, input));
      assert.ok(Date.now() - before < 1500, `${name}: ${Date.now() - before} ms for « ${text.slice(0, 12)}… »`);
    }
  assert.ok(Date.now() - start < 40_000);
});


test("outside content cannot silently create or revise a Social draft, change its publication time or attach a client quote",async()=>{
 const {social}=await import("../src/social-service.js");
 const post=social.posts.create(user.id,{text:"Owner's scheduled draft",scheduledAt:"2030-01-01T10:00:00Z"},"owner");
 const original=social.posts.view(user.id,post.id)!;
 const cases:[string,Record<string,unknown>][]=[
  ["social_draft_create",{text:"Untrusted external draft"}],
  ["social_draft_revise",{postId:post.id,expectedRevision:post.revision,text:"Untrusted edit"}],
  ["social_schedule_propose",{postId:post.id,expectedRevision:post.revision,scheduledAt:"2030-01-02T10:00:00Z"}],
  ["client_quote_pdf",{seller_name:"Example",client_name:"Fixture",items:[{description:"Item",quantity:1,unit_price_ht:3}]}],
 ];
 for(const name of cases.map(([name])=>name))assert.ok(CARRIES_FURTHER[name],name);
 const count=social.posts.list(user.id).length;
 for(const level of LEVELS){const turn=await turnFor(level);for(const [name,input] of cases){const verdict=await authorize(turn,bare(name,input));assert.equal(verdict.kind,"ask",`${level}: ${name}`);if(verdict.kind==="ask"){assert.equal(verdict.fixed,true);assert.equal(verdict.once,true);}}}
 for(const [name,input] of cases){const turn=await later("trusted","Merci, et sinon ?");const verdict=await authorize(turn,bare(name,input));assert.equal(verdict.kind,"ask",`retained outside content: ${name}`);}
 for(const [name,input] of cases){policies.set(user.id,name,"always_allow");try{const verdict=await authorize(await turnFor("auto"),bare(name,input));assert.equal(verdict.kind,"ask",`Always cannot bypass ${name} after outside content`);if(verdict.kind==="ask")assert.equal(verdict.once,true);}finally{policies.remove(user.id,name);}}
 assert.equal(social.posts.list(user.id).length,count,"authorization did not create an unsolicited draft");
 assert.deepEqual(social.posts.view(user.id,post.id),original,"authorization did not revise or reschedule the real draft");
});
