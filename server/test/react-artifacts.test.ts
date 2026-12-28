import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-react-artifacts-"));
process.env.SESSION_SECRET = "react-artifacts-test-secret-12345678";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://react.example.test";
process.env.DEMO_MODE = "1";
delete process.env.HOSTED_MODE;
delete process.env.MAX_BOTS;

const { api, site } = await import("../src/routes.js");
const { users, bots, pages } = await import("../src/store.js");
const { pageVersions, pageLimits } = await import("../src/pagefiles.js");
const hosted = await import("../src/hosted.js");
const { reactArtifactTools } = await import("../src/agent/reactartifact-tools.js");
const { pageTools } = await import("../src/agent/pagetools.js");
const { revisionTarget } = await import("../src/pageroutes.js");

function client() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "react.example.test", ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const set = res.headers.get("set-cookie"); if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const text = await res.text(); let json: any; try { json = JSON.parse(text); } catch { /* exports are not JSON */ }
    return { status: res.status, text, json, headers: res.headers };
  };
}
const a = client(), b = client();
const input = { title: "Counter", files: [{ path: "App.tsx", content: 'import {useState} from "react"; export default function App(){const [n,setN]=useState(0);return <button onClick={()=>setN(n+1)}>Count {n}</button>}' }] };
let userId: string, otherId: string, botId: string, token: string, name: string, first: number, second: number;
const ctx = () => ({ bot: bots.byId(botId)!, user: users.byId(userId)!, depth: 0, signal: AbortSignal.timeout(15000) });

