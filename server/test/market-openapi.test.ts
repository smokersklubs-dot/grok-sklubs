import assert from "node:assert/strict";
import { test } from "node:test";
import { Hono } from "hono";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"market-test-"));
process.env.NO_SCHEDULER="1";
process.env.SESSION_SECRET="market-fixture-session-secret-only";
process.env.ALLOW_PRIVATE_FETCH="1"; // No DNS during this local-only test.
const { users,bots,rows }=await import("../src/store.js");
const { apiConnectors,approveConnector }=await import("../src/apiconnectors.js");
const { registerOpenApiImport }=await import("../src/openapiimport.js");
const { seal }=await import("../src/auth.js");
const owner=users.create("market@example.test","Owner","x","en");
const other=users.create("other@example.test","Other","x","en");
const bot=bots.create(owner.id,{name:"Demo"});
const app=new Hono<any>();
app.use("*",async(c,next)=>{if(c.req.header("user")) c.set("user",owner);await next();});
registerOpenApiImport(app);
const payload={name:"Demo",baseUrl:"https://api.example.org",botId:bot.id,endpoints:[{method:"GET",path:"/items/{id}",description:"ignored"}]};
const send=(patch={},auth=true)=>app.request("/connectors/openapi",{method:"POST",headers:auth?{user:"test"}:{},body:JSON.stringify({...payload,...patch})});
test("reject unauthenticated, foreign and disabled agents",async()=>{
  assert.equal((await send({},false)).status,401);
  assert.equal((await send({botId:bots.create(other.id,{name:"Foreign"}).id})).status,404);
  const agent=bots.create(owner.id,{name:"Restricted"});
  bots.patch(agent.id,{disabledTools:["apps"]});
  assert.equal((await send({botId:agent.id})).status,404);
});
test("reject mixed invalid input, duplicates, unsafe origins and unconfirmed writes",async()=>{
  for(const patch of [{baseUrl:"https://localhost"},{baseUrl:"https://127.0.0.1"},{baseUrl:"https://user@example.org"},
    {endpoints:[...payload.endpoints,...payload.endpoints]},{endpoints:[{method:"DELETE",path:"/items"}]},
    {endpoints:[...payload.endpoints,{method:"GET",path:"/%2f"}]},{endpoints:[]},{endpoints:Array(41).fill(payload.endpoints[0])}])
    assert.equal((await send(patch)).status,400);
  assert.equal(apiConnectors.list(owner.id).length,0);
});
test("pending owner-only chat card, no automatic activation, native vault approval",async()=>{
  assert.equal((await send()).status,201);
  assert.equal((await send()).status,409);
  const [conn]=apiConnectors.list(owner.id);
  assert.equal(conn.status,"pending");
  assert.equal(conn.endpoints[0].description,"");
  assert.equal(apiConnectors.owned(other.id,conn.id),null);
  const row=rows.list(bot.id,bot.generation).at(-1)!;
  assert.ok(row.body.kind==="card" && row.body.card.type==="apiconnector" && row.body.card.connectorId===conn.id);
  assert.equal(approveConnector(owner.id,conn,null).ok,false);
  assert.equal(approveConnector(owner.id,conn,seal("fixture")).ok,true);
  assert.equal(apiConnectors.active(owner.id)[0].id,conn.id);
});

// A screen's language must win even when the account or browser is English.
test("all OpenAPI import refusals retain a stable code and follow the screen language", async () => {
  const request = (locale: string, patch = {}, auth = true) => app.request("/connectors/openapi", {
    method: "POST",
    headers: { ...(auth ? { user: "test" } : {}), "x-sklubot-locale": locale, "accept-language": locale === "fr" ? "en-US" : "fr-FR" },
    body: JSON.stringify({ ...payload, ...patch }),
  });
  for (let i = 0; i < 30; i++) {
    const result = await request("en", { name: `Pending fixture ${i}` });
    assert.equal(result.status, 201);
  }
  const cases = [
    { patch: {}, auth: false, status: 401, code: "unauthorized", en: "Please sign in.", fr: "Connecte-toi." },
    { patch: { endpoints: [] }, auth: true, status: 400, code: "invalid_import", en: "Check the OpenAPI import: use a public HTTPS address, valid endpoints and explicit permission for write actions.", fr: "Vérifie l’import OpenAPI : utilise une adresse HTTPS publique, des opérations valides et une autorisation explicite pour les écritures." },
    { patch: {}, auth: true, status: 409, code: "duplicate", en: "A connector with this name already exists.", fr: "Un connecteur portant ce nom existe déjà." },
    { patch: { name: "One too many" }, auth: true, status: 429, code: "pending_limit", en: "Review existing pending connectors before importing another.", fr: "Examine les connecteurs déjà en attente avant d’en importer un autre." },
  ];
  const before = apiConnectors.list(owner.id).length;
  for (const locale of ["fr", "en"] as const) {
    for (const item of cases) {
      const result = await request(locale, item.patch, item.auth);
      assert.equal(result.status, item.status);
      assert.deepEqual(await result.json(), { error: item[locale], code: item.code });
      assert.equal(result.headers.get("cache-control"), "no-store");
    }
  }
  assert.equal(apiConnectors.list(owner.id).length, before, "refusals never create imports");
});
