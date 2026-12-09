import {randomUUID} from "node:crypto";
import {q} from "./db.js";
import {sealValue,unsealValue} from "./datakey.js";
import {bots} from "./store.js";
import type {DirectorState} from "./creative-director.js";
export type DirectorScope={userId:string;botId:string;generation:number;thread:number};
export const directorEnabled=()=>process.env.CREATIVE_DIRECTOR_ENABLED==="1";
const fail=():never=>{throw new Error("Creative project unavailable");};
function scope(s:DirectorScope){
 if(!directorEnabled()||!s.userId||!s.botId||bots.byId(s.botId)?.userId!==s.userId||bots.byId(s.botId)?.generation!==s.generation||!Number.isSafeInteger(s.generation)||s.generation<0||!Number.isSafeInteger(s.thread)||s.thread<0)return fail();
 return [s.userId,s.botId,s.generation,s.thread] as const;
}
const idOf=(id:unknown)=>typeof id==="string"&&/^[a-f0-9-]{36}$/.test(id)?id:fail();
function encrypt(s:DirectorScope,id:string,state:DirectorState){
 const json=JSON.stringify({scope:s,id,state});
 if(Buffer.byteLength(json)>256_000)throw new Error("Creative project size limit");
 return sealValue(json);
}
type Row={id:string;revision:number;state_enc:string;updated_at:number};
function decode(s:DirectorScope,r:Row):DirectorState{
 const raw=unsealValue(r.state_enc);if(!raw)return fail();
 const e=JSON.parse(raw);
 if(e.id!==r.id||e.scope?.userId!==s.userId||e.scope?.botId!==s.botId||e.scope?.generation!==s.generation||e.scope?.thread!==s.thread||e.state?.version!==1||e.state?.revision!==r.revision||!Array.isArray(e.state?.events)||e.state.events.length>40)return fail();
 return e.state as DirectorState;
}
const where="user_id=? AND bot_id=? AND generation=? AND thread=? AND id=?";
function readRow(s:DirectorScope,id:unknown){const r=q.get<Row>("SELECT id,revision,state_enc,updated_at FROM creative_director_projects WHERE "+where,...scope(s),idOf(id));return r??fail();}
export const directorStore={
 create(s:DirectorScope,state:DirectorState){
  const params=scope(s),id=randomUUID(),now=Date.now();
  if(state.revision!==1||state.events.length!==0)return fail();
  return q.tx(()=>{const n=q.get<{n:number}>("SELECT count(*) AS n FROM creative_director_projects WHERE user_id=?",s.userId)?.n??0;
   if(n>=20)throw new Error("Creative project limit");
   q.run("INSERT INTO creative_director_projects(id,user_id,bot_id,generation,thread,revision,state_enc,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",id,...params,1,encrypt(s,id,state),now,now);
   return {id,state};
  });
 },
 list(s:DirectorScope){return q.all<{id:string;revision:number;updated_at:number}>("SELECT id,revision,updated_at FROM creative_director_projects WHERE user_id=? AND bot_id=? AND generation=? AND thread=? ORDER BY updated_at DESC LIMIT 20",...scope(s));},
 read(s:DirectorScope,id:unknown){const r=readRow(s,id);return {id:r.id,state:decode(s,r)};},
 update(s:DirectorScope,id:unknown,expected:unknown,change:(old:DirectorState)=>DirectorState){
  return q.tx(()=>{const r=readRow(s,id);if(r.revision!==expected)throw new Error("Creative project changed");
   const next=change(decode(s,r));if(next.revision!==r.revision+1)return fail();
   const written=q.run("UPDATE creative_director_projects SET revision=?,state_enc=?,updated_at=? WHERE "+where+" AND revision=?",next.revision,encrypt(s,r.id,next),Date.now(),...scope(s),r.id,r.revision);
   if(Number(written.changes)!==1)throw new Error("Creative project changed");return {id:r.id,state:next};
  });
 },
 remove(s:DirectorScope,id:unknown,expected:unknown){
  if(typeof expected!=="number"||!Number.isSafeInteger(expected)||expected<1)return fail();
  const r=q.run("DELETE FROM creative_director_projects WHERE "+where+" AND revision=?",...scope(s),idOf(id),expected);
  if(Number(r.changes)!==1)return fail();
  return {deleted:true,notes:"Live journal removed. Source files, conversation entries and backups are not erased."};
 }
};
