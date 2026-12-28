import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";

// Background jobs of the video studio (studiotasks.ts, studioqueue.ts, studiomultiexport.ts): queued, resumed after a
// restart, cancelled, per-user isolated, and the multi-platform export with its cover. The desktop is replaced by a
// fake runner (setStudioExecForTests); the real pipeline is checked by studio-pipeline-e2e.test.ts.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-studio-jobs-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "studio-jobs-tests-local-secret-0000";
process.env.NO_SCHEDULER = "1";
process.env.HOSTED_MODE = "0";
const { users, bots } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { storeBytes, attachmentAt } = await import("../src/computer.js");
const { setStudioExecForTests } = await import("../src/studioexec.js");
const { registerStudioClean } = await import("../src/studioclean.js");
const { registerVideoStudio, saveProject } = await import("../src/videostudio.js");
const { registerStudioMp4 } = await import("../src/studiomp4.js");
const { claimStudioTask, drainStudioTasks, enqueueStudioTask, registerStudioTaskRunner, ownedStudioTask } = await import("../src/studiotasks.js");
const { platformVariant } = await import("../src/studiomultiexport.js");
const { framingFor } = await import("../src/studioplatforms.js");
const { MIGRATIONS, migrate } = await import("../src/migrations/index.js");

const alice = users.create("alice@studio-jobs.test", "Alice", "unused", "fr");
const bob = users.create("bob@studio-jobs.test", "Bob", "unused", "en");
const aBot = bots.create(alice.id, { name: "Monteur" });
const bBot = bots.create(bob.id, { name: "Autre" });

type ExecOpts = { input?: string; signal?: AbortSignal; output?: (chunk: Buffer) => Promise<void> | void };
const calls: string[] = [];
let hold: Promise<void> | null = null;
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(200)]);
setStudioExecForTests((async (_bot: string, _user: string, _ws: string, _argv: string[], _t: number, opts: ExecOpts = {}) => {
  const job = JSON.parse(opts.input ?? "{}");
  calls.push(job.level ? "clean" : job.filename ? "rush" : job.story ? "render:" + (job.platform?.width ?? 0) + "x" + (job.platform?.height ?? 0) : "?");
  if (hold) await Promise.race([hold, new Promise((_, reject) => opts.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }))]);
  opts.signal?.throwIfAborted();
  if (job.story) {
    await opts.output?.(mp4);
    return { code: 0, stdout: "", raw: Buffer.alloc(0), stderr: job.story.title === "Overlay missing" ? "HYPERFRAMES_UNAVAILABLE: legacy renderer omitted overlay" : "", timedOut: false };
  }
  if (job.filename) {
    const seconds = 4, pcm = Buffer.alloc(16000 * 2 * seconds);
    for (let i = 0; i < pcm.length / 2; i++) if (i / 16000 < 1.2 || i / 16000 > 2.6) pcm.writeInt16LE(Math.round(5000 * Math.sin(i / 7)), i * 2);
    const info = Buffer.from(JSON.stringify({ width: 1080, height: 1920, seconds, hasAudio: true, visualMarks: [] }) + "\n");
    return { code: 0, stdout: "", raw: Buffer.concat([info, pcm]), stderr: "", timedOut: false };
  }
  return { code: 0, stdout: "", raw: mp4, stderr: "", timedOut: false };
}) as never);

