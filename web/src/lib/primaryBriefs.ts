export type BriefKind="finding"|"question"|"blocker"|"result";
export type BriefCard={id:string;title:string;enabled:boolean;counts:{kind:BriefKind;n:number}[];batchState:string|null;queueStatus:string|null};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const kind=(x:unknown):x is BriefKind=>x==="finding"||x==="question"||x==="blocker"||x==="result";
export function parsePrimaryBriefs(raw:unknown):{cards:BriefCard[];available:boolean}|null{
 if(!object(raw)||!Array.isArray(raw.cards)||typeof raw.available!=="boolean")return null;
 const cards:BriefCard[]=[];
 for(const c of raw.cards.slice(0,8)){
  if(!object(c)||typeof c.id!=="string"||!c.id||typeof c.title!=="string"||typeof c.enabled!=="boolean"||!Array.isArray(c.counts))continue;
  const counts:BriefCard["counts"]=[];const seen=new Set<BriefKind>();
  for(const n of c.counts){if(object(n)&&kind(n.kind)&&!seen.has(n.kind)&&typeof n.n==="number"&&Number.isSafeInteger(n.n)&&n.n>0&&n.n<=200){seen.add(n.kind);counts.push({kind:n.kind,n:n.n});}}
  cards.push({id:c.id,title:c.title,enabled:c.enabled,counts,batchState:typeof c.batchState==="string"?c.batchState:null,queueStatus:typeof c.queueStatus==="string"?c.queueStatus:null});
 }
 return {cards,available:raw.available};
}