test("creates private React artifact, keeps sources and authenticates owner/version reads", async () => {
  userId = (await a("POST", "/auth/signup", { email: "react-a@example.test", name: "A", password: "mot-de-passe-test", locale: "fr", acceptTerms: true })).json.user.id;
  otherId = (await b("POST", "/auth/signup", { email: "react-b@example.test", name: "B", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  botId = bots.list(userId).find((x) => x.kind === "agent")!.id;
  const created = await reactArtifactTools.find((t) => t.spec.name === "artifact_react_create")!.run(input, ctx());
  assert.equal(created.isError, undefined, String(created.content));
  const page = pages.list(userId, process.env.PUBLIC_URL!)[0];
  token = page.token; name = path.basename(page.path, ".html");
  assert.equal(page.visibility, "private");
  assert.match(name, /^artifact-react-/);
  const loaded = await a("GET", `/pages/${token}/react-project`);
  assert.equal(loaded.status, 200, loaded.text);
  assert.deepEqual(loaded.json.project.files, input.files);
  first = loaded.json.versionId;
  assert.equal((await b("GET", `/pages/${token}/react-project`)).status, 404);
  assert.equal((await b("PUT", `/pages/${token}/react-project`, { expectedVersionId: first, project: loaded.json.project })).status, 404);
  assert.equal((await a("GET", `/pages/${token}/react-project?version=wat`)).status, 400);
  assert.equal((await a("GET", `/pages/${token}/react-project?version=9999999`)).status, 404);
  const history = (await a("GET", `/pages/${token}/versions`)).json;
  const preview = await site.request(history.versions[0].preview);
  assert.equal(preview.status, 200);
  assert.doesNotMatch(preview.headers.get("content-security-policy")!, /allow-same-origin|unsafe-eval|unpkg|jsdelivr/);
  assert.match(revisionTarget(userId, botId, token)!.instruction, /artifact_react_update/);
});

test("compiler errors and stale revisions preserve the previous working artifact", async () => {
  const loaded = (await a("GET", `/pages/${token}/react-project`)).json;
  const bad = { ...loaded.project, files: [{ path: "App.tsx", content: "export default <broken" }] };
  const rejected = await a("PUT", `/pages/${token}/react-project`, { expectedVersionId: first, project: bad });
  assert.equal(rejected.status, 422, rejected.text);
  assert.ok(rejected.json.diagnostics.length);
  assert.deepEqual((await a("GET", `/pages/${token}/react-project`)).json, loaded);
  assert.equal((await a("GET", `/pages/${token}/versions`)).json.versions.length, 1);
  const stale = await a("PUT", `/pages/${token}/react-project`, { expectedVersionId: first + 99, project: loaded.project });
  assert.equal(stale.status, 409);
  const absent = await a("PUT", `/pages/${token}/react-project`, { project: loaded.project });
  assert.equal(absent.status, 409, "a version is mandatory, not last-write-wins");
});

test("saving creates a revision, direct compiled edits are blocked, old source restores with preview", async () => {
  const loaded = (await a("GET", `/pages/${token}/react-project`)).json;
  const modified = { ...loaded.project, files: [{ path: "App.tsx", content: input.files[0].content.replace("Count", "Total") }] };
  const saved = await a("PUT", `/pages/${token}/react-project`, { expectedVersionId: first, project: modified });
  assert.equal(saved.status, 200, saved.text); second = saved.json.versionId;
  assert.ok(second > first);
  assert.deepEqual((await a("GET", `/pages/${token}/react-project?version=${first}`)).json.project.files, input.files);
  assert.deepEqual((await a("GET", `/pages/${token}/react-project`)).json.project, modified);
  const prior = await reactArtifactTools.find((t) => t.spec.name === "artifact_react_source")!.run({ name, versionId: first, file: "App.tsx" }, ctx());
  assert.equal(JSON.parse(String(prior.content)).source, input.files[0].content, "agent reads remain pinned after another version is saved");
  const edit = await pageTools.find((t) => t.spec.name === "page_edit")!.run({ name, file: "artifact-app.js", edits: [{ find: "Total", replace: "Oops" }] }, ctx());
  assert.equal(edit.isError, true); assert.match(String(edit.content), /artifact_react_update/);
  const overwrite = await pageTools.find((t) => t.spec.name === "page_publish")!.run({ name, html: "<p>Oops</p>", title: "Oops", visibility: "private" }, ctx());
  assert.equal(overwrite.isError, true);
  assert.equal((await b("POST", `/pages/${token}/versions/${first}/restore`)).status, 404);
  assert.equal((await a("POST", `/pages/${token}/versions/${first}/restore`)).status, 200);
  const restored = (await a("GET", `/pages/${token}/react-project`)).json;
  assert.deepEqual(restored.project.files, input.files);
  assert.ok(restored.versionId > second);
  const page = pages.byToken(token, "")!;
  assert.equal(pageVersions.list(botId, page.path).length, 3);
  const exported = await a("GET", `/pages/${token}/export`);
  assert.equal(exported.status, 200);
  assert.match(exported.text, /artifact-project.json/);
  assert.match(exported.text, /sklubot-react-project/);
});

test("two concurrent edits cannot overwrite one another after compilation", async () => {
  const loaded = (await a("GET", `/pages/${token}/react-project`)).json;
  const changes = ["First", "Second"].map(label => ({ expectedVersionId: loaded.versionId, project: { ...loaded.project, files: [{ path: "App.tsx", content: input.files[0].content.replace("Count", label) }] } }));
  const results = await Promise.all(changes.map(body => a("PUT", `/pages/${token}/react-project`, body)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await a("GET", `/pages/${token}/versions`)).json.versions.length, 4);
  const winner = results.findIndex(r => r.status === 200);
  assert.deepEqual((await a("GET", `/pages/${token}/react-project`)).json.project, changes[winner].project);
});

test("a real React artifact fits the existing free plan without relaxing its quotas", async () => {
  process.env.HOSTED_MODE = "1";
  try {
    hosted.subscriptions.ensure(otherId);
    hosted.subscriptions.update(otherId, { planId: "free", status: "active" });
    assert.equal(pageLimits(otherId).fileBytes, 200_000);
    assert.equal(pageLimits(otherId).htmlBytes, 1_000_000);
    const bot = bots.list(otherId).find(x => x.kind === "agent")!;
    const result = await reactArtifactTools.find(t => t.spec.name === "artifact_react_create")!.run(input, { bot, user: users.byId(otherId)!, depth: 0 });
    assert.equal(result.isError, undefined, String(result.content));
    const page = pages.list(otherId, process.env.PUBLIC_URL!)[0];
    const history = (await b("GET", `/pages/${page.token}/versions`)).json;
    const preview = await site.request(history.versions[0].preview);
    assert.equal(preview.status, 200);
    assert.ok((await preview.text()).length > 200_000, "the React runtime is in the HTML quota");
    assert.equal(pageLimits(otherId).fileBytes, 200_000);
  } finally { delete process.env.HOSTED_MODE; }
});

test("draft checks are owner-scoped, bounded, and do not save or return executable code", async () => {
  const loaded = (await a("GET", `/pages/${token}/react-project`)).json;
  const before = (await a("GET", `/pages/${token}/versions`)).json;
  const url = `/pages/${token}/react-project/check`;
  const valid = {expectedVersionId: loaded.versionId,project: loaded.project};
  assert.equal((await b("POST",url,valid)).status,404);
  assert.equal((await a("POST",url,{...valid,expectedVersionId:loaded.versionId+99})).status,409);
  assert.equal((await a("POST",url,{...valid,extra:true})).status,400);
  const check=await a("POST",url,valid);
  assert.equal(check.status,200,check.text);
  assert.match(check.headers.get("cache-control")??"",/no-store/);
  assert.equal(check.json.compiled,true); assert.equal(check.json.saved,false);
  assert.equal(check.json.versionId,loaded.versionId);
  assert.ok(check.json.htmlBytes>0); assert.ok(check.json.sourceBytes>0);
  assert.equal(Object.hasOwn(check.json,"html"),false); assert.equal(Object.hasOwn(check.json,"files"),false);
  const checkTool=reactArtifactTools.find(t=>t.spec.name==="artifact_react_check")!;
  const checked=await checkTool.run({name,expectedVersionId:loaded.versionId,entry:loaded.project.entry,files:loaded.project.files},ctx());
  assert.equal(checked.isError,undefined,String(checked.content));assert.match(String(checked.content),/"saved":false/);
  const denied=await checkTool.run({name,expectedVersionId:loaded.versionId,files:loaded.project.files},{bot:bots.byId(botId)!,user:users.byId(otherId)!,depth:0});
  assert.equal(denied.isError,true);
  const bad={...loaded.project,files:[{path:"App.tsx",content:"export default <broken"}]};
  const rejected=await a("POST",url,{...valid,project:bad});
  assert.equal(rejected.status,422);assert.ok(rejected.json.diagnostics.length);
  assert.deepEqual((await a("GET",`/pages/${token}/react-project`)).json,loaded);
  assert.equal((await a("GET",`/pages/${token}/versions`)).json.versions.length,before.versions.length);
});

test("starter creates a new private project for its own agent and appears in Créations", async () => {
  const url = `/bots/${botId}/artifacts/starter`;
  const title = "Compteur expérimental";
  const { project } = (await a("GET", `/pages/${token}/react-project`)).json;
  const body = { title, project };
  assert.equal((await b("POST", url, body)).status, 404);
  assert.equal((await a("POST", url, { ...body, name })).status, 400);
  assert.equal((await a("POST", url, { ...body, visibility: "link" })).status, 400);
  assert.equal((await a("POST", url, { title, project: { ...project, files: [] } })).status, 400);
  assert.equal((await a("POST", url, { title, project: "x".repeat(3_200_001) })).status, 413);
  const created = await a("POST", url, body);
  assert.equal(created.status, 201, created.text);
  assert.match(created.headers.get("cache-control") ?? "", /no-store/);
  const fresh = created.json.token;
  assert.notEqual(fresh, token);
  const page = pages.byToken(fresh, process.env.PUBLIC_URL!)!;
  assert.equal(page.visibility, "private");
  assert.equal(page.botId, botId);
  assert.deepEqual((await a("GET", `/pages/${fresh}/react-project`)).json.project, project);
  const catalogue = "/creations?catalogue=1&q=compteur%20experimental";
  const listed = await a("GET", catalogue);
  assert.equal(listed.status, 200, listed.text);
  assert.equal(listed.json.creations[0].workshopToken, fresh);
  assert.equal((await b("GET", catalogue)).json.creations.length, 0);
});
