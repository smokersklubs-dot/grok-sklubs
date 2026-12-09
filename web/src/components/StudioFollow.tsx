import { useEffect, useRef, useState } from "react";
import { t as tr, useLocale } from "../i18n";
import { bakeFixedMaskTrack, bakeSimilarityMaskTrack } from "../../../server/src/studio-layer-track";
import type { StudioLayer } from "../../../server/src/studiolayers";
import { studioRoiFromPoints, validStudioRoi, type StudioRoi } from "../lib/studioRoi";
import { api, errText } from "../api";
import { mediaUrl, validStory, type Scene, type Story } from "../lib/studioStory";
import { trackAt } from "../lib/studioPresets";
import { platformSpecs } from "../../../server/src/studioplatforms";
import { studioTrackModes, trackPath, type StudioTrack, type StudioTrackManual, type StudioTrackMode } from "../../../server/src/studioreframe";
import "./StudioFollow.css";

const modeKey = { auto: "studio.follow.mode.auto", glide: "studio.follow.mode.glide", cut: "studio.follow.mode.cut" } as const;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clampTo = (n: number, half: number) => half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, n));

/** Width / height of the film (its platform preset, or its format), as the server's filmRatio. */
function ratioOf(story: Story) {
  const spec = story.platform ? platformSpecs[story.platform] : undefined;
  return spec ? spec.width / spec.height : story.aspect === "vertical" ? 9 / 16 : story.aspect === "square" ? 1 : 16 / 9;
}

/**
 * « Suivre le visage » (F4) on a video shot: the rush is analysed on the bot's computer, then the frame follows the
 * subject. The whole rush is shown with the frame over it at the playhead: drag it (or use the arrow keys) to place
 * a frame by hand; the smoothing goes through the user's frames. Every change is an ordinary, undoable change.
 */
