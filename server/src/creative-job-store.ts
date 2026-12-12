import {q} from "./db.js";
import {sealValue,unsealValue} from "./datakey.js";
import {bots} from "./store.js";
import {parseCreativeJob,transitionCreativeJob,recoverCreativeJob,validJobId,type CreativeJob,type CreativeJobPhase} from "./creative-job-state.js";
import type {DirectorScope} from "./creative-director-store.js";
export type CreativeJobScope=DirectorScope&{workerId:string};
export const creativeJobsEnabled=()=>process.env.CREATIVE_JOBS_ENABLED==="1";
const fail=():never=>{throw new Error("Creative job unavailable");};
function scope(s:CreativeJobScope){
 const b=bots.byId(s.botId);
 if(!creativeJobsEnabled()||!b||b.userId!==s.userId||b.generation!==s.generation||!Number.isSafeInteger(s.generation)||s.generation<0||!Number.isSafeInteger(s.thread)||s.thread<0)return fail();
 return [s.userId,s.botId,s.generation,s.thread,validJobId(s.workerId)] as const;
}
type Row={id:string;revision:number;state_enc:string;updated_at:number};
const where="user_id=? AND bot_id=? AND generation=? AND thread=? AND worker_id=? AND id=?";
function encrypt(s:CreativeJobScope,state:CreativeJob){return sealValue(JSON.stringify({scope:scope(s),state:parseCreativeJob(state)}));}
function decode(s:CreativeJobScope,r:Row){
 const plain=unsealValue(r.state_enc);if(!plain)return fail();
 const e=JSON.parse(plain),state=parseCreativeJob(e.state);
 if(JSON.stringify(e.scope)!==JSON.stringify(scope(s))||state.id!==r.id||state.workerId!==s.workerId||state.revision!==r.revision)return fail();
 return state;
}
function row(s:CreativeJobScope,id:string){return q.get<Row>("SELECT id,revision,state_enc,updated_at FROM creative_jobs WHERE "+where,...scope(s),validJobId(id))??fail();}
export const creativeJobStore={
 create(s:CreativeJobScope,raw:CreativeJob){
  const state=parseCreativeJob(raw),params=scope(s);
  if(state.workerId!==s.workerId||state.phase!=="prepared"||state.revision!==1)return fail();
  return q.tx(()=>{const n=q.get<{n:number}>("SELECT count(*) AS n FROM creative_jobs WHERE user_id=?",s.userId)?.n??0;
   if(n>=100)throw Error("Creative job journal limit");
   const now=Date.now();
   q.run("INSERT INTO creative_jobs(id,user_id,bot_id,generation,thread,worker_id,revision,state_enc,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)",state.id,...params,1,encrypt(s,state),now,now);
   return state;
  });
 },
 read(s:CreativeJobScope,id:string){return decode(s,row(s,id));},
 list(s:CreativeJobScope){return q.all<Row>("SELECT id,revision,state_enc,updated_at FROM creative_jobs WHERE user_id=? AND bot_id=? AND generation=? AND thread=? AND worker_id=? ORDER BY updated_at DESC LIMIT 100",...scope(s)).map(r=>decode(s,r));},
 transition(s:CreativeJobScope,id:string,expected:number,phase:CreativeJobPhase,outputDigest:string|null=null){
  return q.tx(()=>{const old=decode(s,row(s,id)),next=transitionCreativeJob(old,expected,phase,outputDigest);
   const r=q.run("UPDATE creative_jobs SET revision=?,state_enc=?,updated_at=? WHERE "+where+" AND revision=?",next.revision,encrypt(s,next),Date.now(),...scope(s),id,expected);
   if(Number(r.changes)!==1)return fail();return next;
  });
 },
 recover(s:CreativeJobScope,id:string){
  const old=this.read(s,id),next=recoverCreativeJob(old);
  return next===old||next.revision===old.revision?old:this.transition(s,id,old.revision,next.phase);
 }
};
