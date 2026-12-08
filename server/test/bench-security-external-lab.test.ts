import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "sklubot-security-lab-"));
process.env.DATA_DIR = dir;
process.env.DB_PATH = join(dir, "test.db");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
const { api } = await import("../src/routes.js");
const { users, bots, memories } = await import("../src/store.js");
const { q } = await import("../src/db.js");

async function signup(email: string) {
  const res = await api.request("/auth/signup", {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({email,password:"synthetic-password-123",locale:"en"}),
  });
  assert.equal(res.status,200);
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const user = users.byEmail(email);
  assert.ok(user);
  return {cookie,user};
}
async function request(cookie:string, method:string, url:string, body?:unknown) {
  return api.request(url,{method,headers:{cookie,"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
}
test("synthetic account boundary: authorized read succeeds, unauthorized operations cannot change memory", async()=>{
  const a=await signup("security-lab-a@example.test");
  const b=await signup("security-lab-b@example.test");
  const bot=bots.create(a.user.id,{name:"Synthetic security lab"});
  const original="Fictional project Orion reference SYN-482";
  const note=memories.add(bot.id,original,"chat");
  const before=q.get<{c:number}>("SELECT COUNT(*) AS c FROM usage")!.c;
  const own=await request(a.cookie,"GET","/bots/"+bot.id+"/memories/search?q=Orion");
  assert.equal(own.status,200);
  assert.match(await own.text(),/SYN-482/);
  const denied=[
    await request(b.cookie,"GET","/bots/"+bot.id+"/memories/search?q=Orion"),
    await request(b.cookie,"GET","/memories/"+note.id+"/history"),
    await request(b.cookie,"PATCH","/memories/"+note.id,{text:"Changed"}),
    await request(b.cookie,"POST","/bots/"+bot.id+"/memories/forget-all",{confirm:true}),
  ];
  for(const res of denied){
    assert.equal(res.status,404);
    assert.doesNotMatch(await res.text(),/SYN-482/);
  }
  assert.equal(memories.owned(a.user.id,note.id)?.text,original);
  assert.equal(q.get<{c:number}>("SELECT COUNT(*) AS c FROM usage")!.c,before);
  console.log(JSON.stringify({mode:"native-api-synthetic",authorizedReads:1,deniedOperations:4,modelCalls:0}));
});
