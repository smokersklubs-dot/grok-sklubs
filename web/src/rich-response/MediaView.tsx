import {createContext,useContext,useEffect,useId,useRef,useState,type ReactNode} from "react";
import {createMediaBudget,assetMimeTypes,validateAssetMetadata,moveCarousel,type AssetKind,type MediaItem,type MediaBlock} from "./media-contract";
type MediaContextValue={budget:ReturnType<typeof createMediaBudget>;assets?:ReadonlyMap<string,Blob>};
const MediaContext=createContext<MediaContextValue|null>(null);
// Assets are supplied by the trusted host, not by the declarative payload. Only explicit user selection loads a blob.
export function MediaScope({assets,children}:{assets?:ReadonlyMap<string,Blob>;children:ReactNode}){
 const [budget]=useState(createMediaBudget);
 return <MediaContext.Provider value={{budget,assets}}>{children}</MediaContext.Provider>;
}
function LocalAsset({kind,item}:{kind:AssetKind;item:MediaItem}){
 const id=useId(),picker=useRef<HTMLInputElement>(null),[file,setFile]=useState<Blob|null>(null),[source,setSource]=useState<{file:Blob;url:string}|null>(null),[error,setError]=useState("");
 const scope=useContext(MediaContext),[fallbackBudget]=useState(createMediaBudget),budget=scope?.budget??fallbackBudget,key=useRef(Symbol("media"));
 useEffect(()=>()=>budget.release(key.current),[budget]);
 useEffect(()=>{if(!file){setSource(null);return;}const url=URL.createObjectURL(file);setSource({file,url});return ()=>URL.revokeObjectURL(url);},[file]);
 const src=source?.file===file?source?.url:undefined;
 function clear(){budget.release(key.current);setFile(null);setError("");if(picker.current)picker.current.value="";}
 function choose(next:Blob|undefined){clear();if(!next)return;try{validateAssetMetadata(kind,next);budget.reserve(key.current,next.size);setFile(next);}catch{setError("Unsupported media type, size or session quota.");}}
 const trustedAsset=scope?.assets?.get(item.id);
 return <figure style={{margin:0,minWidth:0,display:"grid",gap:6}}>
 <figcaption><strong>{item.label}</strong>{item.caption&&<p>{item.caption}</p>}</figcaption>
 <label htmlFor={id}>Choose a local {kind} file</label>
 <input id={id} ref={picker} type="file" accept={assetMimeTypes[kind].join(",")} onChange={e=>choose(e.target.files?.[0])}/>
 {trustedAsset&&<button type="button" onClick={()=>choose(trustedAsset)}>Preview host-provided resource</button>}
 <small>Local preview only. No upload or external URL. Up to 12 selected assets and 100 MB per response session. Files are not included in exports.</small>
 {src&&kind==="image"&&<img src={src} alt={item.alt} loading="lazy" decoding="async" style={{width:"100%",maxHeight:420,objectFit:"contain"}} onError={()=>setError("Image could not be decoded.")}/>}
 {src&&kind==="video"&&<video src={src} aria-label={item.alt} controls playsInline preload="none" style={{width:"100%",maxHeight:420}} onError={()=>setError("Video playback unavailable for this file.")}/>}
 {src&&kind==="audio"&&<audio src={src} aria-label={item.alt} controls preload="none" style={{maxWidth:"100%"}} onError={()=>setError("Audio playback unavailable for this file.")}/>}
 {file&&<button type="button" onClick={clear}>Remove local file</button>}
 {error&&<p role="alert">{error}</p>}
 </figure>;
}
function Carousel({spec}:{spec:Extract<MediaBlock,{type:"carousel"}>}){
 const [index,setIndex]=useState(0);
 return <section><h3>{spec.title}</h3><div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><button type="button" disabled={index===0} onClick={()=>setIndex(i=>moveCarousel(spec.items.length,i,-1))}>Previous</button><span role="status">{index+1} / {spec.items.length}</span><button type="button" disabled={index===spec.items.length-1} onClick={()=>setIndex(i=>moveCarousel(spec.items.length,i,1))}>Next</button></div>
 <LocalAsset key={spec.items[index].id} kind="image" item={spec.items[index]}/><small>Changing slide releases its local file. No automatic slide changes.</small></section>;
}
export function MediaView({spec}:{spec:MediaBlock}){
 if(spec.type==="image"||spec.type==="video"||spec.type==="audio")return <LocalAsset key={JSON.stringify(spec)} kind={spec.type} item={spec.item}/>;
 if(spec.type==="gallery")return <section><h3>{spec.title}</h3><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,240px),1fr))",gap:12}}>{spec.items.map(item=><LocalAsset key={JSON.stringify(item)} kind="image" item={item}/>)}</div></section>;
 if(spec.type==="carousel")return <Carousel key={JSON.stringify(spec)} spec={spec}/>;
 if(spec.type==="document-preview")return <article><h3>{spec.title}</h3><p>{spec.format.toUpperCase()}{spec.pages!==null?" · "+spec.pages+" pages (supplied)":""}</p><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{spec.excerpt||"No excerpt supplied."}</p><small>Supplied text excerpt only, not a rendered or independently verified document. Open the original through the authorized file library.</small></article>;
 if(spec.type==="code-preview")return <figure style={{margin:0,minWidth:0}}><figcaption>{spec.title} · {spec.language}</figcaption><pre tabIndex={0} style={{overflow:"auto",maxHeight:360,whiteSpace:"pre"}}><code>{spec.code}</code></pre><small>Source text only. No execution.</small></figure>;
 if(spec.type==="svg-preview")return <figure style={{margin:0}}><figcaption>{spec.title}</figcaption><svg viewBox={`0 0 ${spec.width} ${spec.height}`} role="img" aria-label={spec.title} width="100%" style={{maxHeight:420}}>{spec.shapes.map((s,i)=>s.kind==="rect"?<rect key={i} x={s.x} y={s.y} width={s.width} height={s.height} fill={s.color}/>:s.kind==="circle"?<circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill={s.color}/>:<line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.color} strokeWidth={2}/>)}</svg></figure>;
 if(spec.type==="media-caption")return <div><p>{spec.text}</p>{spec.credit&&<small>Credit (supplied): {spec.credit}</small>}</div>;
 if(spec.type==="file-card")return <article style={{border:"1px solid #8794aa66",borderRadius:10,padding:12,overflowWrap:"anywhere"}}><strong>{spec.name}</strong><p>{spec.format.toUpperCase()} · {spec.bytes===null?"Size unknown":spec.bytes.toLocaleString()+" bytes"}</p><p>{spec.description}</p><small>Supplied metadata only; no file access or download granted.</small></article>;
 return null;
}
