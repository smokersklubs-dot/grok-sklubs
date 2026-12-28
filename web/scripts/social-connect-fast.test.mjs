import test from "node:test";
import assert from "node:assert/strict";
import { connectionCard, connectAccount } from "../src/components/social/connectionCard.ts";
import { socialConnectReturnPath, socialConnectNotice, clearSocialConnectQuery } from "../../server/src/clientshared/socialconnect.ts";

const oauth = { id:"x", auth:"oauth2", appConfigured:true };
const connected = { id:"c", network:"x", status:"connected" };
const expired = { id:"e", network:"x", status:"needs_reauth" };
function fixture(response, network=oauth) {
  let owner="a"; const requests=[], redirects=[];
  const connect = (fields={}) => connectAccount(network, true, "a", () => owner, async (method,path,body) => {
    requests.push({method,path,body}); return await response;
  }, fields, url=>redirects.push(url));
  return { connect, requests, redirects, switchUser:()=>{owner="b";} };
}
test("a configured OAuth card opens the provider consent directly, without collecting credentials", async()=>{
  assert.equal(connectionCard(oauth,{accounts:[],remoteEnabled:true}).directOAuth,true);
  const f=fixture({url:"https://provider.invalid/oauth?state=fixture"});
  assert.deepEqual(await f.connect({password:"unused"}),{kind:"redirect"});
  assert.deepEqual(f.requests,[{method:"POST",path:"/social/connect/x",body:{}}]);
  assert.deepEqual(f.redirects,["https://provider.invalid/oauth?state=fixture"]);
});
test("an expired account never counts as active; mixed state exposes reconnect",()=>{
  assert.deepEqual(connectionCard(oauth,{accounts:[expired],remoteEnabled:true}),{accounts:[expired],active:0,needsReauth:true,ready:true,directOAuth:true});
  const mixed=connectionCard(oauth,{accounts:[connected,expired],remoteEnabled:true});
  assert.equal(mixed.active,1);assert.equal(mixed.needsReauth,true);
});
test("unconfigured providers and local-only mode cannot take the one-click path",async()=>{
  for(const [network,remote] of [[{...oauth,appConfigured:false},true],[oauth,false]]){
    assert.equal(connectionCard(network,{accounts:[],remoteEnabled:remote}).directOAuth,false);
    let calls=0;
    await assert.rejects(connectAccount(network,remote,"a",()=>"a",async()=>{calls++;return{};},{},()=>{}),/Connection unavailable/);
    assert.equal(calls,0);
  }
});
test("a late old account authorization cannot navigate after account switch",async()=>{
  let resolve; const pending=new Promise(r=>resolve=r);const f=fixture(pending);
  const p=f.connect();f.switchUser();resolve({url:"https://provider.invalid/oauth"});
  assert.deepEqual(await p,{kind:"obsolete"});assert.deepEqual(f.redirects,[]);
});
test("missing and insecure OAuth addresses and zero connected identities do not claim success",async()=>{
  for(const response of [{},{url:"http://provider.invalid"},{url:"https://u:p@provider.invalid"},{url:"javascript:alert(1)"}]){
    const f=fixture(response);await assert.rejects(f.connect());assert.equal(f.redirects.length,0);
  }
  const f=fixture({accounts:[expired]},{id:"x",auth:"token",appConfigured:true});
  await assert.rejects(f.connect({token:"fixture"}));
});
test("non-OAuth connection still requires its own provider fields and verified identities",async()=>{
  const f=fixture({accounts:[connected,connected]},{id:"x",auth:"token",appConfigured:true});
  assert.deepEqual(await f.connect({token:"fixture"}),{kind:"connected",count:1});
  assert.equal(f.requests[0].body.token,"fixture");assert.deepEqual(f.redirects,[]);
});
test("callback query never includes credentials or provider error messages and validates actual roster",()=>{
  const query=new URL(socialConnectReturnPath([{...connected,token:"never-in-url",lastError:"provider-private"}]),"https://fixture.invalid").searchParams;
  assert.equal(query.get("connected"),"1");assert.equal(query.get("connectedNetwork"),"x");
  assert.doesNotMatch(query.toString(),/never-in-url|provider-private/);
  assert.deepEqual(socialConnectNotice(query,null),{kind:"waiting"});
  assert.deepEqual(socialConnectNotice(query,[expired]),{kind:"error"});
  assert.deepEqual(socialConnectNotice(query,[connected]),{kind:"connected",count:1});
  clearSocialConnectQuery(query);assert.equal(query.toString(),"view=social&tab=accounts");
});
test("failure, empty result and untrusted legacy callback cannot announce connected",()=>{
  const q=new URL(socialConnectReturnPath(),"https://fixture.invalid").searchParams;
  assert.equal(q.get("socialError"),"connect_failed");assert.deepEqual(socialConnectNotice(q,[connected]),{kind:"error"});
  assert.deepEqual(socialConnectNotice(new URLSearchParams("connected=1"),[connected]),{kind:"error"});
  assert.deepEqual(socialConnectNotice(new URLSearchParams("connected=0&connectedNetwork=x"),[connected]),{kind:"error"});
});
