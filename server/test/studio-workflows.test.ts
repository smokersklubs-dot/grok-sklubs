import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { Card } from "../src/shared.js";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-workflows-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "workflow-tests-local-secret-000000";
process.env.NO_SCHEDULER = "1";
process.env.HOSTED_MODE = "0";
process.env.DEFAULT_MODEL = "workflow-test:review";
const { users, bots, rows } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { claimExport, enqueueExport, drainExports, ownedExport } = await import("../src/studioqueue.js");
const { storeBytes, resolveInWorkspace } = await import("../src/computer.js");
const { storyFor, videoStudioTool, updateVideoStudio } = await import("../src/videostudio.js");
const { studioTechniques } = await import("../src/studiotechniques.js");
const { timelineComposition } = await import("../src/studiomotion.js");
const { videoWorkflowTool } = await import("../src/videoworkflows.js");
const { productionPhases } = await import("../src/videoproduction.js");
const { masterLevel } = await import("../src/studioproductionsettings.js");
const { pageFiles, pageVersions } = await import("../src/pagefiles.js");
const { reviewChanges, parseReview } = await import("../src/peerreview.js");
const { registerProvider } = await import("../src/llm/index.js");
const { snapRunner } = await import("../src/snapshots.js");
const { registerGithubActivity } = await import("../src/githubactivity.js");
const { githubActionsRead } = await import("../src/connectors.js");
const owner = users.create("workflow@example.test", "User", "unused", "fr");
const bot = bots.create(owner.id, { name: "Author", model: "workflow-test:review" });
const peer = bots.create(owner.id, { name: "Reviewer", model: "workflow-test:review" });
const other = users.create("other@example.test", "Other", "unused", "en");
const story = {
  title: "T",
  aspect: "wide",
  audio: "",
  muted: false,
  offset: 0,
  scenes: [{ text: "Hello", style: "type", seconds: 1, media: "" }],
};
let reviewPrompt = "";
registerProvider({
  id: "workflow-test",
  label: "test",
  available: () => true,
  models: ["review"],
  async runTurn(req) {
    if (req.system.includes("Independently review")) {
      assert.equal(req.tools.length, 0);
      reviewPrompt = JSON.stringify(req.messages);
    }
    return {
      content: [{ type: "text", text: JSON.stringify({ verdict: "approved", reason: "Observed diff." }) }],
      stopReason: "end",
      model: "review",
      usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 },
    };
  },
});

test("all supplied production skills open in two accounts without installing them into individual bots", async () => {
  const unrelated = bots.create(other.id, { name: "Video user", model: "workflow-test:review" });
  const ids = [...Object.values(productionPhases).flatMap(phase => phase.skills)];
  assert.equal(new Set(ids).size, 25);
  assert.ok(ids.includes("skill-distill"));
  for (const [user, accountBot] of [[owner, bot], [other, unrelated]] as const) {
    const context = { bot: accountBot, user, depth: 0, signal: new AbortController().signal };
    const catalog = await videoWorkflowTool.run({}, context);
    assert.match(catalog.content, /direction, montage, validation, livraison, integration/);
    for (const phase of Object.keys(productionPhases)) {
      const guide = await videoWorkflowTool.run({ phase }, context);
      assert.equal(guide.isError, undefined);
      assert.ok(guide.content.length > 200);
    }
    for (const skill_id of [...ids, "guidelines-composants-web", "lessons-mon-travail"]) {
      const skill = await videoWorkflowTool.run({ skill_id }, context);
      assert.equal(skill.isError, undefined, skill_id);
      assert.ok(skill.content.length > 300, skill_id);
    }
    for (const skill_file of ["media.py.txt","workflow.md","grille.mjs","edit.py.txt","composition.md","samples.py.txt","orchestra.py.txt"]) {
      const file = await videoWorkflowTool.run({skill_id:"montage-usine", skill_file}, context);
      assert.ok(!file.isError && file.content.length > 300, skill_file);
    }
    const helper = await videoWorkflowTool.run({ skill_id: "skill-distill", skill_file: "verifier-export.mjs" }, context);
    assert.equal(helper.isError, undefined);
    assert.match(helper.content, /ffprobe/);
    const missing = await videoWorkflowTool.run({ skill_id: "skill-distill", skill_file: "../NOTICE" }, context);
    assert.equal(missing.isError, true);
    assert.equal((await videoWorkflowTool.run({ skill_id: "../secret" }, context)).isError, true);
  }
});