const app = new Hono<any>();
app.use(async (c, next) => { c.set("user", users.byId(c.req.header("x-user") ?? "")); await next(); });
registerStudioClean(app);
registerVideoStudio(app);
registerStudioMp4(app, (_bot, thread) => Number(thread) || 0);
async function call(who: { id: string }, method: string, url: string, body?: unknown, type = "application/json") {
  const res = await app.request(url, {
    method, headers: { "x-user": who.id, "content-type": type },
    body: body === undefined ? undefined : body instanceof Buffer ? new Uint8Array(body) : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}
const until = async (check: () => boolean | Promise<boolean>, what: string) => {
  for (let i = 0; i < 400; i++) { if (await check()) return; await new Promise(r => setTimeout(r, 10)); }
  assert.fail("timed out waiting for " + what);
};
const taskState = async (who: { id: string }, bot: string, id: string) => (await call(who, "GET", `/bots/${bot}/studio-tasks/${id}`)).json;

test("voice cleaning is a background job: queued, followed, found again, owned by its account only", async () => {
  storeBytes(aBot.id, "audio", "voix.wav", Buffer.alloc(4000));
  let release!: () => void;
  hold = new Promise(r => { release = r; });
  const first = await call(alice, "POST", `/bots/${aBot.id}/video-studio/clean`, { path: "audio/voix.wav", level: "medium" });
  assert.equal(first.status, 202);
  const id = first.json.job.id;
  // Asking again (a second tab, coming back) gives the same job, never a second run.
  const again = await call(alice, "POST", `/bots/${aBot.id}/video-studio/clean`, { path: "audio/voix.wav", level: "medium" });
  assert.equal(again.json.job.id, id);
  release(); hold = null;
  await until(async () => (await taskState(alice, aBot.id, id)).state === "ready", "the cleaned file");
  const done = await taskState(alice, aBot.id, id);
  assert.match(done.result.path, /^audio\/voix-voix-medium\.m4a$/);
  assert.ok(attachmentAt(aBot.id, done.result.path));
  assert.equal(calls.filter(c => c === "clean").length, 1);
  const listed = await call(alice, "GET", `/bots/${aBot.id}/studio-tasks?kind=clean&key=audio%2Fvoix.wav`);
  assert.deepEqual(listed.json.tasks.map((t: any) => t.id), [id]);
  // Another account: its own bot does not know the job; the owner's bot is not its own.
  for (const url of [`/bots/${bBot.id}/studio-tasks/${id}`, `/bots/${aBot.id}/studio-tasks/${id}`])
    assert.equal((await call(bob, "GET", url)).status, 404);
  assert.equal((await call(bob, "POST", `/bots/${aBot.id}/studio-tasks/${id}/cancel`)).status, 404);
  assert.equal((await call(bob, "DELETE", `/bots/${bBot.id}/studio-tasks/${id}`)).status, 404);
  assert.deepEqual((await call(bob, "GET", `/bots/${bBot.id}/studio-tasks?kind=clean`)).json.tasks, []);
  assert.equal((await call(bob, "POST", `/bots/${aBot.id}/video-studio/clean`, { path: "audio/voix.wav", level: "light" })).status, 404);
  // Once applied, the editor forgets it.
  assert.equal((await call(alice, "DELETE", `/bots/${aBot.id}/studio-tasks/${id}`)).status, 200);
  assert.equal(ownedStudioTask(aBot, id), null);
});

test("a job keeps the existing limit (one cleaning at a time per account) and can be cancelled", async () => {
  storeBytes(aBot.id, "audio", "deux.wav", Buffer.alloc(4000));
  let release!: () => void;
  hold = new Promise(r => { release = r; });
  const running = await call(alice, "POST", `/bots/${aBot.id}/video-studio/clean`, { path: "audio/deux.wav", level: "strong" });
  assert.equal(running.status, 202);
  await until(async () => (await taskState(alice, aBot.id, running.json.job.id)).state === "working", "the job to start");
  const other = await call(alice, "POST", `/bots/${aBot.id}/video-studio/clean`, { path: "audio/voix.wav", level: "light" });
  assert.equal(other.status, 409);
  assert.match(other.json.error, /déjà en cours/);
  const cancelled = await call(alice, "POST", `/bots/${aBot.id}/studio-tasks/${running.json.job.id}/cancel`);
  assert.equal(cancelled.json.state, "cancelled");
  release(); hold = null;
  await new Promise(r => setTimeout(r, 50));
  // The late answer of the desktop is ignored: nothing was stored, the job stays cancelled.
  assert.equal((await taskState(alice, aBot.id, running.json.job.id)).state, "cancelled");
  assert.equal(attachmentAt(aBot.id, "audio/deux-voix-strong.m4a"), null);
  assert.equal((await call(alice, "POST", `/bots/${aBot.id}/video-studio/clean`, { path: "audio/voix.wav", level: "light" })).status, 202);
});

test("after a restart a job is taken again; three interrupted attempts end on a card to retry", async () => {
  let runs = 0;
  registerStudioTaskRunner("rough", async () => { runs++; return { cuts: [], highlights: [] }; });
  const job = enqueueStudioTask(aBot, alice, "rough", "restart-test", { n: 1 }, 10, "busy");
  await until(() => runs === 1, "the first run");
  // A process that stopped mid-job: its lease is still there but expired.
  const stuck = enqueueStudioTask(aBot, alice, "rough", "restart-test", { n: 2 }, 10, "busy");
  const claimed = claimStudioTask();
  assert.equal(claimed?.id, stuck.id);
  q.run("UPDATE studio_tasks SET expires=0 WHERE id=?", stuck.id);
  drainStudioTasks();
  await until(() => ownedStudioTask(aBot, stuck.id)?.state === "ready", "the resumed job");
  assert.equal(ownedStudioTask(aBot, stuck.id)?.attempts, 2);
  assert.equal(ownedStudioTask(aBot, job.id)?.state, "ready");
  const tired = enqueueStudioTask(aBot, alice, "rough", "restart-test", { n: 3 }, 10, "busy");
  q.run("UPDATE studio_tasks SET attempts=3 WHERE id=?", tired.id);
  drainStudioTasks();
  await until(() => ownedStudioTask(aBot, tired.id)?.state === "failed", "the failed job");
  assert.equal(ownedStudioTask(aBot, tired.id)?.code, "interrupted");
});

const story = (aspect: string) => ({
  title: "Film", aspect, audio: "", offset: 0, muted: false,
  scenes: [{ text: "", media: "", seconds: 4, style: "capture" }],
  clips: [{ id: "rush-video", kind: "visual", name: "rush.mp4", path: "uploads/rush.mp4", start: 0, inPoint: 0, outPoint: 4, scale: 1, fit: "contain" }],
});


test("a legacy renderer cannot publish a valid-looking MP4 that omitted requested HyperFrames", async () => {
  storeBytes(aBot.id, "uploads", "rush.mp4", mp4);
  const key = "00000000-0000-4000-8000-0000000000f1", name = "artifact-video-" + key;
  const film = { ...story("vertical"), title: "Overlay missing", motion: { type: "timeline", start: 0.5, end: 2, title: "Steps", steps: ["One", "Two"] } };
  assert.equal(saveProject(name, film as never, { bot: aBot, user: alice }).isError, undefined);
  const version = (await call(alice, "POST", `/bots/${aBot.id}/video-studio`, { key })).json.version;
  const started = await call(alice, "POST", `/bots/${aBot.id}/studio-mp4`, { name, version });
  assert.equal(started.status, 202);
  const poll = () => call(alice, "GET", `/bots/${aBot.id}/studio-mp4?name=${name}&version=${version}`);
  await until(async () => ["failed", "ready"].includes((await poll()).json.job?.state), "the omitted-overlay export");
  const job = (await poll()).json.job;
  assert.equal(job.state, "failed");
  assert.ok(job.error);
  assert.equal(job.file, undefined);
  assert.equal(attachmentAt(aBot.id, "exports/Overlay missing.mp4"), null);
});

test("export to every platform: one MP4 per platform, named after it, reframed when the format differs", async () => {
  storeBytes(aBot.id, "uploads", "rush.mp4", mp4);
  const key = "00000000-0000-4000-8000-00000000000a", name = "artifact-video-" + key;
  assert.equal(saveProject(name, story("vertical") as never, { bot: aBot, user: alice }).isError, undefined);
  const version = (await call(alice, "POST", `/bots/${aBot.id}/video-studio`, { key })).json.version;
  assert.equal(framingFor("vertical", "tiktok"), "same");
  assert.equal(framingFor("vertical", "square"), "reframe");
  assert.equal(framingFor("vertical", "youtube"), "strong");
  const wide = platformVariant(story("vertical") as never, "youtube");
  assert.equal(wide.aspect, "wide");
  assert.equal(wide.clips?.[0].fit, "cover");
  const batch = await call(alice, "POST", `/bots/${aBot.id}/studio-mp4-batch`, { name, version, platforms: ["tiktok", "youtube"] });
  assert.equal(batch.status, 202, JSON.stringify(batch.json));
  assert.deepEqual(batch.json.framing, { tiktok: "same", youtube: "strong" });
  assert.deepEqual(batch.json.jobs.map((j: any) => j.variant), ["tiktok", "youtube"]);
  const list = () => call(alice, "GET", `/bots/${aBot.id}/studio-mp4-batch?name=${name}&version=${version}`);
  await until(async () => (await list()).json.jobs.every((j: any) => j.state === "ready"), "both exports");
  const jobs = (await list()).json.jobs;
  assert.deepEqual(jobs.map((j: any) => j.file.name).sort(), ["Film - TikTok.mp4", "Film - YouTube.mp4"]);
  // One after the other on the bot's desktop, each at its platform's size.
  assert.deepEqual(calls.filter(c => c.startsWith("render")).slice(-2), ["render:1080x1920", "render:1920x1080"]);
  assert.equal((await call(bob, "GET", `/bots/${bBot.id}/studio-mp4-batch?name=${name}&version=${version}`)).json.jobs.length, 0);
  assert.equal((await call(bob, "POST", `/bots/${bBot.id}/studio-mp4-batch`, { name, version, platforms: ["tiktok"] })).status, 400);
  // The cover: a JPEG stored next to the MP4 and linked to that export; another account cannot add one.
  const tiktok = jobs.find((j: any) => j.variant === "tiktok");
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]);
  assert.equal((await call(bob, "POST", `/bots/${aBot.id}/studio-mp4/${tiktok.id}/cover`, jpeg, "image/jpeg")).status, 404);
  assert.equal((await call(alice, "POST", `/bots/${aBot.id}/studio-mp4/${tiktok.id}/cover`, Buffer.from("not a jpeg, not a jpeg, not a jpeg, not a jpeg, not a jpeg, not a jpeg"), "image/jpeg")).status, 400);
  const covered = await call(alice, "POST", `/bots/${aBot.id}/studio-mp4/${tiktok.id}/cover`, jpeg, "image/jpeg");
  assert.equal(covered.status, 200);
  assert.equal(covered.json.cover.path, "exports/Film - TikTok - couverture.jpg");
  assert.equal((await list()).json.jobs.find((j: any) => j.id === tiktok.id).cover.name, "Film - TikTok - couverture.jpg");
  // The project's own single export is not mixed up with the platform copies.
  assert.equal((await call(alice, "GET", `/bots/${aBot.id}/studio-mp4?name=${name}&version=${version}`)).json.job, null);
});

