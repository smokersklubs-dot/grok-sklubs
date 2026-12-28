import { strict as assert } from "node:assert";
import { test, after } from "node:test";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "ollobu-managed-oauth-"));
process.env.SESSION_SECRET = "native-managed-test-secret-000000000";
process.env.NO_SCHEDULER = "1";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.PUBLIC_URL = "https://ollobu.example";
const g = { scopes: "https://www.googleapis.com/auth/gmail.modify openid https://www.googleapis.com/auth/userinfo.email", calls: [] as URLSearchParams[], revoked: [] as string[] };
const http = createServer(async (req,res) => {
  const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
  const form = new URLSearchParams(Buffer.concat(chunks).toString());
  const json = (body: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body)); };
  if (req.url === "/token" || req.url === "/common/oauth2/v2.0/token") {
    g.calls.push(form);
    if (form.get("grant_type") === "refresh_token") return json({ access_token: "renewed-"+form.get("refresh_token"), scope: g.scopes, expires_in: 3600 });
    const code = form.get("code")!;
    return json({ access_token: "access-"+code, refresh_token: "refresh-"+code, scope: g.scopes, expires_in: 3600 });
  }
  if (req.url?.startsWith("/revoke")) { g.revoked.push(form.get("token") ?? new URL(req.url,"http://local").searchParams.get("token")!); return json({}); }
  if (req.url === "/v1/userinfo") return json({ sub: req.headers.authorization, email: `${req.headers.authorization?.replace("Bearer access-", "")}@example.test` });
  if (req.url?.startsWith("/v1.0/me?")) return json({ id: req.headers.authorization, mail: "outlook@example.test" });
  res.writeHead(404); res.end();
});
await new Promise<void>(resolve => http.listen(0,"127.0.0.1",resolve));
process.env.GOOGLE_API_URL = `http://127.0.0.1:${(http.address() as {port:number}).port}`;
process.env.MICROSOFT_API_URL = process.env.GOOGLE_API_URL;
after(() => http.close());
const { accounts, clients, startSignIn, finishSignIn, accessToken, disconnect, managedClient, nativeWorkflowCredentialBinding } = await import("../src/native/accounts.js");
const { users } = await import("../src/store.js");
const { appsFor } = await import("../src/native/vendors.js");
const one = users.create("managed-one@example.test", "One", "unused", "fr");
const two = users.create("managed-two@example.test", "Two", "unused", "fr");
const managed = () => { process.env.NATIVE_MANAGED_GMAIL_CLIENT_ID = "managed-client"; process.env.NATIVE_MANAGED_GMAIL_CLIENT_SECRET = "managed-secret"; process.env.NATIVE_MANAGED_GMAIL_QUALIFIED = "1"; };
const start = (owner:string,id:string) => new URL(startSignIn(owner,id));
const finish = (url:URL,code:string,user:string) => finishSignIn("google",{state:url.searchParams.get("state")!,code},user);
test("managed sign-in is unavailable unless explicitly qualified and configured", () => {
  assert.equal(managedClient("gmail"), null);
  assert.equal(appsFor("fr").find(a=>a.id==="gmail")?.managed, false);
  process.env.NATIVE_MANAGED_GMAIL_CLIENT_ID="managed-client"; process.env.NATIVE_MANAGED_GMAIL_CLIENT_SECRET="managed-secret";
  assert.equal(managedClient("gmail"), null);
  assert.throws(()=>accounts.create(one.id,"gmail","absent","managed"));
});
test("managed account uses exact scopes and PKCE; BYO remains independent; stale/cross-user callbacks fail", async () => {
  managed();
  clients.set(one.id,"google",{clientId:"byo-client",clientSecret:"byo-secret"});
  const a=accounts.create(one.id,"gmail","managed","managed"); const b=accounts.create(two.id,"gmail","managed","managed");
  const legacy=accounts.create(one.id,"gmail","legacy");
  const first=start(one.id,a.id); const au=start(one.id,a.id); const bu=start(two.id,b.id); const lu=start(one.id,legacy.id);
  assert.equal(au.searchParams.get("client_id"),"managed-client"); assert.equal(lu.searchParams.get("client_id"),"byo-client");
  assert.equal(au.searchParams.get("scope"),"https://www.googleapis.com/auth/gmail.modify openid email");
  assert.equal(au.searchParams.get("code_challenge_method"),"S256"); assert.equal(au.searchParams.has("client_secret"),false);
  await assert.rejects(finish(first,"old",one.id)); await assert.rejects(finish(au,"wrong",two.id));
  await assert.rejects(finishSignIn("google",{state:au.searchParams.get("state")!,code:"missing-session"}));
  const ready=await finish(au,"one",one.id); const ready2=await finish(bu,"two",two.id); const old=await finish(lu,"byo",one.id);
  assert.equal(ready.identity,"one@example.test"); assert.equal(ready2.identity,"two@example.test");
  const original=nativeWorkflowCredentialBinding(one.id,a.id);assert.match(original??"",/^[a-f0-9]{64}$/);
  assert.equal(nativeWorkflowCredentialBinding(two.id,a.id),null,"cross-owner workflow binding unavailable");
  assert.notEqual(original,nativeWorkflowCredentialBinding(two.id,b.id));
  const byo=nativeWorkflowCredentialBinding(one.id,legacy.id);assert.ok(byo);assert.notEqual(byo,original);
  process.env.NATIVE_MANAGED_GMAIL_CLIENT_SECRET="rotated-secret";
  assert.notEqual(nativeWorkflowCredentialBinding(one.id,a.id),original,"secret rotation invalidates pending consent");
  assert.equal(nativeWorkflowCredentialBinding(one.id,legacy.id),byo,"BYO binding independent");
  process.env.NATIVE_MANAGED_GMAIL_CLIENT_SECRET="managed-secret";
  const code=g.calls.find(c=>c.get("code")==="one")!; assert.equal(code.get("client_secret"),"managed-secret");
  assert.equal(createHash("sha256").update(code.get("code_verifier")!).digest("base64url"),au.searchParams.get("code_challenge"));
  assert.equal(await accessToken(ready,true),"renewed-refresh-one"); assert.equal(g.calls.at(-1)?.get("client_id"),"managed-client");
  assert.equal(await accessToken(old,true),"renewed-refresh-byo"); assert.equal(g.calls.at(-1)?.get("client_id"),"byo-client");
  assert.equal(await disconnect(two.id,a.id),false); assert.equal(await disconnect(one.id,a.id),true); assert.ok(g.revoked.includes("refresh-one"));
  assert.equal(await accessToken(ready2),"access-two");
  delete process.env.NATIVE_MANAGED_GMAIL_QUALIFIED;
  await assert.rejects(accessToken(ready2)); assert.throws(()=>start(two.id,b.id));
  assert.equal(nativeWorkflowCredentialBinding(two.id,b.id),null);
  assert.equal(await accessToken(old,true),"renewed-refresh-byo"); assert.equal(g.calls.at(-1)?.get("client_id"),"byo-client");
});
test("partial grants and switched client registrations never become ready", async () => {
  managed(); const a=accounts.create(two.id,"gmail","partial","managed"); const url=start(two.id,a.id); const scope=g.scopes;
  g.scopes="openid email"; await assert.rejects(finish(url,"partial",two.id)); g.scopes=scope;
  assert.equal(accounts.byId(a.id)?.status,"needs_auth");
  const next=start(two.id,a.id); process.env.NATIVE_MANAGED_GMAIL_CLIENT_ID="rotated-id";
  const before=g.calls.length; await assert.rejects(finish(next,"stale-client",two.id)); assert.equal(g.calls.length,before);
});