export function StudioFollow({ bot, story, scene, local, onPatch, disabled=false, onLayers }: {
  bot: string; story: Story; scene: Scene; local: number; onPatch: (patch: Partial<Scene>) => void; disabled?:boolean; onLayers?:(layers:StudioLayer[])=>void;
}) {
  const track = scene.track?.of === scene.media ? scene.track : undefined;
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [drag, setDrag] = useState<{ x: number; y: number; second: boolean } | null>(null);
  const video = useRef<HTMLVideoElement>(null), view = useRef<HTMLDivElement>(null);
  const at = r3((scene.mediaIn ?? 0) + Math.min(Math.max(0, local), scene.seconds));
  useEffect(() => { const v = video.current; if (v && Math.abs(v.currentTime - at) > 0.04) v.currentTime = at; }, [at, track]);

  const analyse = async (mode: StudioTrackMode, split = !!track?.split) => {
    setBusy(true); setError("");
    try {
      const r = await api<{ track: StudioTrack }>("POST", `/bots/${bot}/video-studio/reframe`,
        { media: scene.media, start: scene.mediaIn ?? 0, length: scene.seconds, ratio: ratioOf(story), mode, ...(scene.focus ? { focus: scene.focus } : {}), ...(split ? { split } : {}) });
      onPatch({ track: r.track });
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  /** The track with new frames placed by hand (`second`: those of the bottom person in the split view) or a new mode. */
  const rebuild = (t: StudioTrack, manual: StudioTrackManual[] | undefined, mode = t.mode, second?: StudioTrackManual[]): StudioTrack => {
    const { manual: _old, split, ...rest } = t;
    const bottom = split && (second ?? split.manual);
    return { ...rest, mode, ...(manual?.length ? { manual } : {}), path: trackPath(t.seen, manual, mode, t.crop, scene.focus),
      ...(split ? { split: { seen: split.seen, ...(bottom?.length ? { manual: bottom } : {}), path: trackPath(split.seen, bottom, mode, t.crop, scene.focus) } } : {}) };
  };
  if (!track) return <div className="studio-picker studio-follow">
    <span className="studio-picker-label">{tr("studio.follow.title")}</span>
    <p className="studio-picker-hint">{tr("studio.follow.hint")}</p>
    <div className="studio-actions">
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyse("auto", false)}>{tr(busy ? "studio.follow.busy" : "studio.follow.start")}</button>
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyse("auto", true)}>{tr("studio.follow.splitStart")}</button>
    </div>
    {error && <p className="studio-follow-error" role="alert">{error}</p>}
    <ObjectSelection key={scene.media+"/"+(scene.mediaIn??0)} bot={bot} story={story} scene={scene} disabled={disabled||busy} onPatch={onPatch} onLayers={onLayers}/>
  </div>;

  const [cw, ch] = track.crop;
  const place = (x: number, y: number) => ({ x: r3(clampTo(x, cw / 2)), y: r3(clampTo(y, ch / 2)) });
  const commit = (p: { x: number; y: number }, second = false) => {
    const own = second ? track.split?.manual : track.manual;
    const marks = [...(own ?? []).filter(m => Math.abs(m.t - at) > 0.25), { t: at, ...place(p.x, p.y) }].sort((a, b) => a.t - b.t).slice(-60);
    onPatch({ track: second ? rebuild(track, track.manual, track.mode, marks) : rebuild(track, marks) });
  };
  const fromPointer = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    return place((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  // The box nearest to where the pointer goes down is the one dragged (in the split view, one box per person).
  const nearest = (p: { x: number; y: number }) => !!track.split &&
    Math.hypot(p.x - trackAt(track.split.path, at).x, p.y - trackAt(track.split.path, at).y) < Math.hypot(p.x - trackAt(track.path, at).x, p.y - trackAt(track.path, at).y);
  const box = (second: boolean) => {
    const shown = drag && drag.second === second ? drag : trackAt(second ? track.split!.path : track.path, at);
    return <div key={second ? "b" : "a"} className={"studio-follow-box" + (second ? " is-second" : "")} role="slider" tabIndex={0}
      aria-label={tr(second ? "studio.follow.box2" : "studio.follow.box")}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown.x * 100)}
      style={{ left: `${(shown.x - cw / 2) * 100}%`, width: `${cw * 100}%`, top: `${(shown.y - ch / 2) * 100}%`, height: `${ch * 100}%` }}
      onKeyDown={e => {
        const step = e.shiftKey ? 0.1 : 0.02, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!d) return;
        e.preventDefault();
        commit({ x: shown.x + d[0], y: shown.y + d[1] }, second);
      }} />;
  };
  const found = track.seen.length ? Math.round(100 * track.seen.filter(s => s[1] >= 0).length / track.seen.length) : 0;
  const frame = ratioOf(story) * (track.split ? 2 : 1);
  const aspect = track.crop[1] >= 1 ? frame / track.crop[0] : frame * track.crop[1];
  return <div className="studio-picker studio-follow">
    <span className="studio-picker-label">{tr("studio.follow.title")}</span>
    <div ref={view} className="studio-follow-view" style={{ aspectRatio: String(aspect) }}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); const p = fromPointer(e); setDrag({ ...p, second: nearest(p) }); }}
      onPointerMove={e => { if (drag) setDrag({ ...fromPointer(e), second: drag.second }); }}
      onPointerUp={e => { if (drag) { commit(fromPointer(e), drag.second); setDrag(null); } }}
      onPointerCancel={() => setDrag(null)}>
      <video ref={video} src={mediaUrl(bot, scene.media)} muted playsInline preload="auto" aria-hidden="true" />
      {box(false)}
      {track.split && box(true)}
      {[...(track.manual ?? []), ...(track.split?.manual ?? [])].filter(m => Math.abs(m.t - at) <= 0.25).map(m => <i key={m.t + "/" + m.x} className="studio-follow-mark" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }} />)}
    </div>
    <p className="studio-picker-hint">{tr("studio.follow.dragHint")}</p>
    <div className="studio-follow-modes" role="radiogroup" aria-label={tr("studio.follow.modes")}>
      {studioTrackModes.map(m => <button key={m} type="button" role="radio" className="studio-gfx-cat" aria-checked={track.mode === m}
        onClick={() => onPatch({ track: rebuild(track, track.manual, m) })}>{tr(modeKey[m])}</button>)}
    </div>
    <p className="studio-picker-hint">{tr("studio.follow.stats", { found, moves: Math.max(0, track.path.length - 1), marks: track.manual?.length ?? 0 })}</p>
    {found < 20 && <p className="studio-picker-hint">{tr("studio.follow.fewFound")}</p>}
    <button type="button" className="btn btn-small" aria-pressed={!!track.split} disabled={busy} onClick={() => void analyse(track.mode, !track.split)}>{tr("studio.follow.split")}</button>
    {track.split && <p className="studio-picker-hint">{tr("studio.follow.splitHint")}</p>}
    <div className="studio-actions">
      {track.manual?.length || track.split?.manual?.length ? <button type="button" className="btn btn-small" onClick={() => onPatch({ track: rebuild(track, undefined, track.mode, []) })}>{tr("studio.follow.clearMarks")}</button> : null}
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyse(track.mode)}>{tr(busy ? "studio.follow.busy" : "studio.follow.again")}</button>
      <button type="button" className="btn btn-small" onClick={() => onPatch({ track: undefined })}>{tr("studio.follow.stop")}</button>
    </div>
    {error && <p className="studio-follow-error" role="alert">{error}</p>}
  </div>;
}

