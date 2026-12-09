/** Review-only cut proposals. Times are source seconds; no media is modified. */
type Span={start:number;end:number};
const finite=(v:unknown,lo:number,hi:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=lo&&v<=hi;
function spans(input:unknown,lo:number,hi:number):Span[]{
  if(!Array.isArray(input)||input.length>240)throw new TypeError("Invalid interval list");
  return input.map(s=>{
    if(!s||!finite(s.start,lo,hi)||!finite(s.end,lo,hi)||s.end<=s.start)throw new TypeError("Invalid interval");
    return {start:s.start,end:s.end};
  }).sort((a,b)=>a.start-b.start);
}
function union(xs:Span[]):Span[]{
  const out:Span[]=[];
  for(const s of xs){const prev=out.at(-1);if(prev&&s.start<=prev.end)prev.end=Math.max(prev.end,s.end);else out.push({...s});}
  return out;
}
function subtract(span:Span,protectedSpans:Span[]):Span[]{
  let at=span.start;const out:Span[]=[];
  for(const p of protectedSpans){if(p.end<=at)continue;if(p.start>=span.end)break;if(p.start>at)out.push({start:at,end:Math.min(p.start,span.end)});at=Math.max(at,p.end);if(at>=span.end)break;}
  if(at<span.end)out.push({start:at,end:span.end});return out;
}
export function reviewSilences(window:Span, quiet:unknown, protectedInput:unknown=[], padding=.15) {
  if(!window||!finite(window.start,0,86400)||!finite(window.end,0,86400)||window.end-window.start<.5||window.end-window.start>60.001||!finite(padding,0,1))throw new TypeError("Invalid review window");
  const {start,end}=window;
  const protectedSpans=union(spans(protectedInput,start,end));
  const candidates=union(spans(quiet,start,end)).flatMap(s=>{
    const inner={start:s.start+padding,end:s.end-padding};
    return inner.end>inner.start?subtract(inner,protectedSpans):[];
  }).filter(s=>s.end-s.start>=.5);
  // Keep each retained segment at least half a second; skip cuts that would strand a tiny segment.
  const cuts:Span[]=[];let cursor=start;
  for(const c of candidates){
    if(cuts.length>=23)break;
    if(c.start-cursor<.5||end-c.end<.5)continue;
    cuts.push(c);cursor=c.end;
  }
  const retained=subtract({start,end},cuts);
  return {window:{start,end},proposals:cuts.map((c,i)=>({...c,id:"silence-"+(i+1),reason:"measured-quiet" as const})),retained,removedSeconds:cuts.reduce((n,c)=>n+c.end-c.start,0),requiresReview:true as const};
}
export function exportMetadataReview(observed:{duration:number;video:null|Record<string,unknown>;audio:null|Record<string,unknown>},expected:{duration:number;width:number;height:number;fps:number;audio:boolean}) {
  if(!finite(expected.duration,.5,300)||!Number.isInteger(expected.width)||!finite(expected.width,1,8192)||!Number.isInteger(expected.height)||!finite(expected.height,1,8192)||!finite(expected.fps,1,120)||typeof expected.audio!=="boolean")throw new TypeError("Invalid export target");
  const v=observed.video,raw=v?.avg_frame_rate;
  const parts=typeof raw==="string"&&/^\d+\/\d+$/.test(raw)?raw.split("/").map(Number):[];
  const fps=parts.length===2&&parts[1]>0?parts[0]/parts[1]:null;
  const checks=[
    {name:"duration",pass:finite(observed.duration,.04,86400)&&Math.abs(observed.duration-expected.duration)<=Math.max(.15,2/expected.fps)},
    {name:"dimensions",pass:v?.width===expected.width&&v?.height===expected.height},
    {name:"average-frame-rate",pass:fps!==null&&Math.abs(fps-expected.fps)<=.05},
    {name:"video-codec",pass:v?.codec_name==="h264"},
    {name:"audio-presence",pass:Boolean(observed.audio)===expected.audio},
    {name:"audio-codec",pass:!expected.audio||observed.audio?.codec_name==="aac"}
  ];
  return {checks,metadataPassed:checks.every(c=>c.pass),observedFps:fps,visualAndAudioInspectionRequired:true as const};
}