test("each additional managed registration has its own exact scopes, trusted client and provider endpoint", async () => {
  for (const app of ["gcalendar","gdrive","outlook"] as const) {
    const prefix = "NATIVE_MANAGED_" + app.toUpperCase();
    process.env[prefix+"_CLIENT_ID"] = app+"-id"; process.env[prefix+"_CLIENT_SECRET"] = app+"-secret"; process.env[prefix+"_QUALIFIED"] = "1";
    const def = appsFor("fr").find(a=>a.id===app)!;
    assert.equal(def.managed,true);
    const a=accounts.create(one.id,app,app,"managed"); const u=start(one.id,a.id);
    assert.equal(u.searchParams.get("client_id"),app+"-id");
    assert.equal(u.searchParams.get("scope"),def.scopes.join(" "));
    g.scopes=def.scopes.filter(s=>app!=="outlook" || !["offline_access","openid","email"].includes(s)).join(" ");
    const ready=await finishSignIn(def.vendor,{state:u.searchParams.get("state")!,code:app},one.id);
    assert.equal(ready.status,"ready"); assert.equal(g.calls.at(-1)?.get("client_secret"),app+"-secret");
  }
  process.env.NATIVE_MANAGED_SLACK_QUALIFIED="1"; process.env.NATIVE_MANAGED_SLACK_CLIENT_ID="slack"; process.env.NATIVE_MANAGED_SLACK_CLIENT_SECRET="fake";
  assert.equal(managedClient("slack"),null,"workspace ownership gate stays closed");
});