const objectLabels={
  "en": {
    "title": "Track an object",
    "hint": "Select a textured object on the first source frame by dragging, or enter percentages.",
    "x": "X (%)",
    "y": "Y (%)",
    "w": "Width (%)",
    "h": "Height (%)",
    "target": "Tracking target",
    "camera": "Camera framing",
    "transform": "Track rotation and scale (up to 10 s)",
    "bounds": "Region must fit inside the frame; width and height 4–65%.",
    "run": "Analyse selected object",
    "changed": "Project changed. Run the analysis again.",
    "lost": "No reliable object detected."
  },
  "fr": {
    "title": "Suivre un objet",
    "hint": "Sur la première image source, dessine un rectangle autour d’un objet texturé ou saisis les pourcentages.",
    "x": "X (%)",
    "y": "Y (%)",
    "w": "Largeur (%)",
    "h": "Hauteur (%)",
    "target": "Cible du suivi",
    "camera": "Cadrage caméra",
    "transform": "Suivre rotation et échelle (10 s max.)",
    "bounds": "Zone dans l’image, largeur et hauteur de 4 à 65 %.",
    "run": "Analyser l’objet sélectionné",
    "changed": "Le projet a changé. Relance l’analyse.",
    "lost": "Aucun objet détecté de façon fiable."
  },
  "de": {
    "title": "Objekt verfolgen",
    "hint": "Im ersten Quellbild ein strukturiertes Objekt markieren oder Prozentwerte eingeben.",
    "x": "X (%)",
    "y": "Y (%)",
    "w": "Breite (%)",
    "h": "Höhe (%)",
    "target": "Tracking-Ziel",
    "camera": "Kamerarahmen",
    "transform": "Drehung und Skalierung verfolgen (max. 10 s)",
    "bounds": "Bereich im Bild; Breite und Höhe 4–65 %.",
    "run": "Objekt analysieren",
    "changed": "Projekt geändert. Analyse wiederholen.",
    "lost": "Kein zuverlässiges Objekt erkannt."
  },
  "es": {
    "title": "Seguir un objeto",
    "hint": "Marca un objeto con textura en el primer fotograma o introduce porcentajes.",
    "x": "X (%)",
    "y": "Y (%)",
    "w": "Anchura (%)",
    "h": "Altura (%)",
    "target": "Destino del seguimiento",
    "camera": "Encuadre de cámara",
    "transform": "Seguir rotación y escala (máx. 10 s)",
    "bounds": "Zona dentro del fotograma; anchura y altura del 4 al 65 %.",
    "run": "Analizar objeto",
    "changed": "El proyecto cambió. Repite el análisis.",
    "lost": "No se detectó un objeto fiable."
  },
  "it": {
    "title": "Segui un oggetto",
    "hint": "Seleziona un oggetto con texture nel primo fotogramma o inserisci percentuali.",
    "x": "X (%)",
    "y": "Y (%)",
    "w": "Larghezza (%)",
    "h": "Altezza (%)",
    "target": "Destinazione",
    "camera": "Inquadratura",
    "transform": "Segui rotazione e scala (max 10 s)",
    "bounds": "Area nel fotogramma; larghezza e altezza 4–65%.",
    "run": "Analizza oggetto",
    "changed": "Il progetto è cambiato. Ripeti l’analisi.",
    "lost": "Nessun oggetto rilevato con affidabilità."
  },
  "pt": {
    "title": "Seguir um objeto",
    "hint": "Seleciona um objeto com textura no primeiro fotograma ou introduz percentagens.",
    "x": "X (%)",
    "y": "Y (%)",
    "w": "Largura (%)",
    "h": "Altura (%)",
    "target": "Alvo do seguimento",
    "camera": "Enquadramento",
    "transform": "Seguir rotação e escala (máx. 10 s)",
    "bounds": "Zona dentro da imagem; largura e altura de 4–65%.",
    "run": "Analisar objeto",
    "changed": "O projeto mudou. Repete a análise.",
    "lost": "Nenhum objeto detetado de forma fiável."
  },
  "zh": {
    "title": "跟踪物体",
    "hint": "在源视频首帧框选有纹理的物体，或输入百分比。",
    "x": "X (%)",
    "y": "Y (%)",
    "w": "宽度 (%)",
    "h": "高度 (%)",
    "target": "跟踪目标",
    "camera": "相机取景",
    "transform": "跟踪旋转和缩放（最多10秒）",
    "bounds": "区域须在画面内，宽高均为4–65%。",
    "run": "分析所选物体",
    "changed": "项目已更改，请重新分析。",
    "lost": "未可靠检测到物体。"
  }
} as const;

