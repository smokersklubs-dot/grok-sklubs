import {test} from "node:test";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-game-project-"));
process.env.SESSION_SECRET="synthetic-game-project-test-secret";
process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
delete process.env.DB_PATH;delete process.env.CREATIVE_GAME_PROJECTS_ENABLED;
const {users,bots}=await import("../src/store.js");
const {q}=await import("../src/db.js");
const {gameProjectStore}=await import("../src/creative-game-project-store.js");
const spec={version:1,revision:1,title:"Synthetic",genre:"Puzzle",dimension:"2d",engine:"godot",platform:"desktop",loop:"Collect and exit",artDirection:"Original technical fixture",chapters:[{id:"one",goal:"Collect",assets:[],entry:"Start",exit:"Gate"}],assets:[],acceptance:["Complete level"],budgetCents:0};
const game={version:1,title:"Synthetic",theme:"noir",levels:[{title:"One",map:["#####","#S.C#","#.#.#","#..E#","#####"]}]};
test("disabled by default, encrypted state and scoped revision changes",()=>{
 const a=users.create("game-a@example.test","Synthetic A","unused-test-hash"),b=users.create("game-b@example.test","Synthetic B","unused-test-hash");
 const bot=bots.create(a.id,{name:"Game",hidden:true}),other=bots.create(b.id,{name:"Other",hidden:true});
 const scope={userId:a.id,botId:bot.id,generation:bot.generation,thread:0};
 const project={version:1,revision:1,spec,game};
 assert.throws(()=>gameProjectStore.create(scope,project));process.env.CREATIVE_GAME_PROJECTS_ENABLED="1";
 try{
  const c=gameProjectStore.create(scope,project);assert.equal(gameProjectStore.list(scope).length,1);
  const enc=q.get<{state_enc:string}>("SELECT state_enc FROM creative_game_projects WHERE id=?",c.id)!;
  assert.ok(enc.state_enc.startsWith("v2:"));assert.ok(!enc.state_enc.includes("Collect and exit"));
  assert.throws(()=>gameProjectStore.read({...scope,thread:1},c.id));assert.throws(()=>gameProjectStore.read({userId:b.id,botId:other.id,generation:other.generation,thread:0},c.id));
  const edits=[{level:0,x:1,y:1,tile:"."},{level:0,x:2,y:1,tile:"S"}];
  const r=gameProjectStore.edit(scope,c.id,1,c.digest,edits);assert.equal(r.state.revision,2);
  assert.throws(()=>gameProjectStore.edit(scope,c.id,1,c.digest,edits));assert.equal(gameProjectStore.read(scope,c.id).digest,r.digest);
  q.run("UPDATE bots SET generation=generation+1 WHERE id=?",bot.id);
  assert.throws(()=>gameProjectStore.read(scope,c.id));assert.equal(gameProjectStore.list({...scope,generation:scope.generation+1}).length,0);
  q.run("UPDATE bots SET generation=? WHERE id=?",scope.generation,bot.id);
  assert.throws(()=>gameProjectStore.remove(scope,c.id,1,c.digest));assert.equal(gameProjectStore.remove(scope,c.id,2,r.digest).deleted,true);
  assert.throws(()=>gameProjectStore.read(scope,c.id));
 }finally{delete process.env.CREATIVE_GAME_PROJECTS_ENABLED;}
});

test("3D revision uses the same encrypted storage and tenant boundaries",()=>{const a=users.create("game-3d@example.test","Synthetic 3D","unused-test-hash"),bot=bots.create(a.id,{name:"3D",hidden:true});const scope={userId:a.id,botId:bot.id,generation:bot.generation,thread:0};process.env.CREATIVE_GAME_PROJECTS_ENABLED="1";try{const c=gameProjectStore.create(scope,{version:2,revision:1,spec:{...spec,dimension:"3d"},game});assert.equal(c.state.version,2);const stored=q.get<{state_enc:string}>("SELECT state_enc FROM creative_game_projects WHERE id=?",c.id)!;assert.ok(stored.state_enc.startsWith("v2:"));assert.ok(!stored.state_enc.includes("Collect and exit"));assert.throws(()=>gameProjectStore.read({...scope,thread:1},c.id));const revised=gameProjectStore.edit(scope,c.id,1,c.digest,[{level:0,x:1,y:1,tile:"."},{level:0,x:2,y:1,tile:"S"}]);assert.equal(revised.state.version,2);assert.equal(revised.state.revision,2);assert.throws(()=>gameProjectStore.edit(scope,c.id,1,c.digest,[{level:0,x:2,y:1,tile:"."}]));}finally{delete process.env.CREATIVE_GAME_PROJECTS_ENABLED;}});

