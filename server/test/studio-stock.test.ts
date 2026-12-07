// F9 — stock cutaways over the original audio, with attribution (docs/STUDIO-VIDEO.md): the owner's own keys (sealed,
// never sent back), the search (own library first, a library without a key skipped), only the chosen clip downloaded
// as a background job with its credit recorded by the server, placement without overlap inside the film, the voice
// untouched, credits rebuilt on every save, and the export refused while a stock clip has no complete credit.
// The stock libraries are answered by a fake server: it follows the request shapes of studiostockproviders.ts, whose
// real documentation the owner still has to verify (TODO there).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-studio-stock-"));
process.env.SESSION_SECRET = "stock-tests-local-secret-000000000";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["PEXELS_API_KEY", "PIXABAY_API_KEY", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { storeBytes, attachmentAt } = await import("../src/computer.js");
const { pageVersions } = await import("../src/pagefiles.js");
const { saveProject, storyFor } = await import("../src/videostudio.js");
const { setStudioExecForTests } = await import("../src/studioexec.js");
const { exportableStory } = await import("../src/studiomp4.js");
const { setStockFetchForTests } = await import("../src/studiostockproviders.js");
const { placeCutaway, removeCutaway, shotList, missingCredits, cutawayProblems, creditsText, togglePip } = await import("../src/studiocutaways.js");
const { studioCutawaysTool } = await import("../src/studiocutawaytool.js");

const PEXELS_KEY = "pexels-key-for-tests-0001";
const seen: { url: string; auth: string | null }[] = [];
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(300)]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const video = (id: number) => ({
  id, width: 1080, height: 1920, url: `https://www.pexels.com/video/pieces-${id}/`, image: `https://images.pexels.com/videos/${id}/a.jpg`, duration: 7,
  user: { name: "Ana Lens", url: "https://www.pexels.com/@ana" },
  video_files: [{ file_type: "video/mp4", width: 2160, height: 3840, link: `https://videos.pexels.com/video-files/${id}/uhd.mp4` },
    { file_type: "video/mp4", width: 1080, height: 1920, link: `https://videos.pexels.com/video-files/${id}/hd.mp4` }],
});
setStockFetchForTests(async (url, init) => {
  const auth = new Headers(init.headers).get("authorization");
  seen.push({ url, auth });
  const u = new URL(url);
  if (u.hostname === "api.pexels.com") {
    if (auth !== PEXELS_KEY) return new Response("{}", { status: 401 });
    if (u.pathname === "/v1/videos/search") return Response.json({ videos: [video(101), video(102), { id: 103, image: "https://evil.example/x.jpg", url: "https://www.pexels.com/v/103" }] });
    const m = /^\/v1\/videos\/videos\/(\d+)$/.exec(u.pathname);
    if (m) return Response.json(video(Number(m[1])));
  }
  if (u.hostname === "images.pexels.com") return new Response(new Uint8Array(jpeg), { headers: { "content-type": "image/jpeg" } });
  if (u.hostname === "videos.pexels.com") return new Response(new Uint8Array(mp4), { headers: { "content-type": "video/mp4" } });
  return new Response("not here", { status: 404 });
});
setStudioExecForTests((async () => ({ code: 0, stdout: "", raw: Buffer.alloc(0), stderr: "", timedOut: false })) as never);

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", ...(jars[who] ? { cookie: jars[who] } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set?.startsWith("sklubot_session=")) jars[who] = set.split(";")[0];
  const raw = Buffer.from(await res.arrayBuffer());
  let json: any = null; try { json = JSON.parse(raw.toString()); } catch { /* not JSON */ }
  return { status: res.status, json, raw, type: res.headers.get("content-type") };
}
const signup = async (who: string) => (await call(who, "POST", "/auth/signup", { email: who + "@stock.example", name: who, password: "password123", locale: "fr", acceptTerms: true })).json.user.id as string;
const aliceId = await signup("alice"), bobId = await signup("bob");
const alice = users.byId(aliceId)!, bot = bots.list(aliceId).find(b => b.kind === "agent")!;
const bobBot = bots.list(bobId).find(b => b.kind === "agent")!;
const until = async (check: () => Promise<boolean>, what: string) => {
  for (let i = 0; i < 300; i++) { if (await check()) return; await new Promise(r => setTimeout(r, 10)); }
  assert.fail("timed out waiting for " + what);
};