test("an export can be cancelled while it waits or renders, and the queue limit counts a whole batch", async () => {
  const key = "00000000-0000-4000-8000-00000000000b", name = "artifact-video-" + key;
  saveProject(name, story("square") as never, { bot: aBot, user: alice });
  const version = (await call(alice, "POST", `/bots/${aBot.id}/video-studio`, { key })).json.version;
  let release!: () => void;
  hold = new Promise(r => { release = r; });
  const batch = await call(alice, "POST", `/bots/${aBot.id}/studio-mp4-batch`, { name, version, platforms: ["square", "reels"] });
  assert.equal(batch.status, 202);
  assert.equal(batch.json.framing.reels, "reframe");
  const [square, reels] = batch.json.jobs;
  for (const job of [square, reels]) assert.equal((await call(alice, "POST", `/bots/${aBot.id}/studio-mp4/${job.id}/cancel`)).json.state, "cancelled");
  assert.equal((await call(bob, "POST", `/bots/${aBot.id}/studio-mp4/${square.id}/cancel`)).status, 404);
  release(); hold = null;
  await new Promise(r => setTimeout(r, 50));
  const jobs = (await call(alice, "GET", `/bots/${aBot.id}/studio-mp4-batch?name=${name}&version=${version}`)).json.jobs;
  assert.deepEqual(jobs.map((j: any) => j.state), ["cancelled", "cancelled"]);
  q.run("UPDATE studio_exports SET state='queued' WHERE id IN (?,?)", square.id, reels.id);
  for (let i = 0; i < 5; i++) q.run(`INSERT INTO studio_exports(id,bot,generation,project,version,thread,narration,language,locale,story,updated,variant)
    VALUES(?,?,?,?,1,0,0,'fr','fr','{}',?,?)`, "filler-" + i, aBot.id, aBot.generation, "x" + i, Date.now() + 1e9, "");
  const full = await call(alice, "POST", `/bots/${aBot.id}/studio-mp4-batch`, { name, version, platforms: ["tiktok", "shorts"] });
  assert.equal(full.status, 409);
  assert.equal(full.json.code, "busy");
  const rows = () => q.all("SELECT variant FROM studio_exports WHERE bot=? AND project=? ORDER BY variant", aBot.id, name);
  assert.deepEqual(rows().map(r => r.variant), ["reels", "square"], "the first free slot must not be used by a refused batch");
  q.run("DELETE FROM studio_exports WHERE id LIKE 'filler-%' OR id IN (?,?)", square.id, reels.id);
});

