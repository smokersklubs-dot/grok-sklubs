// F18 and F11 of the studio (docs/STUDIO-VIDEO.md): a brief or a document becomes a checked plan and a first draft on
// the ordinary timeline; the owner reviews storyboard cards and approves the plan; nothing paid happens before.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-studio-plan-"));
process.env.SESSION_SECRET = "plan-tests-local-secret-000000000";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
delete process.env.MAX_BOTS;
delete process.env.HOSTED_MODE;
delete process.env.IMAGE_PRICE_USD;

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { storeBytes } = await import("../src/computer.js");
const { pageFiles, pageVersions } = await import("../src/pagefiles.js");
const { saveProject, storyFor } = await import("../src/videostudio.js");
const { makePlan, secondsFor, splitLine, WORDS_PER_SECOND, storyFromPlan } = await import("../src/studioplan.js");
const { studioPlanTool, studioPlanStatusTool, studioPlanReviseTool } = await import("../src/studioplantools.js");

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

// A two-page document (about 900 words) and the plan a bot would write from it for a 45 s vertical video.
const paragraph = "Le jardin partagé du quartier a ouvert en 2019 avec 12 parcelles. Aujourd’hui il compte 48 familles, une serre et un composteur collectif. Les bénévoles se retrouvent chaque samedi matin pour arroser, désherber et partager les récoltes. ";
const document = paragraph.repeat(20);
const prices = { picture: { usd: 0.25, known: false } };
const lines = [
  "Il y a six ans, ce terrain vague est devenu un jardin partagé.",
  "On a commencé avec 12 parcelles et beaucoup d’envie.",
  "Aujourd’hui, 48 familles y cultivent leurs légumes, avec une serre et un composteur collectif que tout le monde utilise chaque semaine, du printemps jusqu’à la fin de l’automne, même quand il pleut.",
  "Chaque samedi matin, les bénévoles arrosent, désherbent et partagent les récoltes.",
  "Et cette année, on vise 70 familles.",
  "Viens nous aider samedi prochain !",
];
const shots = [
  { narration: lines[0], visual: "Le terrain vague, puis le jardin", source: "user", media: "uploads/jardin.jpg", quote: "Le jardin partagé du quartier a ouvert en 2019" },
  { narration: lines[1], visual: "Compteur 12 parcelles", source: "graphic", preset: "data-counter", values: { value: 12, label: "parcelles" } },
  { narration: lines[2], visual: "Familles au travail", source: "user" },
  { narration: lines[3], visual: "Bénévoles qui arrosent", source: "ai" },
  { narration: lines[4], visual: "Objectif", source: "graphic", preset: "title-pop", values: { title: "70 familles" } },
  { narration: lines[5], visual: "Appel à venir", source: "graphic", preset: "cta-follow", values: { label: "Samedi 9 h" } },
];

const owner = users.create("plan@example.test", "Owner", "unused", "fr");
const bot = bots.create(owner.id, { name: "Monteur" });
storeBytes(bot.id, "uploads", "jardin.jpg", Buffer.from("jpeg"));
storeBytes(bot.id, "uploads", "moi.mp4", Buffer.from("mp4"));
const context = { bot, user: owner, depth: 0, signal: new AbortController().signal, origin: "user" as const };

