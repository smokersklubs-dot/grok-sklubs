export type Question={id:string;prompt:string;options:string[];correct:number;explanation:string;points:number};
export type QuizBlock={type:"quiz";title:string;questions:Question[]};
export type PollBlock={type:"poll";title:string;question:string;options:string[]};
export type QuizPoll=QuizBlock|PollBlock;
const fail=():never=>{throw new Error("Invalid quiz or poll");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v))return fail();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return fail();return o;}
export function parseQuizPoll(v:unknown,str:(v:unknown)=>string):QuizPoll{
 const kind=(v as {type?:unknown}|null)?.type;
 const short=(v:unknown,max:number)=>{const s=str(v);if(!s.trim()||s.length>max)return fail();return s;};
 const options=(v:unknown)=>{if(!Array.isArray(v)||v.length<2||v.length>12)return fail();const a=Array.from(v,x=>short(x,200));if(new Set(a).size!==a.length)return fail();return a;};
 if(kind==="poll"){const o=obj(v,["type","title","question","options"]);return {type:kind,title:short(o.title,200),question:short(o.question,400),options:options(o.options)};}
 if(kind!=="quiz")return fail();
 const o=obj(v,["type","title","questions"]);
 if(!Array.isArray(o.questions)||!o.questions.length||o.questions.length>30)return fail();
 const ids=new Set<string>();
 const questions=Array.from(o.questions,raw=>{const q=obj(raw,["id","prompt","options","correct","explanation","points"]);const opts=options(q.options);
 if(typeof q.id!=="string"||!/^[a-zA-Z0-9_-]{1,64}$/.test(q.id)||ids.has(q.id)||typeof q.correct!=="number"||!Number.isInteger(q.correct)||q.correct<0||q.correct>=opts.length||typeof q.points!=="number"||!Number.isInteger(q.points)||q.points<1||q.points>100)return fail();
 ids.add(q.id);return {id:q.id,prompt:short(q.prompt,400),options:opts,correct:q.correct,explanation:short(q.explanation,1000),points:q.points};});
 return {type:kind,title:short(o.title,200),questions};
}
export function scoreQuiz(quiz:QuizBlock,answers:Record<string,number>){
 const results=quiz.questions.map(q=>{const choice=Object.hasOwn(answers,q.id)?answers[q.id]:undefined;const answered=typeof choice==="number"&&Number.isInteger(choice)&&choice>=0&&choice<q.options.length;const correct=answered&&choice===q.correct;return {id:q.id,answered,correct,earned:correct?q.points:0,max:q.points};});
 const earned=results.reduce((s,r)=>s+r.earned,0),max=results.reduce((s,r)=>s+r.max,0);
 return {earned,max,complete:results.every(r=>r.answered),results};
}
export function summarizePoll(poll:PollBlock,votes:number[]){
 if(!Array.isArray(votes)||votes.length>5000||votes.some(v=>!Number.isInteger(v)||v<0||v>=poll.options.length))return fail();
 const counts=poll.options.map(()=>0);for(const v of votes)counts[v]++;
 return {total:votes.length,points:poll.options.map((label,i)=>({label,value:counts[i],percent:votes.length?100*counts[i]/votes.length:0}))};
}