test("studio preserves valid render treatments and accepts old projects", () => {
  const mix = { gainDb: -6, fadeIn: .5, fadeOut: .5 };
  assert.equal(storyFor(bot.id, story)?.mix, undefined);
  const updated = storyFor(bot.id, { ...story, captionStyle: "contrast", mix });
  assert.equal(updated?.captionStyle, "contrast");
  assert.deepEqual(updated?.mix, mix);
  assert.equal(storyFor(bot.id, { ...story, mix: { ...mix, gainDb: 7 } }), null);
  assert.equal(storyFor(bot.id, { ...story, captionStyle: "unknown" }), null);
  assert.equal(masterLevel(mix, 1, 0), 0);
  assert.equal(masterLevel(mix, 1, .5), Math.pow(10, -6 / 20));
  assert.equal(masterLevel(mix, 1, 1), 0);
  assert.equal(masterLevel({ ...mix, fadeIn: 4, fadeOut: 4 }, 1, .5), Math.pow(10, -6 / 20));
  const composition = timelineComposition({ type: "timeline", design: "editorial", start: 0, end: 1, title: "Test", steps: ["One", "Two"] }, "wide");
  assert.match(composition, /class="hf-track hf-editorial"/);
});

test("interrupted exports are reclaimed, deduplicated and delivered once", async () => {
  const put = () => enqueueExport(bot, "artifact", 1, 0, false, "fr", "fr", story);
  const first = put();
  assert.equal(put().id, first.id);
  assert.equal(ownedExport(peer, first.id), null);
  const dead = claimExport();
  assert.equal(dead?.id, first.id);
  assert.equal(claimExport(), undefined);
  q.run("UPDATE studio_exports SET expires=0 WHERE id=?", first.id);
  let calls = 0;
  drainExports(async () => {
    calls++;
    return storeBytes(bot.id, "exports", "test.mp4", Buffer.from("test"));
  });
  for (let i = 0; i < 100 && ownedExport(bot, first.id)?.state !== "ready"; i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls, 1);
  assert.equal(put().state, "ready");
  assert.equal(q.get<{ n: number }>("SELECT attempts n FROM studio_exports WHERE id=?", first.id)?.n, 2);
  assert.equal(
    rows.list(bot.id, bot.generation).filter((r) => r.body.kind === "message" && r.body.attachments?.length)
      .length,
    1,
  );
});
test("Amethyst has an offline guide and creates an editable portrait project without installing a bot skill", async () => {
  const context = { bot, user: owner, depth: 0, signal: new AbortController().signal, origin: "user" };
  const args = { id: "amethyst", source_page: 1 };
  const guide = await videoWorkflowTool.run(args, context);
  assert.match(String(guide.content), /Final Phase/);
  assert.equal((await videoWorkflowTool.run({ ...args, source_page: 2 }, context)).isError, true);
  const scenes = [{ text: "Notre studio", seconds: 2, technique: "amethyst", style: "editorial" }];
  const created = await videoStudioTool.run({ title: "Affiche", scenes }, context);
  const name = String(created.content).match(/artifact-video-[a-f0-9-]{36}/)?.[0];
  assert.ok(name);
  const file = "artifacts/" + name + ".html";
  const data = JSON.parse(pageFiles.get(bot.id, file, "studio.json")!);
  assert.equal(data.aspect, "vertical");
  assert.equal(data.scenes[0].technique, "amethyst");
  assert.equal(pageFiles.get(peer.id, file, "studio.json"), null);
});
test("a truncated export is not delivered as a cached success and can be rebuilt once", async () => {
  const put = () => enqueueExport(bot, "recovery", 3, 0, false, "fr", "fr", story);
  const { id } = put();
  let calls = 0;
  const render = async () => {
    drainExports(async () => storeBytes(bot.id, "exports", "sample-" + ++calls + ".mp4", Buffer.alloc(96)));
    for (let i = 0; i < 100 && ownedExport(bot, id)?.state !== "ready"; i++)
      await new Promise(resolve => setTimeout(resolve, 10));
    const status = ownedExport(bot, id);
    assert.ok(status?.file);
    return status.file.path;
  };
  const path = await render();
  assert.equal(put().state, "ready");
  truncateSync(resolveInWorkspace(bot.id, path), 7);
  const broken = ownedExport(bot, id);
  assert.equal(broken?.state, "failed");
  assert.equal(broken?.file, undefined);
  assert.equal(ownedExport(peer, id), null);
  assert.equal(put().state, "queued");
  assert.equal(put().id, id);
  assert.notEqual(await render(), path);
  assert.equal(put().state, "ready");
  assert.equal(calls, 2);
});
test("a replaced line belongs only to its speaker and its desktop", () => {
  const line = (speaker: string) => ({
    speaker,
    text: speaker,
    voice: "",
    path: storeBytes(bot.id, "audio", speaker + ".wav", Buffer.alloc(50)).path,
  });
  const one = line("Alice"),
    two = line("Bob"),
    next = line("Alice2");
  const cut = {
    ...story,
    scenes: [
      { ...story.scenes[0], speech: one },
      { ...story.scenes[0], speech: two },
    ],
  };
  assert.equal(storyFor(peer.id, cut), null);
  const mixed = storyFor(bot.id, cut)!;
  assert.equal(mixed.scenes[1].speech?.path, two.path);
  mixed.scenes[0].speech = next;
  assert.equal(storyFor(bot.id, mixed)?.scenes[1].speech?.path, two.path);
  assert.equal(
    storyFor(bot.id, {
      ...cut,
      scenes: [{ ...cut.scenes[0], speech: { ...one, path: "audio/../secret.wav" } }],
    }),
    null,
  );
});