test("the plan: long lines are split, every line fits its shot, the target is met, numbers are checked, paid shots priced", () => {
  assert.deepEqual(splitLine("Un. Deux."), ["Un. Deux."]);
  assert.ok(splitLine(lines[2]).length >= 2, "a 35-word line is split");
  for (const part of splitLine(lines[2])) assert.ok(part.split(/\s+/).length <= 19);
  const plan = makePlan({ hook: "Un jardin pour tout le quartier", target: 45, presenter: "voice", music: true, shots } as any, prices, document);
  assert.ok(!("error" in plan), JSON.stringify(plan));
  if ("error" in plan) return;
  assert.ok(plan.shots.length > shots.length, "the long line became several shots");
  const total = plan.shots.reduce((n, s) => n + s.seconds, 0);
  assert.ok(Math.abs(total - 45) <= 4.5, `about 45 s (${total})`);
  for (const s of plan.shots) assert.ok(secondsFor(s.narration) <= s.seconds + 1e-6, `“${s.narration}” fits ${s.seconds} s`);
  assert.deepEqual(plan.shots.find(s => s.narration.includes("70"))?.check, ["70"], "70 is not in the document");
  assert.equal(plan.shots.find(s => s.narration.includes("12"))?.check, undefined, "12 is in the document");
  const paid = plan.shots.filter(s => s.source === "ai");
  assert.ok(paid.every(s => s.usd === 0.25 && s.ceiling), "the price ceiling of a generated picture is shown");
  assert.ok(plan.shots.filter(s => s.source !== "ai").every(s => s.usd === undefined), "the rest is free");
  const tooLong = makePlan({ hook: "x", target: 15, presenter: "none", music: false, shots } as any, prices);
  assert.ok("error" in tooLong && /target is 15 s/.test(tooLong.error));
  assert.ok("error" in makePlan({ hook: "x", target: 45, presenter: "none", music: false, shots: [{ narration: "a", visual: "b", source: "graphic", preset: "nope" }] } as any, prices));
});

test("the draft: one scene per shot, word captions inside their shots, templates, placeholders, ducking, presenter layout", () => {
  const plan = makePlan({ hook: "Un jardin pour tout le quartier", target: 45, presenter: "voice", music: true, shots } as any, prices, document);
  if ("error" in plan) throw Error(plan.error);
  const draft = storyFromPlan(plan, { title: "Le jardin", aspect: "vertical", platform: "tiktok", music: "uploads/musique.mp3" });
  assert.equal(draft.scenes.length, plan.shots.length);
  let at = 0;
  for (const [i, s] of plan.shots.entries()) {
    const inside = draft.words!.filter(w => w.start >= at - 1e-6 && w.end <= at + s.seconds + 1e-6);
    assert.equal(inside.length, s.narration.split(/\s+/).filter(Boolean).length, `shot ${i + 1}: its words are inside it`);
    at += s.seconds;
  }
  assert.ok(draft.layers!.some(l => l.preset?.id === "data-counter"), "drawn template");
  assert.ok(draft.scenes.some(s => s.text.startsWith("➕")), "placeholder for the shots waiting for the user's media and the paid ones");
  assert.deepEqual(draft.ducking, { db: 12, tracks: ["music"] });
  assert.equal(draft.platform, "tiktok");
  const own = makePlan({ hook: "Salut", target: 30, presenter: "own", music: false, shots: shots.slice(0, 3) } as any, prices);
  if ("error" in own) throw Error(own.error);
  const talk = storyFromPlan(own, { title: "Moi", aspect: "vertical", presenterMedia: "uploads/moi.mp4" });
  assert.equal(talk.scenes[0].media, "uploads/moi.mp4", "the presenter is full screen on the hook");
  const round = talk.clips!.find(c => c.id === "presenter")!;
  assert.equal(round.shape, "circle");
  assert.equal(round.start, own.shots[0].seconds, "then small and round over the visuals");
  assert.ok(talk.clips!.some(c => c.kind === "audio" && c.path === "uploads/moi.mp4" && c.start === 0), "its sound runs under every shot");
  assert.equal(talk.words, undefined, "no invented captions over a real voice");
  assert.ok(storyFor(bot.id, { ...talk, title: "Moi" }), "the draft saves like any project");
});

