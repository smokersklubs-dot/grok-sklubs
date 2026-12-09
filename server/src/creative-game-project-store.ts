import {randomUUID} from "node:crypto";
import {q} from "./db.js";
import {sealValue,unsealValue} from "./datakey.js";
import {bots} from "./store.js";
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
 registerAsset(s:DirectorScope,id:unknown,expectedRevision:unknown,expectedDigest:unknown,asset:unknown){
  return q.tx(()=>{const r=row(s,id),old=decode(s,r),state=registerGameAsset(old.state,expectedRevision,expectedDigest,asset),written=q.run("UPDATE creative_game_projects SET revision=?,state_enc=?,updated_at=? WHERE "+where+" AND revision=?",state.revision,encode(s,r.id,state),Date.now(),...scope(s),r.id,r.revision);if(Number(written.changes)!==1)return fail();return {id:r.id,state,digest:projectDigest(state)};});
 },
 remove(s:DirectorScope,id:unknown,expectedRevision:unknown,expectedDigest:unknown){
  return q.tx(()=>{const r=row(s,id),old=decode(s,r);if(r.revision!==expectedRevision||old.digest!==expectedDigest)return fail();const result=q.run("DELETE FROM creative_game_projects WHERE "+where+" AND revision=?",...scope(s),r.id,r.revision);if(Number(result.changes)!==1)return fail();return {deleted:true,notes:"Live game project removed; exported files, messages and backups are unchanged."};});
 }
};
