import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Tripo production connector (src/tripo): offline only — fetch is mocked, no key is real, nothing is spent.
const DATA = mkdtempSync(path.join(tmpdir(), "sklubot-tripo-"));
process.env.DATA_DIR = DATA;
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["TRIPO_API_KEY", "TRIPO_MODE", "TRIPO_MAX_CREDITS_PER_RUN", "TRIPO_MAX_CREDITS_TOTAL"]) delete process.env[k];
const VIEWS_DIR = path.join(DATA, "views");
process.env.TRIPO_VIEWS_DIR = VIEWS_DIR;

const { BOULE_PRESET, cleanParams, estimateCredits, H35, requestHash, TripoParamError } = await import("../src/tripo/costs.js");
const { realTripoApi, simulatedTripoApi, redact, TripoError, placeholderGlb } = await import("../src/tripo/client.js");
const { createTripoService, jsonFileStore, TripoRefusal } = await import("../src/tripo/service.js");
import type { TripoApi } from "../src/tripo/client.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
function makeViews(character: string, views = ["front", "left", "back", "right"]) {
  const dir = path.join(VIEWS_DIR, character, "views");
  mkdirSync(dir, { recursive: true });
  views.forEach((v, i) => writeFileSync(path.join(dir, `${v}.png`), Buffer.concat([PNG, Buffer.from([i])])));
}
makeViews("boule-01");
makeViews("solo", ["front"]);

const FAKE_KEY = "tsk_TESTKEY_never_real_0123456789";
let n = 0;
function service(api: TripoApi, over: Record<string, unknown> = {}) {
  const dir = mkdtempSync(path.join(DATA, "svc-"));
  const svc = createTripoService(jsonFileStore(path.join(dir, `ledger-${++n}.json`)), () => api, {
    mode: "simulation", maxCreditsPerRun: 75, maxCreditsTotal: 300, outDir: path.join(dir, "out"), viewsDir: VIEWS_DIR, ...over,
  } as any);
  return svc;
}
async function rejects(p: Promise<unknown>, re: RegExp, status?: number) {
  try { await p; } catch (e) {
    assert.ok(e instanceof TripoRefusal || e instanceof TripoError, `unexpected ${(e as Error).message}`);
    assert.match((e as Error).message, re);
    assert.ok((e as { remedy: string }).remedy.length > 3, "every refusal carries a remedy");
    if (status !== undefined) assert.equal((e as InstanceType<typeof TripoRefusal>).status, status);
    return e;
  }
  assert.fail(`expected a refusal matching ${re}`);
}
/** A mocked fetch that records every request and answers from a script. */
function mockFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  return { calls, fetchImpl: async (url: string, init: RequestInit = {}) => { calls.push({ url, init }); return handler(url, init); } };
}
const ok = (data: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify({ code: 0, data }), { status: 200, headers });
const err = (status: number, code: number, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ code, status: "error", message, suggestion: "wait", request_id: "req-1" }), { status, headers });

test("cost table: H3.5 credits from the documentation; Boule 01 target = 75 credits ($0.75)", () => {
  const cases: [Record<string, unknown>, number][] = [
    [{ texture: false, geometry_quality: "standard" }, 30], [{ texture: false, geometry_quality: "detailed" }, 45],
    [{ texture_quality: "standard" }, 40], [{ texture_quality: "standard", geometry_quality: "detailed" }, 55],
    [{ texture_quality: "fast" }, 40], [{ texture_quality: "fast", geometry_quality: "detailed" }, 55],
    [{ texture_quality: "detailed" }, 50], [{ texture_quality: "detailed", geometry_quality: "detailed" }, 65],
    [{ texture_quality: "extreme" }, 60], [{ texture_quality: "extreme", geometry_quality: "detailed" }, 75],
    [{ texture: false, pbr: false, generate_parts: true, geometry_quality: "detailed" }, 75],
  ];
  for (const [p, credits] of cases) assert.equal(estimateCredits(cleanParams({ model: H35, ...p })).credits, credits, JSON.stringify(p));
  const boule = estimateCredits(BOULE_PRESET);
  assert.deepEqual([boule.credits, boule.usd], [75, 0.75]);
  assert.equal(estimateCredits(cleanParams({ model: "v3.1-20260211" })).credits, null, "no documented price → unknown, never guessed");
});