// CS04.12: the raw first source frame is the only selection surface, not the cropped film preview.
function ObjectSelection({bot,story,scene,disabled,onPatch,onLayers}:{
 bot:string;story:Story;scene:Scene;disabled:boolean;onPatch:(patch:Partial<Scene>)=>void;
 onLayers?:(layers:StudioLayer[])=>void;
}){
 const locale=useLocale();
 const t=(key:keyof typeof objectLabels.en)=> (objectLabels[locale]??objectLabels.en)[key];
 const [roi,setRoi]=useState<StudioRoi>({x:.25,y:.25,w:.5,h:.5});
 const [ready,setReady]=useState(false),[aspect,setAspect]=useState(16/9),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [maskId,setMaskId]=useState(""),[similarity,setSimilarity]=useState(false);
 const start=useRef<{x:number;y:number}|null>(null),video=useRef<HTMLVideoElement>(null),pending=useRef(false),alive=useRef(true);
 const latest=useRef({story,scene,disabled,onPatch,onLayers});
 latest.current={story,scene,disabled,onPatch,onLayers};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const mediaIn=scene.mediaIn??0;
 useEffect(()=>{setReady(false);const v=video.current;if(v&&v.readyState>=1){try{v.currentTime=mediaIn;if(v.readyState>=2&&Math.abs(v.currentTime-mediaIn)<.04&&!v.seeking)setReady(true);}catch{}}},[mediaIn,scene.media]);
 const shotIndex=story.scenes.indexOf(scene),shotStart=story.scenes.slice(0,Math.max(0,shotIndex)).reduce((n,s)=>n+s.seconds,0);
 const masks=onLayers&&shotIndex>=0&&scene.focus&&!scene.track&&!scene.camera&&!scene.technique&&!scene.transition&&!story.scenes[shotIndex+1]?.transition&&!story.motion
  ?(story.layers??[]).filter(m=>m.kind==="shape"&&!m.parent&&!m.off&&!m.pulse&&(m.ax===undefined||m.ax===.5)&&(m.ay===undefined||m.ay===.5)&&Math.abs(m.start-shotStart)<.001&&Math.abs(m.length-scene.seconds)<.001&&story.layers?.some(x=>x.mask===m.id&&x.kind!=="adjust"))
  :[];
 const mask=masks.find(m=>m.id===maskId);
 const canRun=!disabled&&!busy&&ready&&validStudioRoi(roi)&&(!maskId||!!mask)&&(!mask||!similarity||scene.seconds<=10);
 const coords=(e:React.PointerEvent<HTMLDivElement>)=>{const b=e.currentTarget.getBoundingClientRect();return {x:(e.clientX-b.left)/b.width,y:(e.clientY-b.top)/b.height};};
 const run=async()=>{
  if(!canRun||pending.current)return;
  pending.current=true;setBusy(true);setError("");
  const requested=latest.current;
  try{
   const r=await api<{track:StudioTrack&{transforms?:number[][]}}>("POST",`/bots/${bot}/video-studio/reframe`,
    {media:scene.media,start:mediaIn,length:scene.seconds,ratio:ratioOf(story),mode:"auto",...(scene.focus?{focus:scene.focus}:{}),roi,...(mask&&similarity?{similarity:true}:{})});
   if(!alive.current)return;
   const current=latest.current;
   if(current.story!==requested.story||current.scene!==requested.scene||current.disabled){setError(t("changed"));return;}
   if(!r.track||r.track.of!==scene.media||!Array.isArray(r.track.seen)||!r.track.seen.some(s=>s[1]>=0))throw Error(t("lost"));
   if(mask&&scene.focus&&current.onLayers){
    const keys=similarity?bakeSimilarityMaskTrack(mask,r.track.transforms??[],r.track.crop,scene.focus,mediaIn):bakeFixedMaskTrack(mask,r.track.seen,r.track.crop,scene.focus,mediaIn);
    const layers=(story.layers??[]).map(l=>l.id===mask.id?{...l,keys}:l);
    if(!validStory({...story,layers}))throw Error(tr("studio.gfx.invalid"));
    current.onLayers(layers);
   }else{
    const {transforms:_unused,...track}=r.track;
    const scenes=story.scenes.map(s=>s===scene?{...s,track}:s);
    if(!validStory({...story,scenes}))throw Error(tr("studio.gfx.invalid"));
    current.onPatch({track});
   }
  }catch(e){if(alive.current)setError(errText(e));}
  finally{pending.current=false;if(alive.current)setBusy(false);}
 };
 return <fieldset className="studio-picker studio-follow" disabled={disabled||busy}>
  <legend>{t("title")}</legend>
  <p className="studio-picker-hint">{t("hint")}</p>
  <div className="studio-follow-view" style={{aspectRatio:String(aspect)}}
   onPointerDown={e=>{if(!ready||disabled||busy)return;e.currentTarget.setPointerCapture(e.pointerId);start.current=coords(e);}}
   onPointerMove={e=>{if(start.current)setRoi(studioRoiFromPoints(start.current,coords(e)));}}
   onPointerUp={e=>{if(start.current)setRoi(studioRoiFromPoints(start.current,coords(e)));start.current=null;}}
   onPointerCancel={()=>{start.current=null;}}>
   <video ref={video} src={mediaUrl(bot,scene.media)} muted playsInline preload="auto" aria-hidden="true"
    onLoadedMetadata={e=>{const v=e.currentTarget;if(v.videoWidth&&v.videoHeight)setAspect(v.videoWidth/v.videoHeight);try{v.currentTime=mediaIn;}catch{setReady(false);}}}
    onLoadedData={e=>{const v=e.currentTarget;setReady(!v.seeking&&Math.abs(v.currentTime-mediaIn)<.05);}}
    onSeeked={e=>setReady(Math.abs(e.currentTarget.currentTime-mediaIn)<.05)}
    onError={()=>setReady(false)}/>
   {ready&&<div className="studio-follow-box" aria-hidden="true" style={{pointerEvents:"none",left:roi.x*100+"%",top:roi.y*100+"%",width:roi.w*100+"%",height:roi.h*100+"%"}}/>}
  </div>
  <div className="studio-pair">
   {(["x","y","w","h"] as const).map(k=><label key={k}>{t(k)}
    <input className="input" type="number" min="0" max="100" step="1" value={Math.round(roi[k]*100)}
     onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n))setRoi(v=>({...v,[k]:n/100}));}}/>
   </label>)}
  </div>
  {masks.length>0&&<label>{t("target")}
   <select className="input" value={maskId} onChange={e=>{setMaskId(e.target.value);setSimilarity(false);}}>
    <option value="">{t("camera")}</option>
    {masks.map(m=><option key={m.id} value={m.id}>{m.name??m.id}</option>)}
   </select>
  </label>}
  {mask&&<label className="studio-check"><input type="checkbox" checked={similarity} disabled={scene.seconds>10} onChange={e=>setSimilarity(e.target.checked)}/>{t("transform")}</label>}
  {!validStudioRoi(roi)&&<p role="status" className="studio-picker-hint">{t("bounds")}</p>}
  <button type="button" className="btn btn-small" disabled={!canRun} onClick={()=>void run()}>{busy?tr("studio.follow.busy"):t("run")}</button>
  {error&&<p role="alert" className="studio-follow-error">{error}</p>}
 </fieldset>;
}