test("tools: the plan builds a draft without spending, the owner reviews cards and approves; one card changes alone", async () => {
  const spendBefore = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM tool_spend")!.n;
  const made = await studioPlanTool.run({ title: "Le jardin", aspect: "vertical", platform: "tiktok", target_seconds: 45, hook: "Un jardin pour tout le quartier",
    presenter: "voice", music: false, shots, source_text: document }, context as any);
  assert.ok(!made.isError, String(made.content));
  assert.match(String(made.content), /Missing: .*shot 3 \(the user's footage: Familles au travail\)/);
  assert.match(String(made.content), /at most 0\.25 \$/);
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM tool_spend")!.n, spendBefore, "no paid call, no reservation");
  const name = /artifact-video-[a-f0-9-]{36}/.exec(String(made.content))![0];
  const file = "artifacts/" + name + ".html";
  const stored = () => JSON.parse(pageFiles.get(bot.id, file, "studio.json")!);
  assert.equal(stored().plan.status, "pending");

  // The owner, through the routes (a session for the same user).
  const signup = await call("POST", "/auth/signup", { email: "planowner@example.com", name: "Plan", password: "mot-de-passe-test", locale: "fr", acceptTerms: true });
  assert.equal(signup.status, 200, signup.text);
  const mine = bots.list(signup.json.user.id).find(x => x.kind === "agent")!;
  storeBytes(mine.id, "uploads", "jardin.jpg", Buffer.from("jpeg"));
  const ownerContext = { ...context, bot: mine, user: users.byId(signup.json.user.id)! };
  const out = await studioPlanTool.run({ title: "Jardin", aspect: "vertical", target_seconds: 45, hook: "Un jardin", presenter: "voice", music: false, shots }, ownerContext as any);
  const key = /artifact-video-([a-f0-9-]{36})/.exec(String(out.content))![1];
  const path2 = "artifacts/artifact-video-" + key + ".html";
  const head = () => pageVersions.list(mine.id, path2)[0].id;
  const endpoint = `/bots/${mine.id}/video-studio/plan`;
  assert.equal((await call("POST", endpoint, { key, version: head(), action: "review", shot: 2, state: "revise" })).status, 400, "« À revoir » needs a note");
  let r = await call("POST", endpoint, { key, version: head(), action: "review", shot: 2, state: "revise", note: "Un graphique en barres" });
  assert.equal(r.status, 200, r.text);
  r = await call("POST", endpoint, { key, version: head(), action: "review", shot: 1, state: "accepted" });
  assert.equal(r.status, 200, r.text);
  assert.equal((await call("POST", endpoint, { key, version: head() - 5, action: "approve" })).status, 409, "stale board");
  const status = await studioPlanStatusTool.run({ name: "artifact-video-" + key }, ownerContext as any);
  assert.match(String(status.content), /waiting for the owner's approval/);
  assert.match(String(status.content), /owner: revise — Un graphique en barres/);

  // A revision changes that card only, keeps the old option, and leaves every other shot as it was.
  const before = JSON.parse(pageFiles.get(mine.id, path2, "studio.json")!);
  const revised = await studioPlanReviseTool.run({ name: "artifact-video-" + key, version: head(), shot: 2, source: "graphic", preset: "data-bars",
    values: { labels: ["2019", "2026"], values: ["12", "48"] }, visual: "Barres 12 → 48" }, ownerContext as any);
  assert.ok(!revised.isError, String(revised.content));
  const after = JSON.parse(pageFiles.get(mine.id, path2, "studio.json")!);
  assert.equal(after.plan.shots[1].option, 2);
  assert.equal(after.plan.shots[1].options[0].n, 1);
  assert.equal(after.plan.shots[1].review, undefined);
  for (const i of after.scenes.keys()) if (i !== 1) assert.deepEqual(after.scenes[i], before.scenes[i], `scene ${i + 1} unchanged`);
  const starts = (s: any) => s.layers.filter((l: any) => !l.parent && l.id !== "plan-2").map((l: any) => JSON.stringify(l));
  assert.deepEqual(starts(after), starts(before), "other templates unchanged");
  assert.ok(after.layers.some((l: any) => l.id === "plan-2" && l.preset.id === "data-bars"));
  assert.deepEqual(after.words.filter((w: any) => w.end <= before.scenes[0].seconds), before.words.filter((w: any) => w.end <= before.scenes[0].seconds));
  // The old option comes back from the board.
  r = await call("POST", endpoint, { key, version: head(), action: "restore", shot: 2, option: 1 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.story.plan.shots[1].option, 1);
  assert.deepEqual(r.json.story.plan.shots[1].options.map((o: any) => o.n), [2], "option numbers are kept, never reused");

  // An editor save cannot approve the plan; the plan route can.
  const story = r.json.story;
  const sneaky = await call("POST", `/bots/${mine.id}/video-studio`, { key, version: head(), story: { ...story, plan: { ...story.plan, status: "approved" } }, draft: true });
  assert.equal(sneaky.status, 200, sneaky.text);
  assert.equal(JSON.parse(pageFiles.get(mine.id, path2, "studio.json")!).plan.status, "pending", "the save kept the stored approval");
  r = await call("POST", endpoint, { key, version: head(), action: "approve" });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.story.plan.status, "approved");
  assert.ok(r.json.story.plan.approvedAt > 0);
  assert.match(String((await studioPlanStatusTool.run({ name: "artifact-video-" + key }, ownerContext as any)).content), /approved by the owner/);
  // Someone else's bot: not found.
  const other = users.create("other@example.test", "Other", "unused", "fr");
  assert.equal((await studioPlanStatusTool.run({ name: "artifact-video-" + key }, { ...ownerContext, user: other } as any)).isError, true);
});

test("an old project without a plan reads back unchanged, and a broken plan is refused", () => {
  const base = { title: "Film", scenes: [{ text: "", seconds: 8, style: "capture", media: "" }], aspect: "vertical", audio: "", offset: 0, muted: false };
  assert.equal(JSON.stringify(storyFor(bot.id, base)), JSON.stringify(base));
  const plan = { status: "approved", hook: "h", target: 30, presenter: "none", music: false, shots: [{ narration: "a", visual: "b", source: "graphic", seconds: 2, option: 1 }] };
  assert.ok(storyFor(bot.id, { ...base, plan }));
  assert.equal(storyFor(bot.id, { ...base, plan: { ...plan, status: "done" } }), null);
  assert.equal(storyFor(bot.id, { ...base, plan: { ...plan, shots: [{ ...plan.shots[0], review: { state: "revise" } }] } }), null, "a revision needs a note");
  assert.equal(WORDS_PER_SECOND, 2.5);
});

test("a project saved with a retired « stock » shot still opens: the shot waits for the owner's own media", async () => {
  // As stored before the source was retired: an approved plan, a stock shot with an earlier option also from stock.
  const legacy = {
    title: "Ancien film", aspect: "vertical", audio: "", offset: 0, muted: false,
    scenes: [{ text: "Bienvenue", seconds: 3, style: "type", media: "" }, { text: "➕ Familles au travail", seconds: 4, style: "type", media: "" }],
    plan: { status: "approved", approvedAt: 1_760_000_000_000, hook: "Bienvenue", target: 30, presenter: "none", music: false, shots: [
      { narration: "Bienvenue", visual: "Titre", source: "graphic", seconds: 3, option: 1 },
      { narration: "Les familles", visual: "Familles au travail", source: "stock", seconds: 4, option: 2,
        options: [{ n: 1, narration: "Les familles", visual: "Des mains dans la terre", source: "stock" }] },
    ] },
  };
  const story = storyFor(bot.id, JSON.parse(JSON.stringify(legacy)));
  assert.ok(story, "the old project loads");
  assert.equal(story!.plan!.status, "approved", "its approval is kept");
  assert.equal(story!.plan!.shots[1].source, "user");
  assert.equal(story!.plan!.shots[1].options![0].source, "user");
  assert.deepEqual(story!.plan!.shots[0], legacy.plan.shots[0], "the other shots are unchanged");
  // Saved as a project and read by the bot: the shot is in the missing list as the user's footage.
  const name = "artifact-video-77777777-2222-3333-4444-555555555555";
  // Written as it was stored then (saveProject does not check: the legacy file is kept exactly).
  saveProject(name, legacy as any, { bot, user: owner } as any);
  const status = await studioPlanStatusTool.run({ name }, context as any);
  assert.ok(!status.isError, String(status.content));
  assert.match(String(status.content), /Missing: shot 2 \(the user's footage: Familles au travail\)/);
  // The bot can no longer choose that source.
  assert.ok("error" in makePlan({ hook: "x", target: 30, presenter: "none", music: false, shots: [{ narration: "a", visual: "b", source: "stock" }] } as any, prices));
  assert.ok(!JSON.stringify(studioPlanTool.spec.inputSchema).includes("stock"), "not offered in the tool");
});