// A talking rush of 12 s with word timings.
storeBytes(bot.id, "uploads", "parole.mp4", mp4);
storeBytes(bot.id, "uploads", "pieces-empilees.mp4", mp4);
const words = ["mes", "économies", "ont", "grandi", "chaque", "mois", "puis", "j’ai", "investi", "dans", "un", "jardin"]
  .map((text, i) => ({ start: i, end: i + 0.8, text }));
const talk = {
  title: "Mes économies", aspect: "vertical", audio: "", offset: 0, muted: false,
  scenes: [{ text: "", media: "", seconds: 12, style: "capture" }],
  clips: [{ id: "rush-video", kind: "visual", name: "parole", path: "uploads/parole.mp4", start: 0, inPoint: 0, outPoint: 12, scale: 1, fit: "cover" },
    { id: "rush-audio", kind: "audio", name: "parole", path: "uploads/parole.mp4", start: 0, inPoint: 0, outPoint: 12, volume: 1 }],
  words,
};

test("keys: saved sealed for the account only, never sent back, never in the journal", async () => {
  let r = await call("alice", "GET", "/studio-stock/keys");
  assert.deepEqual(r.json.keys.map((k: any) => [k.provider, k.own, k.server]), [["pexels", false, false], ["pixabay", false, false]]);
  assert.equal((await call("alice", "PUT", "/studio-stock/keys/pexels", { key: "with space" })).status, 400);
  assert.equal((await call("alice", "PUT", "/studio-stock/keys/unknown", { key: "x" })).status, 404);
  r = await call("alice", "PUT", "/studio-stock/keys/pexels", { key: PEXELS_KEY });
  assert.equal(r.status, 200);
  assert.ok(!r.raw.toString().includes(PEXELS_KEY), "the key is not sent back");
  assert.equal(r.json.keys.find((k: any) => k.provider === "pexels").own, true);
  const row = q.get<{ key_enc: string }>("SELECT key_enc FROM stock_keys WHERE user_id = ?", aliceId)!;
  assert.ok(!row.key_enc.includes(PEXELS_KEY), "sealed in the database");
  assert.ok(!JSON.stringify(q.all("SELECT * FROM audit WHERE user_id = ?", aliceId)).includes(PEXELS_KEY), "not in the journal");
  assert.equal((await call("bob", "GET", "/studio-stock/keys")).json.keys.find((k: any) => k.provider === "pexels").own, false, "another account has none");
});

