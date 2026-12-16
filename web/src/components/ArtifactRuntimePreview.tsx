import {useEffect,useLayoutEffect,useRef,useState} from "react";
import { ArtifactFrame } from "./ArtifactFrame";
type RuntimeProps={src:string;title:string;active:boolean;token:string;botId?:string;thread?:number;enabled:boolean};
type Viewport="auto"|"mobile"|"tablet";
export function ArtifactRuntimePreview(props:RuntimeProps){
 return <RuntimeSession key={props.src} {...props}/>;
}
function RuntimeSession({src,title,active,token,botId,thread,enabled}:RuntimeProps){
 const host=useRef<HTMLDivElement>(null),[running,setRunning]=useState(true),[generation,setGeneration]=useState(0),[viewport,setViewport]=useState<Viewport>("auto"),[loaded,setLoaded]=useState(false),[elapsed,setElapsed]=useState<number|null>(null),[timedOut,setTimedOut]=useState(false),[full,setFull]=useState(false),[error,setError]=useState(""),[stopOnHide,setStopOnHide]=useState(false);
 const mountedPreview=running&&(active||!stopOnHide);
 const started=useRef(0);
 useLayoutEffect(()=>{
  if(!mountedPreview)return;
  started.current=performance.now();setLoaded(false);setElapsed(null);setTimedOut(false);
  const timer=window.setTimeout(()=>setTimedOut(true),10000);
  return ()=>window.clearTimeout(timer);
 },[mountedPreview,generation]);
 useEffect(()=>{const update=()=>setFull(document.fullscreenElement===host.current);document.addEventListener("fullscreenchange",update);return ()=>document.removeEventListener("fullscreenchange",update);},[]);
 async function fullscreen(){try{if(document.fullscreenElement===host.current)await document.exitFullscreen();else if(host.current?.requestFullscreen)await host.current.requestFullscreen();else throw new Error();setError("");}catch{setError("Plein écran indisponible sur cet appareil.");}}
 const width=viewport==="mobile"?390:viewport==="tablet"?768:undefined;
 return <div ref={host} style={{display:"flex",flexDirection:"column",gap:6,minHeight:0,flex:1,background:"var(--bg, #fff)"}}>
 <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
 <button type="button" className="btn btn-small" onClick={()=>{setRunning(false);setLoaded(false);setElapsed(null);setTimedOut(false);}} disabled={!running}>Arrêter</button>
 <button type="button" className="btn btn-small" onClick={()=>{setLoaded(false);setElapsed(null);setTimedOut(false);setGeneration(n=>n+1);setRunning(true);}}>Redémarrer</button>
 <label>Écran <select value={viewport} onChange={e=>setViewport(e.target.value as Viewport)}><option value="auto">Adaptatif</option><option value="mobile">Mobile 390 px</option><option value="tablet">Tablette 768 px</option></select></label>
 <label><input type="checkbox" checked={stopOnHide} onChange={e=>setStopOnHide(e.target.checked)}/> Arrêter si onglet masqué</label>
 <button type="button" className="btn btn-small" onClick={()=>void fullscreen()}>{full?"Quitter le plein écran":"Plein écran"}</button>
 </div>
 <p role="status">{!running?"Aperçu arrêté.":!mountedPreview?"Aperçu détaché (onglet masqué).":loaded?`Événement de chargement reçu (${elapsed??0} ms). Le bon fonctionnement de l'application n'est pas vérifié.`:timedOut?"Chargement non confirmé après 10 s. Vous pouvez arrêter ou redémarrer.":"Chargement de l'aperçu enregistré…"}</p>
 {error&&<p role="alert">{error}</p>}
 {mountedPreview&&<div style={{overflow:"auto",minHeight:280,flex:1}}><ArtifactFrame key={generation} token={token} enabled={enabled} botId={botId} thread={thread} src={src} title={title} style={{width:width?width+"px":"100%",maxWidth:"none",height:full?"calc(100vh - 100px)":"100%",minHeight:280,display:"block",margin:"0 auto"}} onLoad={()=>{setElapsed(Math.max(0,Math.round(performance.now()-started.current)));setLoaded(true);}}/></div>}
 <small>Arrêter ou redémarrer détruit l'aperçu et son état local. Par défaut, changer d'onglet conserve cet état et peut laisser l'application active ; l'option d'arrêt le détruit. La mesure concerne le chargement de l'iframe, pas le CPU ni la mémoire.</small>
 </div>;
}