test("all six formats fit in the last six slots and a retry at capacity is idempotent", async () => {
  const key = "00000000-0000-4000-8000-00000000000c", name = "artifact-video-" + key;
  storeBytes(aBot.id, "uploads", "rush.mp4", mp4);
  saveProject(name, story("vertical") as never, { bot: aBot, user: alice });
  const version = (await call(alice, "POST", `/bots/${aBot.id}/video-studio`, { key })).json.version;
  const platforms = ["tiktok", "reels", "shorts", "youtube", "square", "portrait"];
  const post = () => call(alice, "POST", `/bots/${aBot.id}/studio-mp4-batch`, { name, version, platforms });
  const count = () => q.get<{ n: number }>("SELECT count(*) n FROM studio_exports WHERE bot=? AND state IN ('working','queued')", aBot.id)!.n;
  // A non-expired lease keeps these requests queued without starting the fake renderer.
  for (let i = 0; i < 2; i++) q.run(`INSERT INTO studio_exports(id,bot,generation,project,version,thread,narration,language,locale,story,updated,state,expires)
    VALUES(?,?,?,?,1,0,0,'fr','fr','{}',?,?,?)`, "reserved-" + i, aBot.id, aBot.generation, "r" + i, Date.now(), i ? "queued" : "working", Date.now() + 60_000);
  try {
    const first = await post();
    assert.equal(first.status, 202, JSON.stringify(first.json));
    assert.deepEqual(first.json.jobs.map((j: any) => j.variant), platforms);
    assert.equal(count(), 8);
    const retry = await post();
    assert.equal(retry.status, 202, JSON.stringify(retry.json));
    assert.deepEqual(retry.json.jobs.map((j: any) => j.id), first.json.jobs.map((j: any) => j.id));
    assert.equal(count(), 8);
    assert.equal((await call(bob, "POST", `/bots/${aBot.id}/studio-mp4-batch`, { name, version, platforms })).status, 404);
  } finally {
    q.run("DELETE FROM studio_exports WHERE bot=? AND (id LIKE 'reserved-%' OR project=?)", aBot.id, name);
  }
});

