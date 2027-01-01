import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPrivateLink } from "./check-private-link.mjs";
const env = {CONTABO_ORCHESTRATOR_HOST: "ollobu-preprod-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: "synthetic-only-" + "x".repeat(32)};
const baseline = {client: "qualification", models: ["venus"], model: "venus", engine_reachable: true, active: 0, queued: 0};
const response = (status, data) => ({status, json: async () => data});
function fixture(caps = baseline, {denied = 401, auth = 200} = {}) {
  let calls = [];
  return {calls, request: async (url, opts) => {
    calls.push({url, opts});
    if (url.endsWith("/healthz")) return response(200, {status:"ok"});
    if (!opts.headers.Authorization) return response(denied, {});
    assert.equal(opts.headers.Authorization, "Bearer " + env.CONTABO_ORCHESTRATOR_TOKEN);
    return response(auth, caps);
  }};
}
test("only fixed internal alias and dedicated token are accepted before any network call", async () => {
  const f = fixture();
  for (const bad of [{...env, CONTABO_ORCHESTRATOR_HOST:"example.com"}, {...env, CONTABO_ORCHESTRATOR_TOKEN:"short"}, {...env, CONTABO_ORCHESTRATOR_PORT:"9000"}]) {
    assert.equal((await checkPrivateLink({env:bad, request:f.request})).reason,"configuration_invalid");
  }
  assert.equal(f.calls.length,0);
});
test("private read-only link distinguishes readiness from successful network and authentication", async () => {
  const f = fixture();
  const r = await checkPrivateLink({env,request:f.request});
  assert.deepEqual(r,{network:true,auth:true,engine:true,idle:true,models:["venus"],reason:"ready_for_qualification"});
  assert.equal(f.calls.length,3);
  assert.ok(f.calls.every(c => c.opts.method === "GET" && c.opts.redirect === "error"));
});
test("offline or unsupported inventory stays unqualified even on HTTP 200", async () => {
  for (const caps of [{...baseline,models:[],model:null,engine_reachable:false},{...baseline,models:["venus"],engine_reachable:false},{...baseline,models:["unknown"],model:"unknown"},{...baseline,models:"venus"}]) {
    const r=await checkPrivateLink({env,request:fixture(caps).request});
    assert.equal(r.auth,true);
    assert.equal(r.engine,false);
    assert.equal(r.idle,false);
  }
});
test("busy engine remains ineligible and no jobs are submitted", async () => {
  const r=await checkPrivateLink({env,request:fixture({...baseline,active:1}).request});
  assert.equal(r.engine,true); assert.equal(r.idle,false); assert.equal(r.reason,"engine_occupied");
});
test("public capability access or unexpected tenant is not accepted", async () => {
  assert.equal((await checkPrivateLink({env,request:fixture(baseline,{denied:200}).request})).auth,false);
  assert.equal((await checkPrivateLink({env,request:fixture({...baseline,client:"prod"}).request})).auth,false);
  assert.equal((await checkPrivateLink({env,request:fixture(baseline,{auth:403}).request})).auth,false);
});

test("the optional overlay keeps the dedicated orchestrator off shared networks and public ports", async () => {
  const {readFileSync} = await import("node:fs");
  const source = readFileSync(new URL("../../docker-compose.preprod-ai.yml", import.meta.url), "utf8");
  const service = source.split(/^  ollobu-preprod-orchestrator:\s*$/m)[1].split(/^networks:/m)[0];
  assert.match(source, /CONTABO_ORCHESTRATOR_HOST: "ollobu-preprod-orchestrator"/);
  assert.match(service, /GATEWAY_URL: "http:\/\/ollobu-preprod-engine:8000"/);
  assert.match(service, /GPU_ROUTING: "off"/);
  assert.match(service, /pull_policy: never/);
  assert.match(service, /networks:\s*\n      - preprod_ai\s*$/m);
  assert.doesNotMatch(service, /^    (ports|network_mode|privileged):/m);
  assert.match(source, /^  preprod_ai:\s*\n    internal: true/m);
  assert.doesNotMatch(source, /^    external: true/m);
});