test("parameters: only documented keys and values; generate_parts needs texture=false and pbr=false; upscale needs v3.5 texture", () => {
  assert.throws(() => cleanParams({ model: H35, quad: true }), TripoParamError);
  assert.throws(() => cleanParams({ model: H35, smart_low_poly: true }), TripoParamError);
  assert.throws(() => cleanParams({ model: "v9" }), /n'est pas une valeur documentée/);
  assert.throws(() => cleanParams({ model: H35, generate_parts: true }), /texture=false et pbr=false/);
  assert.throws(() => cleanParams({ model: H35, generate_parts: true, texture: false }), /1004/);
  assert.throws(() => cleanParams({ model: H35, upscale: true, texture_version: "v3.0-20250812" }), /upscale/);
  assert.doesNotThrow(() => cleanParams({ model: H35, upscale: true, texture_version: "v3.5-20260815" }));
  assert.equal(requestHash({ front: "a" }, cleanParams({ model: H35, pbr: true, texture: true })), requestHash({ front: "a" }, cleanParams({ texture: true, pbr: true, model: H35 })), "key order does not change the hash");
});

test("simulation: full flow without a single network call, a placeholder GLB and zero credits", async (t) => {
  const fetchSpy = t.mock.method(globalThis, "fetch", () => { throw new Error("network forbidden in simulation"); });
  const svc = service(simulatedTripoApi());
  const p = await svc.prepare({ character: "boule-01", params: BOULE_PRESET });
  assert.equal(p.task.state, "awaiting_confirmation");
  assert.equal(p.estimate.credits, 75);
  assert.equal(p.task.inputs.length, 4);
  let task = await svc.confirm(p.task.id, p.confirmToken);
  assert.equal(task.state, "submitted");
  assert.match(task.tripoTaskId!, /^sim-task-/);
  for (let i = 0; i < 5 && task.state !== "success"; i++) task = await svc.poll(task.id, true);
  assert.equal(task.state, "success");
  assert.equal(task.creditsConsumed, 0);
  const glb = readFileSync(task.files.model!);
  assert.equal(glb.subarray(0, 4).toString(), "glTF");
  assert.ok(glb.length < 2048, "tiny placeholder");
  assert.ok(existsSync(task.files.render!));
  const doc = JSON.parse(readFileSync(task.files.params!, "utf8"));
  assert.match(doc.note, /SIMULATION/);
  assert.equal(doc.params.texture_quality, "extreme");
  assert.equal(fetchSpy.mock.callCount(), 0);
  assert.equal(svc.spentCredits(), 0, "simulation never counts against the caps");
});

test("a launch requires the confirmation token of the estimate, before it expires", async () => {
  let clock = 1_000_000;
  const svc = service(simulatedTripoApi(), { now: () => clock, confirmTtlMs: 60_000 });
  const p = await svc.prepare({ character: "boule-01", params: BOULE_PRESET });
  await rejects(svc.confirm(p.task.id, "0".repeat(32)), /Jeton de confirmation incorrect/, 403);
  await rejects(svc.confirm(p.task.id, ""), /incorrect/, 403);
  clock += 61_000;
  await rejects(svc.confirm(p.task.id, p.confirmToken), /expirée/, 409);
  assert.equal(svc.list().find((x) => x.id === p.task.id)!.tripoTaskId, null, "nothing launched");
  assert.ok(!("confirmHash" in svc.list()[0]), "the token's hash is never listed");
});

/** A real-mode client behind a mocked fetch: balance, uploads, create, task, downloads. */
function realStack(opts: { balance?: number; create?: () => Response; task?: (n: number) => Response; download?: (url: string, n: number) => Response } = {}) {
  let tasks = 0, downloads = 0;
  const m = mockFetch((url) => {
    if (url.endsWith("/account/balance")) return ok({ balance: opts.balance ?? 500, frozen: 0, currency: "USD", balance_amount: 5, frozen_amount: 0 });
    if (url.endsWith("/files")) return ok({ file_token: `ft-${Math.random().toString(36).slice(2, 8)}` });
    if (url.endsWith("/generation/multiview-to-model")) return opts.create?.() ?? ok({ task_id: "task-123" });
    if (url.includes("/tasks/")) return opts.task?.(++tasks) ?? ok({ status: "success", progress: 100, output: { model_url: "https://cdn.example/model.glb", rendered_image_url: "https://cdn.example/render.png" }, credits_consumed: 75, cost_amount: 0.75 });
    if (url.startsWith("https://cdn.example/")) return opts.download?.(url, ++downloads) ?? new Response(url.endsWith(".glb") ? placeholderGlb() : PNG);
    return new Response("unexpected", { status: 500 });
  });
  const api = realTripoApi(FAKE_KEY, { fetchImpl: m.fetchImpl, sleep: async () => {} });
  return { m, api };
}

test("real mode (mocked): caps per run and in total refuse before any spending, and the balance is checked", async () => {
  const { m, api } = realStack();
  await rejects(service(api, { mode: "real", maxCreditsPerRun: 50 }).prepare({ character: "boule-01", params: BOULE_PRESET }), /plafond par génération \(50\)/, 402);
  await rejects(service(api, { mode: "real" }).prepare({ character: "boule-01", params: BOULE_PRESET, maxCredits: 60 }), /plafond par génération \(60\)/, 402);
  await rejects(service(api, { mode: "real", maxCreditsTotal: 70 }).prepare({ character: "boule-01", params: BOULE_PRESET }), /Plafond total/, 402);
  await rejects(service(api, { mode: "real" }).prepare({ character: "boule-01", params: { model: "v3.1-20260211" } }), /coût de ce modèle n'est pas connu/);
  assert.equal(m.calls.filter((c) => !c.url.endsWith("/account/balance")).length, 0, "no upload, no task");
  const poor = realStack({ balance: 40 });
  await rejects(service(poor.api, { mode: "real" }).prepare({ character: "boule-01", params: BOULE_PRESET }), /Solde Tripo insuffisant : 40/, 402);
  assert.deepEqual(poor.m.calls.map((c) => c.url.replace(/^.*\/v3/, "")), ["/account/balance"]);
  await rejects(service(api).prepare({ character: "solo", params: BOULE_PRESET }), /au moins deux vues/);
  await rejects(service(api).prepare({ character: "../etc", params: BOULE_PRESET }), /invalide/);
});

test("real mode (mocked): the documented body, the key only to openapi.tripo3d.ai, downloads without it, credits recorded", async () => {
  const { m, api } = realStack();
  const svc = service(api, { mode: "real" });
  const p = await svc.prepare({ character: "boule-01", params: BOULE_PRESET });
  let task = await svc.confirm(p.task.id, p.confirmToken);
  task = await svc.poll(task.id, true);
  assert.equal(task.state, "success");
  assert.equal(task.creditsConsumed, 75);
  assert.equal(readFileSync(task.files.model!).subarray(0, 4).toString(), "glTF");
  const create = m.calls.find((c) => c.url.endsWith("/generation/multiview-to-model"))!;
  const sent = JSON.parse(String(create.init.body));
  assert.equal(sent.model, "v3.5-20261108");
  assert.deepEqual(sent.inputs.map((o: Record<string, string>) => Object.keys(o)[0]), ["front", "left", "back", "right"]);
  assert.deepEqual([sent.geometry_quality, sent.texture_quality, sent.pbr, sent.texture_version], ["detailed", "extreme", true, "v3.5-20260815"]);
  for (const c of m.calls) {
    const auth = (c.init.headers as Record<string, string> | undefined)?.authorization;
    if (c.url.startsWith("https://openapi.tripo3d.ai/v3/")) assert.equal(auth, `Bearer ${FAKE_KEY}`);
    else assert.equal(auth, undefined, `no key sent to ${c.url}`);
  }
  assert.equal(svc.spentCredits(), 75);
});

test("duplicates: the same views + parameters never launch a second paid task, unless « nouvelle tentative »", async () => {
  const { m, api } = realStack({ task: () => ok({ status: "running", progress: 40 }) });
  const svc = service(api, { mode: "real" });
  const p = await svc.prepare({ character: "boule-01", params: BOULE_PRESET });
  // A second estimate before confirming replaces the first (its token stops working).
  const p2 = await svc.prepare({ character: "boule-01", params: BOULE_PRESET });
  await rejects(svc.confirm(p.task.id, p.confirmToken), /n'attend pas de confirmation/, 409);
  await svc.confirm(p2.task.id, p2.confirmToken);
  const e = await rejects(svc.prepare({ character: "boule-01", params: BOULE_PRESET }), /déjà en cours/, 409) as InstanceType<typeof TripoRefusal>;
  assert.equal((e.extra.existing as { id: string }).id, p2.task.id);
  assert.equal(m.calls.filter((c) => c.url.endsWith("/multiview-to-model")).length, 1);
  // Different parameters are a different request.
  await svc.prepare({ character: "boule-01", params: { ...BOULE_PRESET, texture_quality: "detailed" } });
  const again = await svc.prepare({ character: "boule-01", params: BOULE_PRESET, retry: true });
  assert.equal(again.task.attempt, 2);
  await svc.confirm(again.task.id, again.confirmToken);
  assert.equal(m.calls.filter((c) => c.url.endsWith("/multiview-to-model")).length, 2);
});

test("retry rules: 429/2000 and 1007 honour Retry-After; 1004, 2010 and 2008 are never retried", async () => {
  const waits: number[] = [];
  let calls = 0;
  const api = realTripoApi(FAKE_KEY, {
    sleep: async (ms) => { waits.push(ms); },
    fetchImpl: async () => (++calls < 3 ? err(429, 2000, "concurrency", { "retry-after": "7" }) : ok({ balance: 1, frozen: 0 })),
  });
  assert.equal((await api.balance()).balance, 1);
  assert.deepEqual(waits, [7000, 7000]);
  calls = 0; waits.length = 0;
  const rl = realTripoApi(FAKE_KEY, { sleep: async (ms) => { waits.push(ms); }, fetchImpl: async () => (++calls < 2 ? err(429, 1007, "rate", { "retry-after": "2" }) : ok({ task_id: "t" })) });
  assert.equal(await rl.createMultiview(BOULE_PRESET, { front: "a", back: "b" }), "t");
  assert.deepEqual(waits, [2000]);
  for (const [status, code, re] of [[400, 1004, /1004/], [403, 2010, /Solde Tripo insuffisant/], [400, 2008, /contenu/]] as const) {
    let count = 0;
    const once = realTripoApi(FAKE_KEY, { sleep: async () => {}, fetchImpl: async () => { count++; return err(status, code, "no"); } });
    const e = await rejects(once.createMultiview(BOULE_PRESET, { front: "a", back: "b" }), re) as InstanceType<typeof TripoError>;
    assert.equal(count, 1, `code ${code} not retried`);
    assert.equal(e.retryable, false);
  }
});

test("a refused launch (2010) is recorded with a remedy and does not block a later attempt", async () => {
  const { api } = realStack({ create: () => err(403, 2010, "insufficient") });
  const svc = service(api, { mode: "real" });
  const p = await svc.prepare({ character: "boule-01", params: BOULE_PRESET });
  await rejects(svc.confirm(p.task.id, p.confirmToken), /Solde Tripo insuffisant/);
  const rec = svc.list().find((x) => x.id === p.task.id)!;
  assert.equal(rec.state, "error");
  assert.match(rec.remedy!, /Recharge/);
  assert.equal(svc.spentCredits(), 0);
  await svc.prepare({ character: "boule-01", params: BOULE_PRESET }); // not a duplicate: nothing was created
});

test("downloads: an expired link (403) is asked again from Tripo; failed tasks are not charged", async () => {
  const { m, api } = realStack({
    task: (k) => ok({ status: "success", progress: 100, output: { model_url: `https://cdn.example/m${k}.glb`, rendered_image_url: `https://cdn.example/r${k}.png` }, credits_consumed: 75 }),
    download: (url) => (url.includes("m1.glb") ? new Response("expired", { status: 403 }) : new Response(url.endsWith(".glb") ? placeholderGlb() : PNG)),
  });
  const svc = service(api, { mode: "real" });
  const p = await svc.prepare({ character: "boule-01", params: BOULE_PRESET });
  const task = await svc.poll((await svc.confirm(p.task.id, p.confirmToken)).id, true);
  assert.ok(task.files.model && task.files.render);
  assert.ok(m.calls.some((c) => c.url.endsWith("m2.glb")), "fresh link used");
  const failing = realStack({ task: () => ok({ status: "failed", progress: 10, error_code: 5000, error_message: "boom" }) });
  const svc2 = service(failing.api, { mode: "real" });
  const p2 = await svc2.prepare({ character: "boule-01", params: BOULE_PRESET });
  const t2 = await svc2.poll((await svc2.confirm(p2.task.id, p2.confirmToken)).id, true);
  assert.equal(t2.state, "failed");
  assert.equal(t2.creditsConsumed, 0);
  assert.equal(svc2.spentCredits(), 0);
  await svc2.prepare({ character: "boule-01", params: BOULE_PRESET }); // a failed task does not block a new one
});

test("resume after a restart: a cut upload becomes « interrupted » (and blocks duplicates); pending tasks are followed again", async () => {
  const dir = mkdtempSync(path.join(DATA, "resume-"));
  const store = jsonFileStore(path.join(dir, "ledger.json"));
  const cfg = { mode: "simulation" as const, maxCreditsPerRun: 75, maxCreditsTotal: 300, outDir: path.join(dir, "out"), viewsDir: VIEWS_DIR };
  const before = createTripoService(store, () => simulatedTripoApi(), cfg);
  const p = await before.prepare({ character: "boule-01", params: BOULE_PRESET });
  const launched = await before.confirm(p.task.id, p.confirmToken);
  const p2 = await before.prepare({ character: "boule-01", params: { ...BOULE_PRESET, texture_quality: "fast" } });
  store.update(p2.task.id, { state: "uploading", confirmHash: null });
  // "Restart": a new service over the same ledger, a fresh API that knows nothing.
  const after = createTripoService(store, () => simulatedTripoApi({ stepsToSuccess: 1 }), cfg);
  assert.deepEqual(after.resume(), { polled: 1, interrupted: 1 });
  assert.equal(after.list().find((x) => x.id === p2.task.id)!.state, "interrupted");
  await rejects(after.prepare({ character: "boule-01", params: { ...BOULE_PRESET, texture_quality: "fast" } }), /déjà en cours \(état interrupted\)/, 409);
  assert.equal(await after.tick(), 1);
  const done = after.list().find((x) => x.id === launched.id)!;
  assert.equal(done.state, "success");
  assert.ok(done.files.model);
});

test("polling backs off, and stops at the timeout without cancelling (a manual refresh resumes)", async () => {
  let clock = 1_000;
  const svc = service(simulatedTripoApi({ stepsToSuccess: 1000 }), { now: () => clock, pollTimeoutMs: 600_000 });
  const p = await svc.prepare({ character: "boule-01", params: BOULE_PRESET });
  let t = await svc.confirm(p.task.id, p.confirmToken);
  t = await svc.poll(t.id);
  const first = t.nextPollAt - clock;
  clock = t.nextPollAt; t = await svc.poll(t.id);
  assert.ok(t.nextPollAt - clock > first, "longer wait each time");
  assert.equal((await svc.poll(t.id)).pollCount, t.pollCount, "not polled before nextPollAt");
  clock += 700_000;
  t = await svc.poll(t.id);
  assert.equal(t.state, "timeout");
  assert.equal(await svc.tick(), 0, "no automatic polling after the timeout");
  t = await svc.poll(t.id, true);
  assert.notEqual(t.state, "timeout");
});

test("the key never appears in errors (redacted), even when the upstream echoes it", async () => {
  const api = realTripoApi(FAKE_KEY, { sleep: async () => {}, fetchImpl: async () => err(401, 1002, `bad key ${FAKE_KEY} / Authorization: Bearer ${FAKE_KEY}`) });
  const e = await rejects(api.balance(), /Tripo a répondu 401/) as Error;
  assert.ok(!e.message.includes(FAKE_KEY) && !(e as InstanceType<typeof TripoError>).remedy.includes(FAKE_KEY));
  const net = realTripoApi(FAKE_KEY, { fetchImpl: async () => { throw new Error(`socket ${FAKE_KEY}`); } });
  const e2 = await rejects(net.balance(), /injoignable/) as Error;
  assert.ok(!e2.message.includes(FAKE_KEY));
  assert.equal(redact(`x ${FAKE_KEY} y`, FAKE_KEY), "x [clé masquée] y");
});

// ── Routes (owner only) ──────────────────────────────────────────────────────────────────────────────────────────
const { api } = await import("../src/routes.js");
const { setTripoApiForTests } = await import("../src/tripo/server.js");
const jars: Record<string, string> = { a: "", b: "" };
async function call(who: "a" | "b" | null, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", ...(who ? { cookie: jars[who] } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && who) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* binary */ }
  return { status: res.status, text, json };
}

test("routes: owner only (404 for anyone else, 401 without a session), full simulated flow, no key anywhere", async (t) => {
  const logs: string[] = [];
  for (const k of ["log", "error", "warn"] as const) t.mock.method(console, k, (...a: unknown[]) => { logs.push(a.map(String).join(" ")); });
  await call("a", "POST", "/auth/signup", { email: "owner@example.com", password: "password123" });
  await call("b", "POST", "/auth/signup", { email: "other@example.com", password: "password123" });
  process.env.TRIPO_API_KEY = FAKE_KEY; // present, but the mode stays simulation
  assert.equal((await call(null, "GET", "/tripo/status")).status, 401);
  for (const [m, u] of [["GET", "/tripo/status"], ["GET", "/tripo/tasks"], ["GET", "/tripo/balance"], ["POST", "/tripo/estimate"], ["POST", "/tripo/confirm"], ["GET", "/tripo/file?id=x"]] as const)
    assert.equal((await call("b", m, u, m === "POST" ? { character: "boule-01" } : undefined)).status, 404, `${m} ${u} for a stranger`);
  const status = await call("a", "GET", "/tripo/status");
  assert.equal(status.json.mode, "simulation");
  assert.equal(status.json.keyPresent, true);
  assert.deepEqual(status.json.caps, { perRun: 75, total: 300 });
  const est = await call("a", "POST", "/tripo/estimate", { character: "boule-01" });
  assert.equal(est.status, 200, est.text);
  assert.equal(est.json.estimate.credits, 75);
  assert.equal((await call("a", "POST", "/tripo/confirm", { id: est.json.task.id, token: "nope" })).status, 403);
  const conf = await call("a", "POST", "/tripo/confirm", { id: est.json.task.id, token: est.json.confirmToken });
  assert.equal(conf.json.task.state, "submitted");
  let task = conf.json.task;
  for (let i = 0; i < 5 && task.state !== "success"; i++) task = (await call("a", "POST", "/tripo/refresh", { id: task.id })).json.task;
  assert.equal(task.state, "success");
  assert.ok(task.files.model.startsWith(path.join(DATA, "tripo")), "downloads go to the data dir");
  const file = await call("a", "GET", `/tripo/file?id=${task.id}&kind=model`);
  assert.equal(file.status, 200);
  assert.equal(file.text.slice(0, 4), "glTF");
  const dup = await call("a", "POST", "/tripo/estimate", { character: "boule-01" });
  assert.equal(dup.status, 409);
  assert.match(dup.json.remedy, /nouvelle tentative/);
  const tasks = await call("a", "GET", "/tripo/tasks");
  for (const r of [status, est, conf, dup, tasks, await call("a", "GET", "/tripo/balance"), await call("a", "GET", "/tripo/characters")]) assert.ok(!r.text.includes(FAKE_KEY), "no key in a response");
  // Real mode without a key: « non configuré », cleanly.
  delete process.env.TRIPO_API_KEY; process.env.TRIPO_MODE = "real";
  const s2 = await call("a", "GET", "/tripo/status");
  assert.deepEqual([s2.json.configured, s2.json.mode], [false, "real"]);
  const e2 = await call("a", "POST", "/tripo/estimate", { character: "boule-01" });
  assert.equal(e2.status, 503);
  assert.equal(e2.json.code, "not_configured");
  // Real mode with a mocked Tripo whose errors echo the key: still never in a response nor a log.
  process.env.TRIPO_API_KEY = FAKE_KEY;
  setTripoApiForTests(() => realTripoApi(FAKE_KEY, { sleep: async () => {}, fetchImpl: async () => err(500, 9999, `oops ${FAKE_KEY}`) }));
  const e3 = await call("a", "POST", "/tripo/estimate", { character: "boule-01", params: { ...BOULE_PRESET, texture_quality: "fast" } });
  assert.equal(e3.status, 502);
  assert.ok(!e3.text.includes(FAKE_KEY));
  setTripoApiForTests(null);
  delete process.env.TRIPO_MODE; delete process.env.TRIPO_API_KEY;
  assert.ok(!logs.some((l) => l.includes(FAKE_KEY)), "no key in the logs");
});