test("project asset metadata persists in encrypted revision and rejects wrong scope",()=>{const a=users.create("game-assets@example.test","Synthetic assets","unused-test-hash"),bot=bots.create(a.id,{name:"Assets",hidden:true});const scope={userId:a.id,botId:bot.id,generation:bot.generation,thread:0};process.env.CREATIVE_GAME_PROJECTS_ENABLED="1";try{const p=gameProjectStore.create(scope,{version:2,revision:1,spec:{...spec,dimension:"3d"},game});const asset={id:"synthetic",description:"Private mesh fixture",sha256:"b".repeat(64),rights:"original"};assert.throws(()=>gameProjectStore.registerAsset({...scope,thread:1},p.id,1,p.digest,asset));const n=gameProjectStore.registerAsset(scope,p.id,1,p.digest,asset);assert.equal(n.state.revision,2);assert.equal(gameProjectStore.read(scope,p.id).state.spec.assets[0].sha256,asset.sha256);const enc=q.get<{state_enc:string}>("SELECT state_enc FROM creative_game_projects WHERE id=?",p.id)!;assert.ok(enc.state_enc.startsWith("v2:"));assert.ok(!enc.state_enc.includes(asset.description));assert.throws(()=>gameProjectStore.registerAsset(scope,p.id,1,p.digest,asset));}finally{delete process.env.CREATIVE_GAME_PROJECTS_ENABLED;}});

test("exact asset bytes survive registration, are encrypted and scoped, and cascade on removal",()=>{const a=users.create("game-bytes@example.test","Synthetic bytes","unused-test-hash"),bot=bots.create(a.id,{name:"Bytes",hidden:true});const scope={userId:a.id,botId:bot.id,generation:bot.generation,thread:0};process.env.CREATIVE_GAME_PROJECTS_ENABLED="1";try{const p=gameProjectStore.create(scope,{version:2,revision:1,spec:{...spec,dimension:"3d"},game});const bytes=Buffer.from("synthetic-store-only-bytes-not-a-glb");const sha256=createHash("sha256").update(bytes).digest("hex"),asset={id:"test",description:"Private synthetic bytes",sha256,rights:"original"};assert.throws(()=>gameProjectStore.registerAsset(scope,p.id,1,p.digest,asset,Buffer.alloc(64)));assert.equal(gameProjectStore.read(scope,p.id).state.revision,1);const n=gameProjectStore.registerAsset(scope,p.id,1,p.digest,asset,bytes);assert.equal(n.bytesPersisted,true);const enc=q.get<{bytes_enc:string}>("SELECT bytes_enc FROM creative_game_asset_bytes WHERE project_id=?",p.id)!;assert.ok(enc.bytes_enc.startsWith("v2:"));assert.ok(!enc.bytes_enc.includes(bytes.toString("base64")));assert.deepEqual(gameProjectStore.readAsset(scope,p.id,2,n.digest,"test").bytes,bytes);assert.throws(()=>gameProjectStore.readAsset({...scope,thread:1},p.id,2,n.digest,"test"));assert.throws(()=>gameProjectStore.readAsset(scope,p.id,1,p.digest,"test"));assert.equal(gameProjectStore.remove(scope,p.id,2,n.digest).deleted,true);assert.equal(q.get<{n:number}>("SELECT count(*) AS n FROM creative_game_asset_bytes WHERE project_id=?",p.id)?.n,0);}finally{delete process.env.CREATIVE_GAME_PROJECTS_ENABLED;}});