test("search: the owner's library first, a library without a key skipped quietly, stills through the server only", async () => {
  // Bob has no key: only his library, both stock libraries named as skipped (the panel explains how to add a key).
  let r = await call("bob", "POST", `/bots/${bobBot.id}/studio-stock/search`, { query: "pièces empilées", aspect: "vertical" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.stock, []);
  assert.deepEqual(r.json.skipped, ["pexels", "pixabay"]);
  assert.equal(seen.length, 0, "no library was called without a key");
  r = await call("alice", "POST", `/bots/${bot.id}/studio-stock/search`, { query: "pièces empilées sur une table", aspect: "vertical" });
  assert.deepEqual(r.json.library.map((x: any) => x.path), ["uploads/pieces-empilees.mp4"], "her own footage first");
  assert.deepEqual(r.json.skipped, ["pixabay"]);
  assert.equal(r.json.stock.length, 2, "a result whose still is on another host is dropped");
  assert.equal(r.json.stock[0].author, "Ana Lens");
  assert.match(r.json.stock[0].thumb, /^\/api\/bots\/.+\/studio-stock\/thumb\?provider=pexels&u=/);
  assert.equal(seen[0].auth, PEXELS_KEY);
  assert.match(seen[0].url, /orientation=portrait/);
  const thumb = await call("alice", "GET", r.json.stock[0].thumb.replace(/^\/api/, ""));
  assert.equal(thumb.status, 200);
  assert.equal(thumb.type, "image/jpeg");
  assert.equal((await call("alice", "GET", `/bots/${bot.id}/studio-stock/thumb?provider=pexels&u=${encodeURIComponent("https://evil.example/x.jpg")}`)).status, 404, "only the library's picture host");
  assert.equal((await call("bob", "POST", `/bots/${bot.id}/studio-stock/search`, { query: "pièces" })).status, 404, "another account's bot");
});

test("only the chosen clip is downloaded, as a background job, with the credit recorded by the server", async () => {
  const before = seen.filter(s => s.url.includes("videos.pexels.com")).length;
  assert.equal(before, 0, "searching downloads nothing");
  assert.equal((await call("bob", "POST", `/bots/${bot.id}/studio-stock/pick`, { provider: "pexels", id: "101" })).status, 404);
  assert.equal((await call("alice", "POST", `/bots/${bot.id}/studio-stock/pick`, { provider: "pexels", id: "../x" })).status, 400);
  const r = await call("alice", "POST", `/bots/${bot.id}/studio-stock/pick`, { provider: "pexels", id: "101" });
  assert.equal(r.status, 202);
  const id = r.json.job.id;
  await until(async () => (await call("alice", "GET", `/bots/${bot.id}/studio-tasks/${id}`)).json.state === "ready", "the download");
  const done = (await call("alice", "GET", `/bots/${bot.id}/studio-tasks/${id}`)).json;
  assert.equal(done.result.path, "uploads/stock-pexels-101.mp4");
  assert.ok(attachmentAt(bot.id, done.result.path));
  assert.ok(seen.some(s => s.url === "https://videos.pexels.com/video-files/101/hd.mp4"), "the largest file up to 1920 px");
  assert.equal(seen.filter(s => s.url.includes("videos.pexels.com")).length, 1, "one file, the chosen one");
  assert.deepEqual({ ...done.result.credit, downloadedAt: 0 }, { path: "uploads/stock-pexels-101.mp4", provider: "pexels", author: "Ana Lens",
    authorUrl: "https://www.pexels.com/@ana", page: "https://www.pexels.com/video/pieces-101/", licence: "Licence Pexels", licenceUrl: "https://www.pexels.com/license/", downloadedAt: 0 });
  assert.equal((await call("bob", "GET", `/bots/${bobBot.id}/studio-tasks/${id}`)).status, 404);
});

test("placement: in order, no overlap, inside the film, the voice untouched; credits rebuilt on save; export refused without them", async () => {
  const list = shotList([{ at: 1, visual: "des pièces qui s’empilent" }, { at: 2, seconds: 4, visual: "un graphique qui monte" }, { at: 10.5, visual: "un jardin" }, { at: 11.6, visual: "trop court" }], 12);
  assert.deepEqual(list.map(c => [c.at, c.seconds]), [[1, 2.5], [3.5, 4], [10.5, 1.5]], "moved after the previous one, cut at the end of the film, too short dropped");
  const credit = { path: "uploads/stock-pexels-101.mp4", provider: "pexels" as const, author: "Quelqu’un d’autre", page: "https://example.com/x", licence: "Libre", licenceUrl: "https://example.com/l", downloadedAt: Date.now() };
  let story: any = placeCutaway({ ...talk, cutaways: list } as any, list[0].id, { path: "uploads/stock-pexels-101.mp4", name: "stock-pexels-101.mp4", seconds: 7 }, 12, credit);
  story = placeCutaway(story, list[1].id, { path: "uploads/pieces-empilees.mp4", name: "pieces-empilees.mp4", seconds: 2 }, 12);
  story = placeCutaway(story, list[2].id, { path: "uploads/stock-pexels-101.mp4", name: "stock-pexels-101.mp4", seconds: 7 }, 12);
  assert.deepEqual(cutawayProblems(story, 12), []);
  const layer = story.clips.find((c: any) => c.id === "cut-" + list[1].id);
  assert.equal(layer.outPoint - layer.inPoint, 2, "trimmed to the length of the user's clip");
  assert.deepEqual(story.clips.find((c: any) => c.id === "rush-audio"), talk.clips[1], "the original sound is not changed");
  assert.equal(story.clips.filter((c: any) => c.kind === "audio").length, 1, "a cutaway brings no sound");
  // Saved: the server's record of the download replaces whatever credit came with the project.
  const saved = storyFor(bot.id, story)!;
  assert.ok(saved, "the project saves");
  assert.deepEqual(saved.credits?.map(c => c.author), ["Ana Lens"], "the downloaded clip's real author");
  assert.match(creditsText(saved.credits), /Ana Lens sur Pexels \(https:\/\/www\.pexels\.com\/video\/pieces-101\/\) — Licence Pexels/);
  assert.equal(togglePip(saved, list[0].id).clips!.find(c => c.id === "cut-" + list[0].id)!.scale, 0.42, "picture in a corner as an option");
  const name = "artifact-video-11111111-2222-3333-4444-555555555555";
  saveProject(name, saved, { bot, user: alice });
  const head = () => pageVersions.list(bot.id, "artifacts/" + name + ".html")[0].id;
  assert.ok(exportableStory(bot, alice, name, head()).story, "every stock clip is credited: the export can start");
  // A stock file the server never downloaded (no record) and no credit: the export is refused with a clear message.
  storeBytes(bot.id, "uploads", "stock-pexels-999.mp4", mp4);
  const odd: any = { ...saved, cutaways: [...saved.cutaways!, { id: "cwx", at: 8, seconds: 2, visual: "x" }].sort((a, b) => a.at - b.at) };
  const unknown = placeCutaway(odd, "cwx", { path: "uploads/stock-pexels-999.mp4", name: "x", seconds: 3 }, 12)!;
  const stored = storyFor(bot.id, unknown)!;
  assert.deepEqual(missingCredits(stored), ["uploads/stock-pexels-999.mp4"]);
  saveProject(name, stored, { bot, user: alice });
  assert.throws(() => exportableStory(bot, alice, name, head()), /plan\(s\) de coupe n’ont pas de crédits complets/);
  // Removed from the timeline: the entry needs footage again and the credit goes with the clip.
  const back = storyFor(bot.id, removeCutaway(stored, "cwx"))!;
  assert.deepEqual(missingCredits(back), []);
  assert.equal(back.cutaways!.find(c => c.id === "cwx")!.clip, undefined);
  // An old project without these fields saves exactly as before.
  assert.deepEqual(storyFor(bot.id, talk), storyFor(bot.id, JSON.parse(JSON.stringify(talk))));
  assert.equal(storyFor(bot.id, talk)!.cutaways, undefined);
  // Overlapping entries are refused by the validators.
  assert.equal(storyFor(bot.id, { ...talk, cutaways: [{ id: "a", at: 1, seconds: 3, visual: "x" }, { id: "b", at: 2, seconds: 2, visual: "y" }] }), null);
});

test("the bot's shot list: only moments actually said, the words from the transcript", async () => {
  const name = "artifact-video-66666666-2222-3333-4444-555555555555";
  saveProject(name, storyFor(bot.id, { ...talk, words: words.slice(0, 6) })!, { bot, user: alice });
  const version = pageVersions.list(bot.id, "artifacts/" + name + ".html")[0].id;
  const ctx = { bot, user: alice, depth: 0, signal: new AbortController().signal, origin: "user" } as never;
  const out = await studioCutawaysTool.run({ name, version, shots: [{ at: 1, visual: "des pièces qui s’empilent" }, { at: 9, visual: "un jardin" }] }, ctx);
  assert.ok(!out.isError, String(out.content));
  assert.match(String(out.content), /nothing is said at 9 s/);
  const saved = storyFor(bot.id, JSON.parse(q.get<{ content: string }>("SELECT content FROM page_files WHERE bot_id = ? AND path = ? AND file = 'studio.json'", bot.id, "artifacts/" + name + ".html")?.content ?? "null"));
  assert.equal(saved?.cutaways?.length, 1);
  assert.equal(saved?.cutaways?.[0].said, "économies ont grandi", "what is said comes from the transcript");
  assert.equal((await studioCutawaysTool.run({ name, version, shots: [] }, ctx)).isError, true, "a stale version is refused");
});