test("the agent can create and revise a private project with a different animation on each shot", async () => {
  const scenes = studioTechniques.map(technique => ({ ...story.scenes[0], technique }));
  const context = { bot, user: owner, depth: 0, signal: new AbortController().signal, origin: "user" };
  const created = await videoStudioTool.run({ ...story, scenes }, context);
  assert.equal(created.isError, undefined);
  assert.ok(typeof created.content === "string");
  const name = created.content.match(/artifact-video-[a-f0-9-]{36}/)?.[0];
  assert.ok(name);
  const path = "artifacts/" + name + ".html";
  const saved = () => JSON.parse(pageFiles.get(bot.id, path, "studio.json")!);
  const sheet = pageFiles.get(bot.id, path, "production.md")!;
  assert.match(sheet, /Feuille de montage/);
  assert.match(sheet, /1\. 0 s → 1 s/);
  assert.match(sheet, /2\. 1 s → 2 s/);
  assert.deepEqual(saved().scenes, scenes);
  assert.equal(pageFiles.get(peer.id, path, "studio.json"), null);

  const version = pageVersions.list(bot.id, path)[0].id;
  const renamed = await updateVideoStudio.run({ name, version, title: "Animation" }, context);
  assert.equal(renamed.isError, undefined);
  assert.deepEqual(saved().scenes, scenes);
  assert.equal(storyFor(bot.id, { ...story, scenes: [{ ...scenes[0], technique: "unknown" }] }), null);
  assert.deepEqual(storyFor(bot.id, story)?.scenes, story.scenes);
});
test("HyperFrames motion is editable and isolated for each owner", async () => {
  const otherBot = bots.create(other.id, { name: "Second author", model: "workflow-test:review" });
  const motion = { type: "timeline", start: 0.1, end: 0.8, title: '<script>bad()</script>', steps: ["One", "Two"] };
  for (const [user, author] of [[owner, bot], [other, otherBot]] as const) {
    const context = { bot: author, user, depth: 0, signal: new AbortController().signal, origin: "user" };
    const made = await videoStudioTool.run({ ...story, motion }, context);
    assert.ok(typeof made.content === "string");
    const name = made.content.match(/artifact-video-[a-f0-9-]{36}/)?.[0];
    assert.ok(name);
    const path = "artifacts/" + name + ".html";
    assert.deepEqual(JSON.parse(pageFiles.get(author.id, path, "studio.json")!).motion, motion);
    const ownVersion = pageVersions.list(author.id, path)[0].id;
    const updated = { ...motion, start: 0.3, end: 1, title: "Revised" };
    assert.equal((await updateVideoStudio.run({ name, version: ownVersion, motion: updated }, context)).isError, undefined);
    assert.deepEqual(JSON.parse(pageFiles.get(author.id, path, "studio.json")!).motion, updated);
    assert.equal(pageFiles.get(author.id === bot.id ? otherBot.id : bot.id, path, "studio.json"), null);
  }
  assert.equal(storyFor(bot.id, { ...story, motion: { ...motion, end: 1.1 } }), null);
  assert.equal(storyFor(bot.id, { ...story, motion: { ...motion, steps: ["One"] } }), null);
  const html = timelineComposition({ ...motion, type: "timeline" }, "wide");
  assert.match(html, /data-duration="0.7"/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test("an independent bot sees a bounded diff and test evidence, with a verdict on the source card", async (t) => {
  const card: Extract<Card, { type: "files" }> = {
    type: "files",
    baseId: "before",
    snapId: "after",
    status: "available",
    more: 0,
    files: [
      { path: "changed.ts", change: "modified", added: 1, removed: 0, binary: false, oldSize: 8, newSize: 12 },
    ],
  };
  rows.append(bot, {
    kind: "step",
    callId: "test",
    tool: "run",
    label: "test",
    status: "done",
    args: { command: "npm test" },
    summary: "15 tests passed",
  });
  const row = rows.append(bot, { kind: "card", card });
  t.mock.method(snapRunner, "any", async () => ({
    code: 0,
    stdout: Buffer.from("+const answer = 42;"),
    stderr: "",
  }));
  const review = await reviewChanges(bot, peer, row, card, "fr");
  assert.equal(review.verdict, "approved");
  assert.match(reviewPrompt, /answer = 42/);
  assert.match(reviewPrompt, /15 tests passed/);
  const { startPeerReview, peerReviewStatus } = await import("../src/peerreviewstore.js");
  startPeerReview(bot, peer, row, card, "fr");
  for (let i = 0; i < 50 && peerReviewStatus(bot, row.seq).state === "working"; i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.equal(peerReviewStatus(bot, row.seq).review?.verdict, "approved");
  assert.equal(peerReviewStatus(peer, row.seq).state, "none");
  assert.doesNotMatch(JSON.stringify(rows.get(bot.id, row.generation, row.seq)), /Observed diff/);
  await assert.rejects(reviewChanges(bot, bot, row, card, "fr"));
  assert.equal(parseReview('{"verdict":"approved","reason":"ok"}', true).verdict, "inconclusive");
  assert.throws(() => parseReview("ok", false));
});
test("account-scoped GitHub watches open the same thread with the specific failing job and step", async (t) => {
  const app = new Hono<any>();
  let who = owner;
  app.use("*", async (c, next) => {
    c.set("user", who);
    await next();
  });
  registerGithubActivity(app, () => {});
  const seen: string[] = [];
  const run = {
    id: 17,
    name: "CI",
    head_branch: "feature",
    head_sha: "a".repeat(40),
    conclusion: "failure",
    updated_at: "2026-10-01",
    run_attempt: 1,
    pull_requests: [{ number: 3 }],
  };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).origin, "https://api.github.com");
    assert.equal(new Headers(init.headers).has("authorization"), false);
    seen.push(url);
    return Response.json(
      url.includes("/jobs?")
        ? {
            jobs: [
              { name: "linux", conclusion: "failure", steps: [{ name: "unit tests", conclusion: "failure" }] },
            ],
          }
        : url.endsWith("/17")
          ? run
          : { workflow_runs: [run] },
    );
  });
  const base = "/bots/" + bot.id + "/github-activity";
  const call = (p: string, body?: unknown) =>
    app.request(
      base + p,
      body
        ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
        : {},
    );
  assert.equal((await call("", { repo: "https://github.com/Example/App" })).status, 200);
  const feed = await (await call("/events")).json();
  assert.equal(feed.results[0].events[0].pr, 3);
  const first = await (await call("/explain", { repo: "example/app", run: 17 })).json();
  assert.ok(first.seq);
  assert.deepEqual(await (await call("/explain", { repo: "example/app", run: 17 })).json(), first);
  assert.ok(seen.some((s) => s.endsWith("/attempts/1/jobs?per_page=100")));
  assert.equal((await call("", { repo: "example/app", connector: "another-account" })).status, 400);
  await assert.rejects(githubActionsRead(other.id, "foreign", "example/app", "runs?per_page=1"));
  who = other;
  assert.equal((await call("/events")).status, 404);
  who = owner;
  await call("", { repo: "example/app", remove: true });
  assert.equal((await call("/explain", { repo: "example/app", run: 17 })).status, 404);
});

test("private Actions uses only the owning account's official connection and observes disconnect", async (t) => {
  const { seal } = await import("../src/auth.js");
  const { GITHUB_READ_URL } = await import("../src/githubapp.js");
  q.run(
    "INSERT INTO connectors(id,user_id,name,url,token_enc,auth,created_at) VALUES(?,?,?,?,?,?,?)",
    "github-test-connector",
    owner.id,
    "GitHub test",
    GITHUB_READ_URL,
    seal("synthetic-owner-credential"),
    "token",
    Date.now(),
  );
  let n = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    ++n;
    assert.equal(url, "https://api.github.com/repos/example/private/actions/runs?per_page=1");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer synthetic-owner-credential");
    assert.equal(init.redirect, "error");
    return Response.json({ workflow_runs: [] });
  });
  await assert.rejects(
    githubActionsRead(other.id, "github-test-connector", "example/private", "runs?per_page=1"),
  );
  await githubActionsRead(owner.id, "github-test-connector", "example/private", "runs?per_page=1");
  q.run("DELETE FROM connectors WHERE id=?", "github-test-connector");
  await assert.rejects(
    githubActionsRead(owner.id, "github-test-connector", "example/private", "runs?per_page=1"),
  );
  assert.equal(n, 1);
});
