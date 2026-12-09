/** Rank complete transcript passages using explainable, local heuristics. No invented words or LLM calls. */
type Cue={start:number;end:number;text:string};
const words=(s:string)=>s.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").match(/[\p{L}\p{N}]+/gu)??[];
const ignored=new Set(words("le la les un une des de du et ou en a au aux ce ces que qui pour sur dans est il elle on nous vous je tu the a an of to in and or is it this that for with"));
export function rankHighlights(cues:readonly Cue[],duration:number,query="",limit=4,maxLength=20){
 if(!Number.isFinite(duration)||duration<.5||duration>300||!Array.isArray(cues)||cues.length>3000||typeof query!=="string"||query.length>300||!Number.isInteger(limit)||limit<1||limit>12||!Number.isFinite(maxLength)||maxLength<3||maxLength>60)throw new TypeError("Invalid highlight input");
 let previous=0;
 for(const c of cues){if(!c||!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<previous-.000001||c.end<=c.start||c.end>duration+.000001||typeof c.text!=="string"||!c.text.trim()||c.text.length>300)throw new TypeError("Invalid transcript");previous=c.end;}
 const terms=new Set(words(query).filter(w=>!ignored.has(w)));
 const candidates:{start:number;end:number;excerpt:string;score:number;matched:string[];reason:string[]}[]=[];
 for(let i=0;i<cues.length;i++){
  const group:Cue[]=[];
  for(let j=i;j<Math.min(cues.length,i+12);j++){
   const cue=cues[j],last=group.at(-1);
   if(last&&cue.start-last.end>1.2)break;
   if(cue.end-cues[i].start>maxLength)break;
   group.push(cue);
   const length=cue.end-group[0].start,excerpt=group.map(x=>x.text.trim()).join(" "),tokens=words(excerpt);
   if(length<3||tokens.length<6)continue;
   const unique=new Set(tokens.filter(w=>!ignored.has(w)&&w.length>1));
   const matched=[...terms].filter(w=>unique.has(w));
   const complete=/[.!?…。！？]["»”)]*$/u.test(excerpt);
   const density=Math.min(1,unique.size/Math.max(1,length*1.5));
   const relevance=terms.size?matched.length/terms.size:0;
   if(terms.size&&!matched.length)continue;
   const score=+(0.5*relevance+0.25*density+0.15*Number(complete)+0.1*Math.min(1,length/8)).toFixed(4);
   candidates.push({start:group[0].start,end:cue.end,excerpt:excerpt.slice(0,600),score,matched,reason:[...(matched.length?["query-match"]:[]),"word-density",...(complete?["sentence-end"]:[])]});
  }
 }
 const selected:typeof candidates=[];
 for(const c of candidates.sort((a,b)=>b.score-a.score||a.start-b.start||a.end-b.end)){
  if(selected.some(s=>c.start<s.end&&s.start<c.end))continue;
  selected.push(c);if(selected.length===limit)break;
 }
 return {method:"transcript-heuristic",candidates:selected,requiresReview:true as const,semanticQualityVerified:false as const};
}
