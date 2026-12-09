import {randomUUID,createHash} from "node:crypto";
import {q} from "./db.js";
import {sealValue,unsealValue} from "./datakey.js";
import {bots} from "./store.js";
import {boundedGameCheckpoint} from "./creative-game-checkpoint.js";
import {parseGameProject,projectDigest,editGameLevels,registerGameAsset,type GameProject} from "./creative-game-project.js";
import type {DirectorScope} from "./creative-director-store.js";
export const gameProjectsEnabled=()=>process.env.CREATIVE_GAME_PROJECTS_ENABLED==="1";
const fail=():never=>{throw Error("Game project unavailable");};
function scope(s:DirectorScope){
 const b=bots.byId(s.botId);
 if(!gameProjectsEnabled()||!b||b.userId!==s.userId||b.generation!==s.generation||!Number.isSafeInteger(s.generation)||s.generation<0||!Number.isSafeInteger(s.thread)||s.thread<0)return fail();
 return [s.userId,s.botId,s.generation,s.thread] as const;
}
const idOf=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v)?v:fail();
type Row={id:string;revision:number;state_enc:string;updated_at:number};
const where="user_id=? AND bot_id=? AND generation=? AND thread=? AND id=?";
function encode(s:DirectorScope,id:string,state:GameProject){const json=JSON.stringify({scope:scope(s),id,state});if(Buffer.byteLength(json)>120000)throw Error("Project limit");return sealValue(json);}
function decode(s:DirectorScope,r:Row){const plain=unsealValue(r.state_enc);if(!plain)return fail();const e=JSON.parse(plain),state=parseGameProject(e.state);if(JSON.stringify(e.scope)!==JSON.stringify(scope(s))||e.id!==r.id||state.revision!==r.revision)return fail();return {id:r.id,state,digest:projectDigest(state)};}
function row(s:DirectorScope,id:unknown){return q.get<Row>("SELECT id,revision,state_enc,updated_at FROM creative_game_projects WHERE "+where,...scope(s),idOf(id))??fail();}
export const gameProjectStore={
 create(s:DirectorScope,raw:unknown){const state=parseGameProject(raw),params=scope(s),id=randomUUID();if(state.revision!==1)return fail();return q.tx(()=>{if((q.get<{n:number}>("SELECT count(*) AS n FROM creative_game_projects WHERE user_id=?",s.userId)?.n??0)>=20)throw Error("Project count limit");const now=Date.now();q.run("INSERT INTO creative_game_projects(id,user_id,bot_id,generation,thread,revision,state_enc,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",id,...params,1,encode(s,id,state),now,now);return {id,state,digest:projectDigest(state)};});},
 list(s:DirectorScope){return q.all<{id:string;revision:number;updated_at:number}>("SELECT id,revision,updated_at FROM creative_game_projects WHERE user_id=? AND bot_id=? AND generation=? AND thread=? ORDER BY updated_at DESC LIMIT 20",...scope(s));},
 read(s:DirectorScope,id:unknown){return decode(s,row(s,id));},
 edit(s:DirectorScope,id:unknown,expectedRevision:unknown,expectedDigest:unknown,edits:unknown){
  return q.tx(()=>{const r=row(s,id),old=decode(s,r),state=editGameLevels(old.state,expectedRevision,expectedDigest,edits),written=q.run("UPDATE creative_game_projects SET revision=?,state_enc=?,updated_at=? WHERE "+where+" AND revision=?",state.revision,encode(s,r.id,state),Date.now(),...scope(s),r.id,r.revision);if(Number(written.changes)!==1)return fail();return {id:r.id,state,digest:projectDigest(state)};});
 },
 registerAsset(s:DirectorScope,id:unknown,expectedRevision:unknown,expectedDigest:unknown,asset:unknown,bytes?:Buffer){
  return q.tx(()=>{const r=row(s,id),old=decode(s,r),state=registerGameAsset(old.state,expectedRevision,expectedDigest,asset),added=state.spec.assets.at(-1)!;
   if(bytes!==undefined){
    if(!Buffer.isBuffer(bytes)||bytes.length<28||bytes.length>2000000||createHash("sha256").update(bytes).digest("hex")!==added.sha256)throw Error("Asset bytes mismatch or limit");
    const total=q.get<{n:number}>("SELECT coalesce(sum(a.size),0) AS n FROM creative_game_asset_bytes a JOIN creative_game_projects p ON p.id=a.project_id WHERE p.user_id=?",s.userId)?.n??0;
    if(total+bytes.length>16000000)throw Error("Private asset quota");
    const global=q.get<{n:number}>("SELECT coalesce(sum(size),0) AS n FROM creative_game_asset_bytes")?.n??0;
    if(global+bytes.length>128000000)throw Error("Instance asset quota");
    const envelope=sealValue(JSON.stringify({scope:scope(s),projectId:r.id,assetId:added.id,sha256:added.sha256,base64:bytes.toString("base64")}));
    q.run("INSERT INTO creative_game_asset_bytes(project_id,asset_id,sha256,size,bytes_enc) VALUES(?,?,?,?,?)",r.id,added.id,added.sha256!,bytes.length,envelope);
   }
   const written=q.run("UPDATE creative_game_projects SET revision=?,state_enc=?,updated_at=? WHERE "+where+" AND revision=?",state.revision,encode(s,r.id,state),Date.now(),...scope(s),r.id,r.revision);if(Number(written.changes)!==1)return fail();return {id:r.id,state,digest:projectDigest(state),bytesPersisted:bytes!==undefined};
  });
 },
 readAsset(s:DirectorScope,id:unknown,expectedRevision:unknown,expectedDigest:unknown,assetId:unknown){
  const r=row(s,id),p=decode(s,r);
  if(p.state.revision!==expectedRevision||p.digest!==expectedDigest||typeof assetId!=="string")return fail();
  const a=p.state.spec.assets.find(x=>x.id===assetId&&x.kind==="mesh"&&x.status==="approved");
  const data=q.get<{sha256:string;size:number;bytes_enc:string}>("SELECT sha256,size,bytes_enc FROM creative_game_asset_bytes WHERE project_id=? AND asset_id=?",r.id,assetId);
  if(!a||!data||a.sha256!==data.sha256||data.size<28||data.size>2000000)return fail();
  const raw=unsealValue(data.bytes_enc);if(!raw)return fail();const e=JSON.parse(raw);
  if(JSON.stringify(e.scope)!==JSON.stringify(scope(s))||e.projectId!==r.id||e.assetId!==assetId||e.sha256!==data.sha256||typeof e.base64!=="string"||e.base64.length>2666672)return fail();
  const bytes=Buffer.from(e.base64,"base64");if(bytes.length!==data.size||createHash("sha256").update(bytes).digest("hex")!==data.sha256)return fail();
  return {bytes,asset:a,digest:p.digest};
 },
 saveCheckpoint(s:DirectorScope,id:unknown,expectedRevision:unknown,expectedDigest:unknown,raw:unknown){
  return q.tx(()=>{const r=row(s,id),p=decode(s,r);if(p.state.revision!==expectedRevision||p.digest!==expectedDigest)return fail();const snapshot=boundedGameCheckpoint(p.state,raw),sealed=sealValue(JSON.stringify({scope:scope(s),projectId:r.id,digest:p.digest,snapshot}));
   q.run("INSERT INTO creative_game_checkpoints(project_id,revision,project_digest,snapshot_enc,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision,project_digest=excluded.project_digest,snapshot_enc=excluded.snapshot_enc,updated_at=excluded.updated_at",r.id,r.revision,p.digest,sealed,Date.now());
   return {id:r.id,revision:r.revision,digest:p.digest,stored:true,gameplayVerified:false};
  });
 },
 readCheckpoint(s:DirectorScope,id:unknown,expectedRevision:unknown,expectedDigest:unknown){
  const r=row(s,id),p=decode(s,r);if(p.state.revision!==expectedRevision||p.digest!==expectedDigest)return fail();
  const found=q.get<{revision:number;project_digest:string;snapshot_enc:string}>("SELECT revision,project_digest,snapshot_enc FROM creative_game_checkpoints WHERE project_id=?",r.id);
  if(!found||found.revision!==r.revision||found.project_digest!==p.digest)return fail();
  const plain=unsealValue(found.snapshot_enc);if(!plain)return fail();const e=JSON.parse(plain);
  if(e.projectId!==r.id||e.digest!==p.digest||JSON.stringify(e.scope)!==JSON.stringify(scope(s)))return fail();
  return boundedGameCheckpoint(p.state,e.snapshot);
 },
 remove(s:DirectorScope,id:unknown,expectedRevision:unknown,expectedDigest:unknown){
  return q.tx(()=>{const r=row(s,id),old=decode(s,r);if(r.revision!==expectedRevision||old.digest!==expectedDigest)return fail();const result=q.run("DELETE FROM creative_game_projects WHERE "+where+" AND revision=?",...scope(s),r.id,r.revision);if(Number(result.changes)!==1)return fail();return {deleted:true,notes:"Live game project removed; exported files, messages and backups are unchanged."};});
 }
};
