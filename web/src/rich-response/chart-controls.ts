export const chartColors=["#2563eb","#059669","#d97706","#9333ea","#dc2626","#0891b2"] as const;
export type ChartPreferences={zoom:number;panX:number;panY:number;hidden:string[];filter:string;colors:Record<string,string>};
export const defaultPreferences=():ChartPreferences=>({zoom:1,panX:0,panY:0,hidden:[],filter:"",colors:{}});
export type Series={id:string;label:string;values:number[]};
export type ComparisonChart={version:1;title:string;kind:"line"|"bar";unit:string;labels:string[];series:Series[]};
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
function exact(v:unknown,keys:string[]):Record<string,unknown>{if(!plain(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw new Error("Invalid chart object");return v;}
function string(v:unknown,max:number):string{if(typeof v!=="string"||v.length>max)throw new Error("Invalid text");return v;}
function list(v:unknown,max:number):unknown[]{if(!Array.isArray(v)||!v.length||v.length>max)throw new Error("Invalid list");return Array.from(v);}
export function parseComparison(input:unknown):ComparisonChart{
 const o=exact(input,["version","title","kind","unit","labels","series"]);
 if(o.version!==1||(o.kind!=="line"&&o.kind!=="bar"))throw new Error("Invalid chart version or kind");
 const labels=list(o.labels,200).map(x=>string(x,120));
 const ids=new Set<string>();
 const series=list(o.series,8).map(v=>{const s=exact(v,["id","label","values"]);const id=string(s.id,40);if(!/^[a-zA-Z0-9_-]+$/.test(id)||ids.has(id))throw new Error("Invalid series id");ids.add(id);const values=list(s.values,200).map(x=>{if(typeof x!=="number"||!Number.isFinite(x)||Math.abs(x)>1e12)throw new Error("Invalid value");return x;});if(values.length!==labels.length)throw new Error("Mismatched series");return {id,label:string(s.label,120),values};});
 return {version:1,title:string(o.title,200),kind:o.kind,unit:string(o.unit,32),labels,series};
}
export function normalizePreferences(input:unknown,ids:string[]):ChartPreferences{
 const p=plain(input)?input:{};
 const clamp=(v:unknown,min:number,max:number,fallback:number)=>typeof v==="number"&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback;
 const colors:Record<string,string>=Object.create(null);
 if(plain(p.colors))for(const id of ids){const c=Object.hasOwn(p.colors,id)?p.colors[id]:undefined;if(typeof c==="string"&&/^#[0-9a-f]{6}$/i.test(c))colors[id]=c;}
 return {zoom:clamp(p.zoom,1,8,1),panX:clamp(p.panX,-1,1,0),panY:clamp(p.panY,-1,1,0),hidden:ids.filter(id=>Array.isArray(p.hidden)&&p.hidden.includes(id)),filter:typeof p.filter==="string"?p.filter.slice(0,120):"",colors};
}
export function selectRows(chart:ComparisonChart,p:ChartPreferences){
 const indices=chart.labels.flatMap((label,i)=>label.toLowerCase().includes(p.filter.toLowerCase())?[i]:[]);
 const series=chart.series.filter(s=>!p.hidden.includes(s.id));
 return {indices,series};
}
export function viewportBox(p:ChartPreferences,w:number,h:number){const width=w/p.zoom,height=h/p.zoom;return [(w-width)*(p.panX+1)/2,(h-height)*(p.panY+1)/2,width,height].join(" ");}