test("migration 31 keeps every existing export and adds the platform to its key", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const file = join(process.env.DATA_DIR!, "migrate.db");
  migrate(db, file, MIGRATIONS.filter(m => m.version <= 30));
  db.exec("INSERT INTO users (id, email, name, pass_hash, created_at) VALUES ('u','u@x','U','h',0)");
  db.exec("INSERT INTO bots (id, user_id, kind, name, shape, color, members, created_at, updated_at) VALUES ('b','u','agent','B','pebble','indigo','[]',0,0)");
  db.exec(`INSERT INTO studio_exports(id,bot,generation,project,version,thread,narration,language,locale,story,state,file,updated)
    VALUES('e1','b',1,'p',3,0,0,'fr','fr','{"title":"T"}','ready','{"path":"exports/T.mp4"}',5)`);
  migrate(db, file);
  const row = db.prepare("SELECT * FROM studio_exports WHERE id='e1'").get() as Record<string, unknown>;
  assert.equal(row.state, "ready");
  assert.equal(row.file, '{"path":"exports/T.mp4"}');
  assert.equal(row.variant, "");
  db.exec(`INSERT INTO studio_exports(id,bot,generation,project,version,thread,narration,language,locale,story,updated,variant)
    VALUES('e2','b',1,'p',3,0,0,'fr','fr','{}',6,'tiktok')`);
  assert.throws(() => db.exec(`INSERT INTO studio_exports(id,bot,generation,project,version,thread,narration,language,locale,story,updated,variant)
    VALUES('e3','b',1,'p',3,0,0,'fr','fr','{}',7,'tiktok')`), /UNIQUE/);
});

test("the bot's video_studio_from_rush goes through the same background queue as the editor", async () => {
  const { rushToolRun } = await import("../src/studiorushtool.js");
  storeBytes(aBot.id, "uploads", "parole.mp4", Buffer.from("mp4"));
  const ctx = { bot: aBot, user: alice, depth: 0, signal: new AbortController().signal, origin: "user" } as never;
  // A long wait: the tool says the job goes on in the background instead of blocking the turn.
  let release!: () => void;
  hold = new Promise(r => { release = r; });
  const waiting = await rushToolRun(ctx, { file: "uploads/parole.mp4" }, 50);
  assert.match(String(waiting.content), /still being read in the background/);
  const row = q.get<{ kind: string; state: string; input: string }>("SELECT kind, state, input FROM studio_tasks WHERE kind='rush' ORDER BY created DESC LIMIT 1")!;
  assert.equal(row.kind, "rush");
  assert.equal(JSON.parse(row.input).rush.file, "uploads/parole.mp4");
  // A second analysis while one runs is refused with the queue's own message (one rush job at a time per account).
  assert.match(String((await rushToolRun(ctx, { file: "uploads/parole.mp4", start_seconds: 1 }, 50)).content), /déjà en cours/);
  release(); hold = null;
  // Whisper is not set up here: the job fails and the tool relays the reason.
  await until(() => q.get<{ state: string }>("SELECT state FROM studio_tasks WHERE kind='rush' ORDER BY created DESC LIMIT 1")!.state === "failed", "the rush job");
  const failed = await rushToolRun(ctx, { file: "uploads/parole.mp4", duration_seconds: 4 }, 5000);
  assert.equal(failed.isError, true);
  assert.match(String(failed.content), /transcription/i);
  assert.equal(calls.filter(c => c === "rush").length >= 2, true, "both runs went through the desktop runner of the queue");
});
