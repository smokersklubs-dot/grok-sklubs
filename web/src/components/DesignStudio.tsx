import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Stage, Layer as KLayer, Rect, Ellipse, Text, Image as KImage, Transformer } from "react-konva";
import Konva from "konva";
import { useT, useLocale } from "../i18n";
import { importLayerManifest, LAYER_MANIFEST, rasterHeader } from "../lib/creative-graphics/layer-manifest";
import { cutoutToAlphaMatte, decodeImage, maskedImage } from "../lib/creative-graphics/alpha-matte";
import { Modal } from "./ui";
import { useStore } from "../store";
import { DesignLicences } from "./DesignLicences";
import { ImageCropControls } from "./ImageCropControls";
import { TypographyControls } from "./TypographyControls";
import { CompositionControls, GradientBlendControls } from "./CompositionControls";
import { composeLayers, groupLayers, ungroupLayers, expandGroupSelection, gradientPoints, visualBounds } from "../lib/creative-graphics/compose";
import { konvaTypography, cropPixels, MAX_JSON, ANIM_KINDS, animFrame, animLength, apply, assertDoc, commit, createDoc, FONTS, getPage, history, pageCount, parseDoc, redo, serializeDoc, undo, type Cmd, type GraphicDoc, type History, type Layer, type ResizeMode } from "../lib/creative-graphics/document";
import { buildPdf, dataUrlBytes, jpegSize, PRINT_FORMATS, DEFAULT_PRINT_OPTIONS, type PrintOptions } from "../lib/creative-graphics/pdf";
import { createDesignApi, emptyBrand, type AiStatus, type BrandKit, type VersionInfo } from "../lib/creative-graphics/designapi";
import { DesignBrand, DesignExport, DesignGenerate, DesignLibrary, DesignNew, MiniPage, type ExportKind } from "./DesignScreens";
import { magicSplit } from "../lib/creative-graphics/magiclayers-dom";
import { MAX_ZONES, MIN_ZONES, placeZone } from "../lib/creative-graphics/magiclayers";
import { snapGraphic } from "../lib/creative-graphics/snap";
import { prepareDesignHandoff,type HandoffDesign } from "../lib/designProjectHandoff";
import type { ProjectHandoff } from "../../../server/src/clientshared/projecthandoff";
import { designHandoffWords } from "../../../server/src/clientshared/projecthandoffwords";
import { useDesignSync, type SyncStatus } from "../lib/creative-graphics/useDesignSync";
import "./DesignStudio.css";

const PALETTE = ["--bot-bleu-nuit", "--bot-violet", "--bot-rose", "--bot-orange", "--bot-jaune-soleil", "--bot-emeraude", "--bot-turquoise", "--bot-blanc-perle", "--bot-charbon"];
const NAMES: Record<string, string> = { "--bot-bleu-nuit": "cvx.color.bleu_nuit", "--bot-violet": "cvx.color.violet", "--bot-rose": "cvx.color.rose", "--bot-orange": "cvx.color.orange", "--bot-jaune-soleil": "cvx.color.jaune_soleil", "--bot-emeraude": "cvx.color.emeraude", "--bot-turquoise": "cvx.color.turquoise", "--bot-blanc-perle": "cvx.color.blanc_perle", "--bot-charbon": "cvx.color.charbon" };
const FORMATS: [string, number, number][] = [["cvx.format.square", 1080, 1080], ["cvx.format.story", 1080, 1920], ["cvx.format.landscape", 1920, 1080], ["cvx.format.portrait", 1080, 1350], ...PRINT_FORMATS.map(p=>[p.name,p.width,p.height] as [string,number,number])];
const Ic = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const ICON = { text: "M5 6V4h14v2M12 4v16M9 20h6", rect: "M4 6h16v12H4z", ellipse: "M12 5c4.4 0 8 3.1 8 7s-3.6 7-8 7-8-3.1-8-7 3.6-7 8-7z", spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9.5h.01", undo: "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3", redo: "M15 14l5-5-5-5M20 9H9a5 5 0 000 10h3", eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z", eyeoff: "M3 3l18 18M10.6 6.1A9.7 9.7 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.7M6.6 6.6C3.8 8.4 2 12 2 12s4 6 10 6c1.6 0 3-.4 4.3-1", lock: "M6 11h12v9H6zM8 11V8a4 4 0 118 0v3", unlock: "M6 11h12v9H6zM8 11V8a4 4 0 017.5-2", up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6", trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", download: "M12 4v11M7 11l5 5 5-5M5 20h14", open: "M4 8V5h6l2 2h8v12H4z", code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", plus: "M12 5v14M5 12h14", minus: "M5 12h14", fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" };
const ERR: [RegExp, string][] = [[/layer bounds/, "cvx.err.bounds"], [/layer transform/, "cvx.err.transform"], [/image source/, "cvx.err.image"], [/too many layers/i, "cvx.err.layers"], [/schema/, "cvx.err.schema"], [/too large/, "cvx.err.large"], [/page size/, "cvx.err.page"], [/JSON|Unexpected|token/i, "cvx.err.json"], [/conflict/, "cvx.err.conflict"]];
const STATUS: Record<SyncStatus, string> = { loading: "cvx.status.loading", local: "cvx.status.local", saving: "cvx.status.saving", saved: "cvx.status.saved", conflict: "cvx.status.conflict", offline: "cvx.status.offline" };
const rid = () => "l" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
// Konva paints real colours: resolve a brand token (var(--x)) to its computed value.
const css = (v: string | undefined) => { const m = v?.match(/^var\((--[\w-]+)\)$/); return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || "#888" : v ?? "#888"; };

function PlacedImage({ layer, common, onError }: { layer: Layer; common: Record<string, unknown>; onError:()=>void }) {
  const [loaded, setLoaded] = useState<{src:string|undefined;mask:string|undefined;img:HTMLImageElement|HTMLCanvasElement}>();
  const img=loaded?.src===layer.src && loaded?.mask===layer.mask ? loaded?.img : undefined;
  useEffect(() => { let live = true;
    void maskedImage(layer.src ?? "",layer.mask).then(i=>{if(live)setLoaded({src:layer.src,mask:layer.mask,img:i})},()=>{if(live)onError()});
    return () => { live = false; }; }, [layer.src,layer.mask]);
  return <KImage {...common} image={img} width={layer.width} height={layer.height} crop={img ? cropPixels(layer.crop,img.width,img.height) : undefined} />;
}

export function DesignStudio({ onClose,handoff }: { onClose: () => void;handoff?:ProjectHandoff }) {
  const account = useStore((s) => s.user?.id);
  if (!account && !import.meta.env.DEV) return null;
  // Reset the canvas, undo history and pending timers together when the account changes.
  return handoff?<DesignHandoffGate key={account+":"+handoff.projectId+":"+JSON.stringify(handoff.version)} account={account} onClose={onClose} project={handoff}/>:<AccountDesignStudio key={account} account={account} onClose={onClose} />;
}

function DesignHandoffGate({account,onClose,project}:{account:string|undefined;onClose:()=>void;project:ProjectHandoff}){
 const locale=useLocale(),words=designHandoffWords(locale),t=useT();
 const [result,setResult]=useState<Awaited<ReturnType<typeof prepareDesignHandoff>>|null>(null);
 useEffect(()=>{
  let active=true;
  const owner=()=>useStore.getState().user?.id;
  const {api}=createDesignApi(account);
  const read=(id:string)=>api<{design:HandoffDesign}>("GET","/designs/"+encodeURIComponent(id));
  const latest=async()=>{
   const r=await api<{designs:{id:string}[]}>("GET","/designs");
   const id=r.designs?.[0]?.id;return id?read(id):null;
  };
  if(account!==project.ownerId){setResult({kind:"obsolete"});return;}
  void prepareDesignHandoff(project,owner,read,()=>localStorage.getItem("sklubot.offline.v1.canvix.user."+account),latest).then(r=>{if(active&&owner()===account)setResult(r);});
  return()=>{active=false;};
 },[account,project]);
 if(result?.kind==="ready"&&account===project.ownerId)return <AccountDesignStudio account={account} onClose={onClose} initial={result.design}/>;
 return <Modal title={t("cvx.sklubsDesignStudio")} onClose={onClose} size="xl" className="ds-modal">
  <p role="status">{!result?t("cvx.status.loading"):result.kind==="draft"?words.draft:result.kind==="changed"?words.changed:words.unavailable}</p>
  <button type="button" className="btn" onClick={onClose}>{t("common.cancel")}</button>
 </Modal>;
}
function AccountDesignStudio({ account, onClose,initial }: { account: string | undefined; onClose: () => void;initial?:HandoffDesign }) {
  // Logout clears the offline namespace. Never assign the old, ownerless draft to a signed-in user.
  const draftKey = account ? `sklubot.offline.v1.canvix.user.${account}` : "sklubot.offline.v1.canvix.gallery";
  const { api, aiGenerate, aiStatus, loadBrand, loadVersionDoc, loadVersions, restoreVersion, saveBrand } = useMemo(() => createDesignApi(account), [account]);
  const t = useT(), locale=useLocale();
  const localized=locale==="fr"?{mask:"Masque de détourage",maskHint:"Importe un masque PNG/WebP transparent aux dimensions de la source. Il conserve l’image d’origine ; le détourage automatique n’est pas déclenché.",removeMask:"Rétablir le fond",saveFirst:"Enregistre ou exporte le document actuel avant d’ouvrir un nouveau projet."}:locale==="zh"?{mask:"透明蒙版",maskHint:"导入与源图片同尺寸的透明 PNG/WebP 蒙版。保留源图片，不会自动分割主体。",removeMask:"恢复背景",saveFirst:"保存或导出当前项目后再导入新项目。"}:{mask:"Background mask",maskHint:"Import a transparent PNG/WebP matte matching the image dimensions. The original remains intact; no automatic segmentation runs.",removeMask:"Restore background",saveFirst:"Save or export the current design before importing another project."};
  const [h, setH] = useState<History>(() => {
    if(initial)return history(initial.doc);
    try { const raw = localStorage.getItem(draftKey); if (raw) return history(parseDoc(raw)); } catch { /* corrupt draft: start clean */ }
    return history(createDoc(1080, 1080, "var(--bot-blanc-perle)"));
  });
  const hr = useRef(h); hr.current = h;
  const doc = h.present;
  const [pg, setPg] = useState(0), pgR = useRef(0);
  const pgI = Math.min(pg, pageCount(doc) - 1); pgR.current = pgI;
  const P = getPage(doc, pgI);
  const [screen, setScreen] = useState<"editor" | "library" | "new" | "brand" | "export" | "licences" | "generate">("editor");
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [brand, setBrand] = useState<BrandKit>(emptyBrand());
  const [busy, setBusy] = useState(false), [playing, setPlaying] = useState(false), [note, setNote] = useState("");
  const [resizeMode, setResizeMode] = useState<ResizeMode | "page">("fit");
  const stageRef = useRef<Konva.Stage>(null), trRef = useRef<Konva.Transformer>(null), wrap = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const load = useCallback((d: GraphicDoc) => { const n = history(d); hr.current = n; setH(n); setSel(null); setZoom(1); setPg(0); }, []);
  /** A small picture of the page on screen, stored with the design for the library. Best effort: no picture is better than a broken save. */
  const getThumb = useCallback(() => {
    const st = stageRef.current, tr = trRef.current;
    if (!st || st.width() < 8 || getPage(hr.current.present,pgR.current).layers.some(l=>l.type==="image"&&l.visible&&!(st.findOne("#"+l.id) as Konva.Image|undefined)?.image())) return undefined;
    try { tr?.hide(); const url = st.toDataURL({ pixelRatio: Math.min(4, 320 / st.width()), mimeType: "image/jpeg", quality: 0.72 }); return url.length < 110_000 ? url : undefined; } catch { return undefined; } finally { tr?.show(); }
  }, []);
  const sync = useDesignSync(doc, load, api, getThumb,initial);
  const syncRef=useRef(sync);syncRef.current=sync;
  const active=useRef(true);useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
  const [portraitConfigured,setPortraitConfigured]=useState(false),[portraitBusy,setPortraitBusy]=useState(false);
  const portraitLock=useRef(false), [portraitPreview,setPortraitPreview]=useState<{doc:GraphicDoc;design:string;version:number;page:number;layerId:string;source:string;mask:string;preview:string;mode:"portrait"|"object"}|null>(null);
  const [objectConfigured,setObjectConfigured]=useState(false),[objectTarget,setObjectTarget]=useState<{doc:GraphicDoc;layerId:string;source:string;page:number}|null>(null),[objectBox,setObjectBox]=useState<[number,number,number,number]|null>(null);
  const objectStart=useRef<{x:number;y:number}|null>(null);
  const objectText=locale==="fr"?{title:"Détourer un objet (local)",hint:"Trace un rectangle autour de l’objet entier sur l’image d’origine.",preview:"Aperçu de l’objet : valide pour appliquer.",unavailable:"Le moteur objet local n’est pas disponible.",go:"Calculer le détourage"}:locale==="zh"?{title:"本地物体抠图",hint:"在原图上框选整个物体。",preview:"确认预览后才应用抠图。",unavailable:"本地物体分割服务不可用。",go:"计算抠图"}:{title:"Cut out object (local)",hint:"Draw a box around the entire object on the original image.",preview:"Review the object before applying.",unavailable:"The local object model is unavailable.",go:"Compute cutout"};
  const portraitText=locale==="fr"?{title:"Détourer un portrait (local)",unavailable:"Le moteur portrait local n’est pas disponible.",save:"Enregistre cette version avant de détourer.",preview:"Aperçu du portrait : valide pour appliquer le détourage.",apply:"Appliquer le détourage",error:"Détourage indisponible ou image modifiée. Aucun calque n’a changé."}:locale==="zh"?{title:"本地人像抠图",unavailable:"本地人像分割服务不可用。",save:"请先保存当前版本。",preview:"确认预览后才应用抠图。",apply:"应用抠图",error:"抠图失败或图片已更改。没有修改图层。"}:{title:"Cut out portrait (local)",unavailable:"The local portrait model is unavailable.",save:"Save this version before cutting out.",preview:"Review the portrait before applying.",apply:"Apply cutout",error:"Cutout unavailable or image changed. No layer was modified."};
  useEffect(()=>{let live=true;void api<{configured:boolean;mode:string}>("GET","/designs/portrait-cutout/status").then(r=>{if(live)setPortraitConfigured(r.configured===true&&r.mode==="portrait")},()=>{if(live)setPortraitConfigured(false)});void api<{configured:boolean;mode:string}>("GET","/designs/object-cutout/status").then(r=>{if(live)setObjectConfigured(r.configured===true&&r.mode==="object")},()=>{if(live)setObjectConfigured(false)});return()=>{live=false}},[api]);
  const botMap = useStore((s) => s.bots);
  const myBots = useMemo(() => Object.values(botMap).filter((b) => b && typeof b.id === "string"), [botMap]);
  const info = sync.list.find((d) => d.id === sync.currentId);
  const granted = info?.bots ?? [];
  const botName = (id: string) => botMap[id]?.name ?? t("cvx.aCompanion");
  const [armed, setArmed] = useState(false);
  const [sel, setPrimary] = useState<string | null>(null), [selectedIds,setSelectedIds]=useState<string[]>([]);
  const selection=useRef<string[]>([]);
  const setSel=useCallback((id:string|null)=>{selection.current=id?[id]:[];setSelectedIds(selection.current);setPrimary(id)},[]);
  const choose=(id:string,additive=false)=>{try{const group=expandGroupSelection(hr.current.present,pgR.current,[id]);const old=selection.current;const next=additive?(group.every(v=>old.includes(v))?old.filter(v=>!group.includes(v)):[...new Set([...old,...group])]):group;selection.current=next;setSelectedIds(next);setPrimary(next.includes(id)?id:next[0]??null)}catch{setSel(id)}};
  const groupDrag=useRef<{doc:GraphicDoc;page:number;ids:string[];lead:string}|null>(null);
  useEffect(()=>{const ids=selection.current.filter(id=>P.layers.some(l=>l.id===id));if(ids.length!==selection.current.length){selection.current=ids;setSelectedIds(ids);setPrimary(v=>v&&ids.includes(v)?v:ids[0]??null)}},[P.layers]);
  const [guides, setGuides] = useState<{ axis: string; position: number }[]>([]);
  const [error, setError] = useState("");
  const [zoneCount, setZoneCount] = useState(5), [magicBusy, setMagicBusy] = useState(false);
  const [box, setBox] = useState({ w: 600, h: 600 });
  const [zoom, setZoom] = useState(1), [tab, setTab] = useState<"layers" | "props" | "team" | "history">("layers");
  const [versions, setVersions] = useState<VersionInfo[]>([]), [peek, setPeek] = useState<{ version: number; doc: GraphicDoc } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null), importRef = useRef<HTMLInputElement>(null), replaceRef=useRef<HTMLInputElement>(null), matteRef=useRef<HTMLInputElement>(null);

  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => {
    if (!(el.clientWidth > 0 && el.clientHeight > 0)) return;
    const bar = el.querySelector<HTMLElement>(".ds-zoom"); // on a phone the zoom bar has its own place under the drawing (DesignStudio.css)
    setBox({ w: el.clientWidth, h: el.clientHeight - (bar && getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0) });
  }); ro.observe(el); return () => ro.disconnect(); }, []);
  const fit = Math.max(0.05, Math.min((box.w - 48) / P.width, (box.h - 48) / P.height));
  const scale = fit * zoom;

  // Validate BEFORE touching state: an invalid command must show a message, never throw during render.
  const run = useCallback((cmd: Cmd) => {
    try {
      const scoped = ["add", "update", "remove", "move", "page", "resize", "cropImage"].includes(cmd.op) && (cmd as { page?: number }).page === undefined ? ({ ...cmd, page: pgR.current } as Cmd) : cmd;
      const candidate=apply(hr.current.present,scoped);
      if((scoped.op==="update"&&(scoped.patch.src!==undefined||scoped.patch.mask!==undefined))||(scoped.op==="add"&&scoped.layer.type==="image"))if(serializeDoc(candidate).length>MAX_JSON)throw Error("Document too large");
      const next = commit(hr.current, candidate); hr.current = next; setH(next); setError("");
    }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(""), 5000); return () => clearTimeout(t); }, [note]);
  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(""), 7000); return () => clearTimeout(t); }, [error]);
  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(draftKey, serializeDoc(doc)); } catch { /* quota */ } }, 600); return () => clearTimeout(t); }, [doc, draftKey]);
  useEffect(() => { const n = stageRef.current?.findOne("#" + sel); trRef.current?.nodes(n && selectedIds.length===1 && !P.layers.find((l) => l.id === sel)?.locked ? [n] : []); trRef.current?.getLayer()?.batchDraw(); }, [sel, doc, selectedIds]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,select") || screen !== "editor") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); setH((p) => (e.shiftKey ? redo(p) : undo(p))); }
      else if (e.key === "Delete" || e.key === "Backspace") { if (sel && selectedIds.length===1 && !P.layers.find(l=>l.id===sel)?.locked) { run({ op: "remove", id: sel }); setSel(null); } }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [sel, run, screen, selectedIds, P.layers, setSel]);

  const base = { visible: true, locked: false, rotation: 0, opacity: 1, provenance: { source: "manual" as const } };
  const add = (layer: Layer) => { run({ op: "add", layer }); setSel(layer.id); };
  const addText = () => add({ ...base, id: rid(), type: "text", name: t("cvx.text"), x: P.width * 0.1, y: P.height * 0.4, width: P.width * 0.8, height: P.width * 0.12, text: t("cvx.yourText"), fontSize: Math.round(P.width * 0.08), fill: "var(--bot-bleu-nuit)" });
  const addShape = (type: "rect" | "ellipse") => add({ ...base, id: rid(), type, name: type === "rect" ? t("cvx.rectangle") : t("cvx.ellipse"), x: P.width * 0.25, y: P.height * 0.25, width: P.width * 0.5, height: P.height * 0.5, fill: type === "rect" ? "var(--bot-violet)" : "var(--bot-turquoise)" });
  const addImage = (file: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 4_000_000) { setError(t("cvx.pngJpegOrWebpImage")); return; }
    const r = new FileReader();
    r.onload = () => { const src = String(r.result), i = new window.Image(); i.onload = () => { const k = Math.min(1, (P.width * 0.6) / i.width, (P.height * 0.6) / i.height); add({ ...base, id: rid(), type: "image", name: file.name.slice(0, 80), x: 40, y: 40, width: Math.max(1, Math.round(i.width * k)), height: Math.max(1, Math.round(i.height * k)), src, provenance: { source: "import" } }); }; i.src = src; };
    r.readAsDataURL(file);
  };
  const changeImageFile = async (file:File, layer:Layer, matte=false) => {
    if(layer.locked||!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>4_000_000||(matte&&file.type==="image/jpeg")){setError(t("cvx.pngJpegOrWebpImage"));return}
    const page=pgR.current, start=hr.current.present, id=layer.id, design=syncRef.current.currentId;
    try{const source=await new Promise<string>((ok,ko)=>{const reader=new FileReader();reader.onload=()=>ok(String(reader.result));reader.onerror=()=>ko(new Error("Image file unavailable"));reader.readAsDataURL(file)});
      if(matte){rasterHeader(source);await maskedImage(layer.src!,source)}else{const image=await decodeImage(source);if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>16_000_000)throw Error("Invalid image dimensions")}
      if(!active.current||syncRef.current.currentId!==design||hr.current.present!==start||pgR.current!==page)return;
      const current=getPage(hr.current.present,page).layers.find(l=>l.id===id);if(!current||current.locked)return;
      run({op:"update",id,page,patch:matte?{mask:source}:{src:source,mask:undefined,provenance:{source:"import"}}});
    }catch{if(active.current)setError(t("cvx.err.image"))}
  };
  const previewPortrait=async(layer:Layer,mode:"portrait"|"object"="portrait",box?:[number,number,number,number])=>{
    const state=syncRef.current, design=state.currentId, version=state.version,page=pgR.current,start=hr.current.present;
    if(!(mode==="portrait"?portraitConfigured:objectConfigured&&box)||portraitLock.current||layer.type!=="image"||layer.locked||!layer.visible||!layer.src)return;
    if(!design||!state.canStartNew()){setError(portraitText.save);return}
    const source=layer.src;
    const valid=()=>active.current&&syncRef.current.currentId===design&&syncRef.current.version===version&&hr.current.present===start&&pgR.current===page&&getPage(start,page).layers.some(l=>l.id===layer.id&&l.src===source&&!l.locked&&l.visible);
    portraitLock.current=true;setPortraitBusy(true);setPortraitPreview(null);setError("");
    try{
      const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source)),sourceHash=Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join("");
      if(!valid())return;
      const r=await api<{src:string;baseVersion:number;page:number;layerId:string;sourceHash:string;model:string}>("POST",`/designs/${encodeURIComponent(design)}/${mode}-cutout`,{baseVersion:version,page,layerId:layer.id,sourceHash,...(mode==="object"?{prompt:{box}}:{})});
      if(!valid()||r.baseVersion!==version||r.page!==page||r.layerId!==layer.id||r.sourceHash!==sourceHash||r.model!==(mode==="portrait"?"modnet-portrait-v1":"sam2.1-hiera-tiny-point-box-v1"))throw Error("Cutout changed");
      const mask=await cutoutToAlphaMatte(source,r.src);
      if(!valid())throw Error("Cutout changed");
      const candidate=apply(start,{op:"update",id:layer.id,page,patch:{mask}});if(serializeDoc(candidate).length>MAX_JSON)throw Error("Document too large");
      setPortraitPreview({doc:start,design,version,page,layerId:layer.id,source,mask,preview:r.src,mode});
    }catch{if(active.current)setError(portraitText.error)}
    finally{portraitLock.current=false;if(active.current)setPortraitBusy(false)}
  };
  const applyPortrait=()=>{const p=portraitPreview;if(!p)return;setPortraitPreview(null);
    const current=syncRef.current;
    if(!active.current||current.currentId!==p.design||current.version!==p.version||hr.current.present!==p.doc||pgR.current!==p.page||!getPage(p.doc,p.page).layers.some(l=>l.id===p.layerId&&l.src===p.source&&!l.locked&&l.visible)){setError(portraitText.error);return}
    run({op:"update",id:p.layerId,page:p.page,patch:{mask:p.mask}});
  };
  /** Magic Layers: the selected image becomes one image layer per colour zone, in ONE undo step, at the same place. */
  const magic = async (l: Layer) => {
    if (!l.src || l.locked || magicBusy) return;
    setMagicBusy(true); setError("");
    try {
      const { w, h, zones } = await magicSplit(l.src, zoneCount, l.crop, l.mask);
      if (zones.length < 2) { setError(t("cvx.magicSingle")); return; }
      const pgNow = pgR.current; const at = getPage(hr.current.present, pgNow).layers.findIndex((x) => x.id === l.id); if (at < 0) return;
      let next = apply(hr.current.present, { op: "remove", id: l.id, page: pgNow }); const ids: string[] = [];
      zones.forEach((z, i) => {
        const id = rid(); ids.push(id);
        next = apply(next, { op: "add", page: pgNow, layer: { ...base, id, type: "image", name: t("cvx.zoneName", { n: i + 1, color: z.color }), ...placeZone(l, z, w, h), opacity: l.opacity, visible: l.visible, src: z.src, provenance: { source: "manual", note: "magic-layers" } } });
        next = apply(next, { op: "move", id, to: at + i, page: pgNow });
      });
      assertDoc(next); const h2 = commit(hr.current, next); hr.current = h2; setH(h2); setSel(ids[0]);
    } catch (e) { setError(e instanceof Error && e.message ? e.message : t("cvx.magicFailed")); } finally { setMagicBusy(false); }
  };
  const download = (href: string, name: string) => { const a = document.createElement("a"); a.href = href; a.download = name; a.click(); };
  const downloadBlob = (blob: Blob, name: string) => { const u = URL.createObjectURL(blob); download(u, name); setTimeout(() => URL.revokeObjectURL(u), 2000); };
  const fileBase = () => (sync.title.trim() || "sklubs-design").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "sklubs-design";
  const exportJson = () => downloadBlob(new Blob([serializeDoc(doc)], { type: "application/json" }), "sklubs-design.json");
  const settle = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  const waitImages=async()=>{const until=performance.now()+10_000;while(true){const st=stageRef.current;if(st&&getPage(hr.current.present,pgR.current).layers.every(l=>l.type!=="image"||!l.visible||!!(st.findOne("#"+l.id) as Konva.Image|undefined)?.image())){st.draw();return}if(performance.now()>until)throw new Error(t("cvx.err.image"));await settle();}};
  /** The page on screen at its real size (the stage is only scaled to fit the window). The selection handles are not drawn. */
  const shot = (mime: "image/png" | "image/jpeg",quality=0.92) => {
    const st = stageRef.current!, tr = trRef.current;
    try { tr?.hide(); return st.toDataURL({ pixelRatio: 1 / st.scaleX(), mimeType: mime, quality }); } finally { tr?.show(); }
  };
  /** Draws every layer as it looks `ms` after the start of the animation (null = at rest). Imperative on purpose: no React render per frame. */
  const paintAt = (ms: number | null) => {
    const st = stageRef.current; if (!st) return;
    for (const l of getPage(hr.current.present, pgR.current).layers) {
      const n = st.findOne("#" + l.id); if (!n) continue;
      if (ms === null) n.setAttrs({ x: l.x, y: l.y, scaleX: 1, scaleY: 1, opacity: l.opacity });
      else { const f = animFrame(l.anim, ms); n.setAttrs({ opacity: l.opacity * f.o, x: l.x + f.dx + (l.width * (1 - f.s)) / 2, y: l.y + f.dy + (l.height * (1 - f.s)) / 2, scaleX: f.s, scaleY: f.s }); }
    }
    st.batchDraw();
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const play = () => {
    if (playing || !animLength(P.layers)) return;
    setSel(null); setPlaying(true);
    const len = animLength(P.layers) + 400, t0 = performance.now();
    const tick = (now: number) => { const ms = now - t0; if (ms >= len) { paintAt(null); setPlaying(false); return; } paintAt(ms); raf.current = requestAnimationFrame(tick); };
    raf.current = requestAnimationFrame(tick);
  };
  /** WebM video of the page's entrance animations, recorded from the real canvas (what you see is what you get). */
  const exportWebm = async () => {
    const st = stageRef.current, lay = st?.getLayers()[0]; if (!st || !lay) return;
    const src = lay.getNativeCanvasElement(), cv = document.createElement("canvas"); cv.width = src.width; cv.height = src.height;
    const ctx = cv.getContext("2d"); if (!ctx || typeof MediaRecorder === "undefined" || !cv.captureStream) throw new Error(t("cvx.err.video"));
    const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(cv.captureStream(30), mime ? { mimeType: mime, videoBitsPerSecond: 5_000_000 } : undefined), chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>((r) => { rec.onstop = () => r(); });
    const len = animLength(getPage(hr.current.present, pgR.current).layers) + 600;
    rec.start(100);
    await new Promise<void>((done) => {
      const t0 = performance.now();
      const tick = (now: number) => { const ms = Math.min(now - t0, len); paintAt(ms); lay.draw(); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(src, 0, 0); if (now - t0 >= len) done(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    rec.stop(); await stopped; paintAt(null);
    if (!chunks.length) throw new Error(t("cvx.err.video"));
    downloadBlob(new Blob(chunks, { type: "video/webm" }), fileBase() + ".webm");
  };
  const doExport = async (kind: ExportKind, scope: "page" | "all",print:PrintOptions=DEFAULT_PRINT_OPTIONS) => {
    setBusy(true); setSel(null); setError(""); const keep = pgR.current, exportDoc=hr.current.present;
    try {
      if (kind === "json") { exportJson(); return; }
      if (kind === "webm") { await waitImages();if(hr.current.present!==exportDoc)throw Error(t("cvx.err.conflict"));await exportWebm(); return; }
      const idxs = scope === "all" ? Array.from({ length: pageCount(hr.current.present) }, (_, i) => i) : [keep];
      const mime = kind === "png" ? "image/png" : "image/jpeg", shots: { url: string; n: number }[] = [];
      for (const i of idxs) { setPg(i); await settle(); await waitImages(); if(hr.current.present!==exportDoc)throw Error(t("cvx.err.conflict")); shots.push({ url: shot(mime,kind==="pdf"?0.98:0.92), n: i + 1 }); }
      if (kind === "pdf") {
        const pages = shots.map((x) => { const jpeg=dataUrlBytes(x.url), raster=jpegSize(jpeg), expected=getPage(exportDoc,x.n-1);if(raster.width!==expected.width||raster.height!==expected.height)throw Error(t("cvx.err.image"));return {jpeg,...raster}; });
        downloadBlob(new Blob([buildPdf(pages,print) as BlobPart], { type: "application/pdf" }), fileBase() + ".pdf");
      } else shots.forEach((x) => download(x.url, shots.length > 1 ? `${fileBase()}-${x.n}.${kind}` : `${fileBase()}.${kind}`));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setPg(keep); await settle(); setBusy(false); }
  };
  const exportPng = () => void doExport("png", "page");
  const importJson = async (f: File) => {
    const start=hr.current.present, id=syncRef.current.currentId;
    try {
      if(f.size>8_000_000)throw Error("Document too large");
      const text=await f.text(), raw=JSON.parse(text);
      if(raw?.schema===LAYER_MANIFEST){
        if(!syncRef.current.canStartNew()){setError(localized.saveFirst);return}
        const {doc:d,title}=await importLayerManifest(text);
        if(!active.current||hr.current.present!==start||syncRef.current.currentId!==id||!syncRef.current.canStartNew()){if(active.current)setError(localized.saveFirst);return}
        syncRef.current.fresh(d,title);setScreen("editor");setError("");return;
      }
      const d=parseDoc(text);assertDoc(d);
      if(!active.current||hr.current.present!==start||syncRef.current.currentId!==id)return;
      setH(p=>commit(p,d));setSel(null);setError("");
    } catch (e) { if(active.current)setError((e as Error).message); }
  };

  const layers = useMemo(() => [...P.layers].reverse(), [P.layers]);
  const cur = P.layers.find((l) => l.id === sel);
  const selectedLayers=P.layers.filter(l=>selectedIds.includes(l.id));
  const units=new Set(selectedLayers.map(l=>l.groupId?"g:"+l.groupId:"l:"+l.id)).size;
  const selectionBlocked=busy||playing||selectedLayers.some(l=>l.locked||!l.visible);
  const applyComposition=(fn:(d:GraphicDoc,page:number,ids:string[])=>GraphicDoc)=>{try{const H=hr.current;const n=fn(H.present,pgR.current,selection.current);if(n!==H.present){const h2=commit(H,n);hr.current=h2;setH(h2)}setError("")}catch(e){setError((e as Error).message)}};
  const onDragMove = (l: Layer) => (e: Konva.KonvaEventObject<DragEvent>) => {
    const n = e.target, drag=groupDrag.current;
    if(drag&&drag.lead===l.id&&drag.doc===hr.current.present){
      const pg=getPage(drag.doc,drag.page), selected=pg.layers.filter(v=>drag.ids.includes(v.id)), bounds=selected.map(visualBounds), left=Math.min(...bounds.map(b=>b.left)),top=Math.min(...bounds.map(b=>b.top)),right=Math.max(...bounds.map(b=>b.right)),bottom=Math.max(...bounds.map(b=>b.bottom));
      let dx=n.x()-l.x,dy=n.y()-l.y;
      try{const others=pg.layers.filter(v=>v.visible&&!drag.ids.includes(v.id)).map(v=>{const b=visualBounds(v);return {x:b.left,y:b.top,width:b.right-b.left,height:b.bottom-b.top}});const snap=snapGraphic({x:left+dx,y:top+dy,width:right-left,height:bottom-top},others,pg);dx+=snap.dx;dy+=snap.dy;setGuides(snap.guides)}catch{setGuides([])}
      for(const item of selected){const node=stageRef.current?.findOne("#"+item.id);if(node){node.position({x:item.x+dx,y:item.y+dy})}}
      return;
    }
    const mv = { x: n.x(), y: n.y(), width: l.width, height: l.height };
    const r = snapGraphic(mv, P.layers.filter((o) => o.id !== l.id && o.visible).map((o) => ({ x: o.x, y: o.y, width: o.width, height: o.height })), P);
    n.x(mv.x + r.dx); n.y(mv.y + r.dy); setGuides(r.guides);
  };
  const shapeStyle=(l:Layer)=>{if(!l.gradient)return {fill:css(l.fill)};const d=gradientPoints(l,l.gradient,css);return {fill:css(l.fill),fillPriority:"linear-gradient" as const,fillLinearGradientStartPoint:d.start,fillLinearGradientEndPoint:d.end,fillLinearGradientColorStops:d.colorStops}};
  const common = (l: Layer) => ({
    id: l.id, x: l.x, y: l.y, rotation: l.rotation, opacity: l.opacity, visible: l.visible, globalCompositeOperation:l.blendMode??"source-over" as const, draggable: !l.locked && !playing && !(l.groupId&&P.layers.some(v=>v.groupId===l.groupId&&(v.locked||!v.visible))) && !(selectedIds.includes(l.id)&&selectionBlocked),
    shadowEnabled: !!l.shadow, shadowColor: l.shadow ? css(l.shadow.color) : undefined, shadowOffsetX: l.shadow?.x ?? 0, shadowOffsetY: l.shadow?.y ?? 0, shadowBlur: l.shadow?.blur ?? 0,
    onMouseDown: (e:Konva.KonvaEventObject<MouseEvent>)=>{const add=!!(e.evt.shiftKey||e.evt.ctrlKey||e.evt.metaKey);if(add||selection.current.length<2||!selection.current.includes(l.id))choose(l.id,add)}, onTap:()=>{if(selection.current.length<2||!selection.current.includes(l.id))choose(l.id)},
    onDragStart:()=>{const ids=selection.current.includes(l.id)?selection.current:[l.id];try{const expanded=expandGroupSelection(hr.current.present,pgR.current,ids);groupDrag.current=expanded.length>1?{doc:hr.current.present,page:pgR.current,ids:expanded,lead:l.id}:null}catch{groupDrag.current=null}},
    onDragMove:onDragMove(l),
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => { setGuides([]);const drag=groupDrag.current;groupDrag.current=null;
      if(drag&&drag.lead===l.id){try{if(drag.doc!==hr.current.present||drag.page!==pgR.current)throw Error("Design changed");const n=composeLayers(drag.doc,drag.page,drag.ids,{kind:"translate",dx:e.target.x()-l.x,dy:e.target.y()-l.y});if(n!==drag.doc){const h2=commit(hr.current,n);hr.current=h2;setH(h2)}}catch(error){for(const item of getPage(hr.current.present,pgR.current).layers){const node=stageRef.current?.findOne("#"+item.id);node?.position({x:item.x,y:item.y})}setError((error as Error).message)}return}
      run({ op:"update",id:l.id,patch:{x:Math.round(e.target.x()),y:Math.round(e.target.y())} });
    },
    onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
      const n = e.target; const sx = n.scaleX(), sy = n.scaleY(); n.scaleX(1); n.scaleY(1);
      run({ op: "update", id: l.id, patch: { x: Math.round(n.x()), y: Math.round(n.y()), width: Math.max(1, Math.round(l.width * sx)), height: Math.max(1, Math.round(l.height * sy)), rotation: Math.round(n.rotation()) } });
    },
  });

  // Blur is a Konva filter: the node is cached, then filtered. Re-done whenever the page changes (a cache is a picture of the node).
  useEffect(() => {
    const st = stageRef.current; if (!st) return;
    for (const l of P.layers) {
      const n = st.findOne("#" + l.id) as Konva.Node | undefined; if (!n) continue;
      try {
        if (l.blur && l.blur > 0 && n.width() > 0 && n.height() > 0) { n.clearCache(); n.cache({ offset: Math.ceil(l.blur * 2) }); n.filters([Konva.Filters.Blur]); n.setAttr("blurRadius", l.blur); }
        else if (n.isCached()) { n.clearCache(); n.filters([]); }
      } catch { /* a node not measurable yet: drawn without the blur */ }
    }
    st.batchDraw();
  }, [P.layers, pgI, scale]);
  const pageName = (i: number) => getPage(doc, i).name || t("cvx.pageN", { n: i + 1 });
  const goPage = (i: number) => { setPg(i); setSel(null); setZoom(1); };
  const addPageNow = () => { run({ op: "addPage", width: P.width, height: P.height, background: P.background }); goPage(pageCount(hr.current.present) - 1); };
  const dupPageNow = () => { run({ op: "addPage", copyOf: pgI, name: `${pageName(pgI)} ${t("cvx.copySuffix")}`.slice(0, 80) }); goPage(pageCount(hr.current.present) - 1); };
  const removePageNow = () => { const n = pageCount(doc); if (n < 2) return; run({ op: "removePage", page: pgI }); goPage(Math.min(pgI, n - 2)); };
  const movePageNow = (to: number) => { if (to < 0 || to >= pageCount(doc)) return; run({ op: "movePage", page: pgI, to }); goPage(to); };
  const addLogo = () => {
    if (!brand.logo) return;
    const i = new window.Image();
    i.onload = () => { const k = Math.min(1, (P.width * 0.3) / i.width, (P.height * 0.3) / i.height); add({ ...base, id: rid(), type: "image", name: brand.name || t("cvx.logo"), x: 40, y: 40, width: Math.max(1, Math.round(i.width * k)), height: Math.max(1, Math.round(i.height * k)), src: brand.logo!, provenance: { source: "manual", note: "brand-logo" } }); };
    i.src = brand.logo;
  };
  /** A generated picture becomes an image layer on the current page, marked as made by an AI. */
  const addAi = async (prompt: string, botId: string, acceptUsd: number) => {
    setError("");
    try {
      const src = await aiGenerate({ prompt, botId, acceptUsd });
      const i = new window.Image();
      await new Promise<void>((ok, ko) => { i.onload = () => ok(); i.onerror = () => ko(new Error("image")); i.src = src; });
      const k = Math.min(1, (P.width * 0.9) / i.width, (P.height * 0.9) / i.height);
      const w = Math.max(1, Math.round(i.width * k)), h = Math.max(1, Math.round(i.height * k));
      add({ ...base, id: rid(), type: "image", name: t("cvx.ai.layerName"), x: Math.round((P.width - w) / 2), y: Math.round((P.height - h) / 2), width: w, height: h, src, provenance: { source: "ai", note: prompt.slice(0, 200) } });
      setScreen("editor"); setTab("layers");
    } catch { setError(t("cvx.ai.failed")); }
  };
  useEffect(() => { void loadBrand().then(setBrand).catch(() => { /* no brand kit yet: the editor works without */ }); }, [loadBrand]);
  // History: the server keeps every saved version of the open design.
  useEffect(() => {
    if (tab !== "history" || !sync.currentId) { setVersions([]); setPeek(null); return; }
    let off = false; void loadVersions(sync.currentId).then((v) => { if (!off) setVersions(v); }).catch(() => { if (!off) setVersions([]); });
    return () => { off = true; };
  }, [loadVersions, tab, sync.currentId, sync.version]);
  const byLabel = (by: string) => (by === "owner" ? t("cvx.byYou") : by === "owner:restore" ? t("cvx.byRestore") : by.startsWith("bot:") ? botName(by.slice(4)) : by);
  const idx = cur ? P.layers.findIndex((l) => l.id === cur.id) : -1;
  const tool = (key: keyof typeof ICON, label: string, onClick: () => void) => <button className="ds-tool" onClick={onClick} aria-label={label}><Ic d={ICON[key]} /><span>{label}</span></button>;
  const icon = (key: keyof typeof ICON, label: string, onClick: () => void, o: { disabled?: boolean; pressed?: boolean } = {}) => <button className="ds-ico" onClick={onClick} aria-label={label} title={label} disabled={o.disabled} aria-pressed={o.pressed}><Ic d={ICON[key]} /></button>;
  return (
    <Modal title={t("cvx.sklubsDesignStudio")} onClose={onClose} size="xl" className="ds-modal">
      <div className="ds" data-testid="design-studio">
        <div className="ds-top">
          <input className="ds-title" aria-label={t("cvx.designTitle")} placeholder={t("cvx.untitled")} maxLength={120} value={sync.title} onChange={(e) => sync.setTitle(e.target.value)} />
          <select className="ds-format" aria-label={t("cvx.myDesigns")} value={sync.currentId} onChange={(e) => { if (e.target.value) void sync.open(e.target.value); }} disabled={!sync.list.length}>
            {!sync.currentId && <option value="">{sync.list.length ? t("cvx.myDesigns2") : t("cvx.noSavedDesign")}</option>}
            {sync.list.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
          <button className="btn" onClick={() => { sync.fresh(); setScreen("editor"); }}><Ic d={ICON.plus} />{t("cvx.new")}</button>
          {sync.currentId && <button className={`btn ${armed ? "is-armed" : "btn-ghost-danger compact"}`} title={t("cvx.deleteThisDesign")} onClick={() => { if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 4000); } else { setArmed(false); void sync.remove(); } }}><Ic d={ICON.trash} />{armed ? t("cvx.confirmDelete") : <span className="lbl">{t("cvx.delete")}</span>}</button>}
          <select className="ds-format" aria-label={t("cvx.pageFormat")} value={`${P.width}x${P.height}`} onChange={(e) => { const [w, hh] = e.target.value.split("x").map(Number); run(resizeMode === "page" ? { op: "page", width: w, height: hh } : { op: "resize", width: w, height: hh, mode: resizeMode }); setZoom(1); }}>
            {FORMATS.map(([n, w, hh]) => <option key={n} value={`${w}x${hh}`}>{n.startsWith("cvx.")?t(n as never):n} · {w}×{hh}</option>)}
            {!FORMATS.some(([, w, hh]) => w === P.width && hh === P.height) && <option value={`${P.width}x${P.height}`}>{P.width}×{P.height}</option>}
          </select>
          <select className="ds-format" aria-label={t("cvx.resizeMode")} title={t("cvx.resizeModeHint")} value={resizeMode} onChange={(e) => setResizeMode(e.target.value as ResizeMode | "page")}>
            <option value="fit">{t("cvx.resizeFit")}</option><option value="stretch">{t("cvx.resizeStretch")}</option><option value="page">{t("cvx.resizePage")}</option>
          </select>
          <span className={`ds-chip ${sync.status === "saved" ? "ok" : sync.status === "conflict" || sync.status === "offline" ? "bad" : ""}`} role="status">{t(STATUS[sync.status] as never)}</span>
          <span className="ds-sp" />
          {icon("undo", t("cvx.undo"), () => setH(undo), { disabled: !h.past.length })}
          {icon("redo", t("cvx.redo"), () => setH(redo), { disabled: !h.future.length })}
          <button className="btn compact" title={t("cvx.openAJsonFile")} onClick={() => importRef.current?.click()}><Ic d={ICON.open} /><span className="lbl">{t("cvx.open")}</span></button>
          <button className="btn compact" title={t("cvx.exportAsJson")} onClick={exportJson}><Ic d={ICON.code} /><span className="lbl">JSON</span></button>
          <button className="btn btn-accent" onClick={exportPng}><Ic d={ICON.download} />{t("cvx.exportPng")}</button>
          <input ref={importRef} type="file" hidden accept="application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ""; }} />
        </div>
        <nav className="ds-nav" aria-label={t("cvx.screens")}>
          {([["editor", "cvx.editor"], ["library", "cvx.library"], ["new", "cvx.navNew"], ["brand", "cvx.brand"], ["export", "cvx.download"]] as const).map(([k, label]) => (
            <button key={k} className={screen === k ? "on" : ""} aria-current={screen === k ? "page" : undefined} onClick={() => setScreen(k)}>{t(label)}</button>
          ))}
          {note && <span className="ds-note" role="status">{note}</span>}
        </nav>
        {sync.status === "conflict" && (
          <div className="ds-err" role="alert">
            {t("cvx.thisDesignWasChangedElsewhere")}
            <span className="ds-row"><button className="btn" onClick={() => sync.reload()}>{t("cvx.useTheSavedVersion")}</button><button className="btn" onClick={() => void sync.keepAsCopy()}>{t("cvx.keepMineAsACopy")}</button></span>
          </div>
        )}
        {error && <div className="ds-err" role="alert">{ERR.find(([r]) => r.test(error)) ? t(ERR.find(([r]) => r.test(error))![1] as never) : error}</div>}
        {screen === "licences" ? <DesignLicences onBack={() => setScreen("editor")} /> : <>
        {screen === "library" && <DesignLibrary list={sync.list} currentId={sync.currentId} botName={botName}
          onOpen={(id) => { void sync.open(id); setScreen("editor"); }} onCopy={(id) => void sync.copy(id, "design")}
          onTemplate={(id) => void sync.copy(id, "template").then((n) => { if (n) setNote(t("cvx.templateSaved")); })} onDelete={(id) => void sync.removeById(id)} onNew={() => setScreen("new")} />}
        {screen === "new" && <DesignNew templates={sync.templates}
          onBlank={(w, hh) => { sync.fresh(createDoc(w, hh, "var(--bot-blanc-perle)")); setScreen("editor"); }}
          onBuiltin={(d, name) => { sync.fresh(d, name); setScreen("editor"); }}
          onUser={(id) => void sync.copy(id, "design").then(async (n) => { if (n) { await sync.open(n); setScreen("editor"); } })} onRemoveTemplate={(id) => void sync.removeById(id)} />}
        {screen === "generate" && <DesignGenerate status={ai} bots={myBots.map((b) => ({ id: b.id, name: b.name }))} onBack={() => setScreen("editor")} onGenerate={addAi} />}
        {screen === "brand" && <DesignBrand brand={brand} onError={setError} onSave={async (b) => { setBrand(await saveBrand(b)); }} />}
        {screen === "export" && <DesignExport pages={pageCount(doc)} current={pgI} dimensions={Array.from({length:pageCount(doc)},(_,i)=>{const p=getPage(doc,i);return {width:p.width,height:p.height}})} hasAnim={animLength(P.layers) > 0} busy={busy} onExport={(k, sc, options) => void doExport(k, sc, options)} />}
        <div className="ds-body" hidden={screen !== "editor"}>
          <nav className="ds-rail" role="toolbar" aria-label={t("cvx.tools")}>
            {tool("text", t("cvx.text"), addText)}
            {tool("rect", t("cvx.rectangle"), () => addShape("rect"))}
            {tool("ellipse", t("cvx.ellipse"), () => addShape("ellipse"))}
            {tool("image", t("cvx.image"), () => fileRef.current?.click())}
            {tool("spark", t("cvx.ai.tool"), () => { setScreen("generate"); void aiStatus().then(setAi); })}
            {brand.logo && tool("image", t("cvx.logo"), addLogo)}
            <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) addImage(f); e.target.value = ""; }} />
          </nav>
          <div className="ds-center">
          <div className="ds-stage" ref={wrap}>
            <div className="ds-canvas">
              <Stage ref={stageRef} width={P.width * scale} height={P.height * scale} scaleX={scale} scaleY={scale} onMouseDown={(e) => { if (e.target === e.target.getStage()) setSel(null); }} onTap={(e) => { if (e.target === e.target.getStage()) setSel(null); }}>
                <KLayer>
                  <Rect width={P.width} height={P.height} fill={css(P.background)} listening={false} />
                  {P.layers.map((l) => {
                    const c = common(l);
                    if (l.type === "rect") return <Rect key={l.id} {...c} width={l.width} height={l.height} {...shapeStyle(l)} />;
                    if (l.type === "ellipse") return <Ellipse key={l.id} {...c} radiusX={l.width / 2} radiusY={l.height / 2} offsetX={-l.width / 2} offsetY={-l.height / 2} {...shapeStyle(l)} />;
                    if (l.type === "text") return <Text key={l.id} {...c} width={l.width} text={l.text} fontSize={l.fontSize} fontFamily={`${l.fontFamily ?? "Inter"}, system-ui, sans-serif`} fill={css(l.fill)} {...konvaTypography(l.typography,l.height,css)} />;
                    return <PlacedImage key={l.id} layer={l} common={c} onError={()=>setError(t("cvx.err.image"))} />;
                  })}
                  <Transformer ref={trRef} rotateEnabled keepRatio={false} borderStroke={css("var(--bot-violet)")} anchorStroke={css("var(--bot-violet)")} anchorFill={css("var(--bot-blanc-perle)")} anchorSize={12} anchorCornerRadius={6} />
                  {guides.map((g, i) => <Rect key={i} listening={false} fill={css("var(--bot-rose)")} {...(g.axis === "x" ? { x: g.position, y: 0, width: 1 / scale, height: P.height } : { x: 0, y: g.position, width: P.width, height: 1 / scale })} />)}
                </KLayer>
              </Stage>
            </div>
            {!P.layers.length && (
              <div className="ds-empty-hero" style={{ "--page-w": `${P.width * scale - 16}px` } as CSSProperties}>
                <img src="/companions/256/boule-violet.webp" alt="" width={96} height={96} />
                <strong>{t("cvx.aBlankPageYourMove")}</strong>
                <span>{t("cvx.startWithATitleThen")}</span>
                <button className="btn btn-accent" onClick={addText}><Ic d={ICON.text} />{t("cvx.addATitle")}</button>
              </div>
            )}
            <div className="ds-zoom" role="group" aria-label="Zoom">
              {icon("minus", t("cvx.zoomOut"), () => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2))))}
              <button className="ds-zval" onClick={() => setZoom(1)} aria-label={t("cvx.fitToScreen")}>{Math.round(scale * 100)}%</button>
              {icon("plus", t("cvx.zoomIn"), () => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2))))}
              {icon("fit", t("cvx.fit"), () => setZoom(1))}
            </div>
          </div>
          <div className="ds-pages" role="group" aria-label={t("cvx.pages")} data-testid="design-pages">
            <ul>
              {Array.from({ length: pageCount(doc) }, (_, i) => <li key={i}><button className={i === pgI ? "on" : ""} aria-current={i === pgI ? "true" : undefined} onClick={() => goPage(i)}>{pageName(i)}</button></li>)}
              <li><button className="ds-addpage" onClick={addPageNow} aria-label={t("cvx.addPage")} title={t("cvx.addPage")}>+</button></li>
            </ul>
            <span className="ds-row">
              <input key={pgI + ":" + getPage(doc, pgI).name} className="ds-pagename" aria-label={t("cvx.pageName")} placeholder={t("cvx.pageN", { n: pgI + 1 })} maxLength={80} defaultValue={getPage(doc, pgI).name} onBlur={(e) => { if (e.target.value !== getPage(doc, pgI).name) run({ op: "renamePage", page: pgI, name: e.target.value.trim() }); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
              <button className="btn compact" onClick={() => movePageNow(pgI - 1)} disabled={pgI === 0} aria-label={t("cvx.pageLeft")} title={t("cvx.pageLeft")}>‹</button>
              <button className="btn compact" onClick={() => movePageNow(pgI + 1)} disabled={pgI >= pageCount(doc) - 1} aria-label={t("cvx.pageRight")} title={t("cvx.pageRight")}>›</button>
              <button className="btn compact" onClick={dupPageNow}>{t("cvx.duplicatePage")}</button>
              <button className="btn compact btn-ghost-danger" onClick={removePageNow} disabled={pageCount(doc) < 2}>{t("cvx.deletePage")}</button>
              <button className="btn compact" onClick={play} disabled={playing || !animLength(P.layers)} title={animLength(P.layers) ? undefined : t("cvx.noAnimation")}>{playing ? t("cvx.playing") : t("cvx.playAnimation")}</button>
            </span>
          </div>
          </div>
          <aside className="ds-side" aria-label={t("cvx.layers")}>
            <div className="ds-tabs" role="group" aria-label={t("cvx.panel")}>
              <button aria-pressed={tab === "layers" || !cur} className={tab === "layers" ? "on" : ""} onClick={() => setTab("layers")}>{t("cvx.layers")} <em>{P.layers.length}</em></button>
              <button aria-pressed={tab === "props" && !!cur} className={tab === "props" ? "on" : ""} onClick={() => setTab("props")} disabled={!cur||selectedIds.length>1}>{t("cvx.style")}</button>
              <button aria-pressed={tab === "team"} className={tab === "team" ? "on" : ""} onClick={() => setTab("team")}>{t("cvx.team")}</button>
              <button aria-pressed={tab === "history"} className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>{t("cvx.history")}</button>
            </div>
            {tab === "history" ? (
              <div className="ds-history" data-testid="design-history">
                <p className="ds-hint">{sync.currentId ? t("cvx.historyHint") : t("cvx.teamSaveFirst")}</p>
                {peek && <div className="ds-peek"><MiniPage doc={peek.doc} label={t("cvx.versionN", { n: peek.version })} /></div>}
                <ul>
                  {versions.map((v, i) => (
                    <li key={v.version} className={peek?.version === v.version ? "on" : ""}>
                      <button className="ds-name" onClick={() => void loadVersionDoc(sync.currentId, v.version).then((d) => d && setPeek({ version: v.version, doc: d })).catch(() => setError(t("cvx.status.offline")))}>
                        <strong>{t("cvx.versionN", { n: v.version })}{i === 0 ? ` · ${t("cvx.current")}` : ""}</strong>
                        <span>{new Date(v.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {byLabel(v.by)} · {t("cvx.pagesCount", { n: v.pages })} · {v.layers} {t("cvx.layers").toLowerCase()}</span>
                      </button>
                      {i > 0 && <button className="btn compact" onClick={() => void restoreVersion(sync.currentId, v.version, sync.version).then(() => { setPeek(null); sync.reload(); setNote(t("cvx.restored", { n: v.version })); }).catch(() => setError(t("cvx.err.conflict")))}>{t("cvx.restore")}</button>}
                    </li>
                  ))}
                </ul>
              </div>
            ) : tab === "team" ? (
              <div className="ds-team" data-testid="design-team">
                <p className="ds-hint">{sync.currentId ? t("cvx.teamHint") : t("cvx.teamSaveFirst")}</p>
                {sync.currentId && myBots.length === 0 && <p className="ds-hint">{t("cvx.teamNone")}</p>}
                {sync.currentId && myBots.map((b) => {
                  const on = granted.includes(b.id);
                  return <label key={b.id} className="ds-grant"><input type="checkbox" checked={on} onChange={() => void sync.share(on ? granted.filter((x) => x !== b.id) : [...granted, b.id])} /><span>{b.name}</span></label>;
                })}
                {sync.currentId && info?.updatedBy?.startsWith("bot:") && <p className="ds-hint">{t("cvx.lastEditBy", { name: botName(info.updatedBy.slice(4)) })}</p>}
              </div>
            ) : tab === "layers" || !cur || selectedIds.length>1 ? (
              <><CompositionControls count={selectedLayers.length} units={units} grouped={selectedLayers.some(l=>!!l.groupId)} disabled={selectionBlocked} onCompose={op=>applyComposition((d,page,ids)=>composeLayers(d,page,ids,op))} onGroup={()=>applyComposition((d,page,ids)=>groupLayers(d,page,ids,rid()))} onUngroup={()=>applyComposition(ungroupLayers)} /><ul className="ds-layers">
                {layers.map((l) => (
                  <li key={l.id} className={selectedIds.includes(l.id) ? "on" : ""}>
                    <input type="checkbox" aria-label={l.name} checked={selectedIds.includes(l.id)} disabled={l.locked||!l.visible} onChange={()=>choose(l.id,true)}/>
                    <span className="ds-dot" style={{ background: l.type === "image" ? "var(--surface-3)" : l.fill }}><Ic d={ICON[l.type]} /></span>
                    <button className="ds-name" onClick={() => { choose(l.id); }}>{l.name}</button>
                    {icon(l.visible ? "eye" : "eyeoff", t("cvx.showHide") + " · " + l.name, () => run({ op: "update", id: l.id, patch: { visible: !l.visible } }), { pressed: l.visible })}
                    {icon(l.locked ? "lock" : "unlock", t("cvx.lock") + " · " + l.name, () => run({ op: "update", id: l.id, patch: { locked: !l.locked } }), { pressed: l.locked })}
                  </li>
                ))}
                {!layers.length && <li className="ds-empty">{t("cvx.noLayersYet")}</li>}
              </ul></>
            ) : (
              <div className="ds-props">
                {cur.type === "text" && <label>{t("cvx.text")}<textarea value={cur.text} maxLength={5000} onChange={(e) => run({ op: "update", id: cur.id, patch: { text: e.target.value } })} /></label>}
                {cur.type !== "image" && (
                  <div>
                    <span className="ds-lbl">{t("cvx.colour")} · {(NAMES[cur.fill?.slice(4, -1) ?? ""] ? t(NAMES[cur.fill?.slice(4, -1) ?? ""] as never) : "")}</span>
                    <div className="ds-sw" role="group" aria-label={t("cvx.colour")}>{PALETTE.map((p) => <button key={p} className={cur.fill === `var(${p})` ? "on" : ""} style={{ background: `var(${p})` }} aria-label={t(NAMES[p] as never)} title={t(NAMES[p] as never)} onClick={() => run({ op: "update", id: cur.id, patch: { fill: `var(${p})`, gradient:undefined } })} />)}</div>
                    {brand.colors.length > 0 && <><span className="ds-lbl ds-sub">{t("cvx.brandColors")}</span><div className="ds-sw" role="group" aria-label={t("cvx.brandColors")} data-testid="brand-swatches">{brand.colors.map((c) => <button key={c.value} className={cur.fill === c.value ? "on" : ""} style={{ background: c.value }} aria-label={c.name || c.value} title={c.name || c.value} onClick={() => run({ op: "update", id: cur.id, patch: { fill: c.value, gradient:undefined } })} />)}</div></>}
                  </div>
                )}
                <div className="ds-num" role="group" aria-label={t("cvx.positionAndSize")}>
                  {([["x", "X"], ["y", "Y"], ["width", t("cvx.w")], ["height", t("cvx.h")]] as const).map(([k, lab]) => (
                    <label key={k}><span className="ds-lbl">{lab}</span><input type="number" inputMode="numeric" value={Math.round(cur[k])} min={k === "width" || k === "height" ? 1 : -100000} max={100000} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) run({ op: "update", id: cur.id, patch: { [k]: Math.round(v) } }); }} /></label>
                  ))}
                </div>
                <label><span className="ds-lbl">{t("cvx.opacity")} · {Math.round(cur.opacity * 100)}%</span><input type="range" min={0} max={1} step={0.05} value={cur.opacity} onChange={(e) => run({ op: "update", id: cur.id, patch: { opacity: Number(e.target.value) } })} /></label>
                {cur.type === "text" && (
                  <label><span className="ds-lbl">{t("cvx.font")}</span>
                    <select value={cur.fontFamily ?? "Inter"} onChange={(e) => run({ op: "update", id: cur.id, patch: { fontFamily: e.target.value as (typeof FONTS)[number] } })}>
                      {[...brand.fonts.filter((f): f is (typeof FONTS)[number] => (FONTS as readonly string[]).includes(f)), ...FONTS.filter((f) => !brand.fonts.includes(f))].map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{brand.fonts.includes(f) ? "★ " : ""}{f}</option>)}
                    </select>
                  </label>
                )}
                <GradientBlendControls layer={cur} disabled={cur.locked||busy||playing} onChange={patch=>run({op:"update",id:cur.id,patch})}/>
                {cur.type==="text"&&<TypographyControls value={cur.typography} disabled={cur.locked||busy||playing} onChange={typography=>run({op:"update",id:cur.id,patch:{typography}})}/>}
                <div className="ds-fx" data-testid="design-effects">
                  <span className="ds-lbl">{t("cvx.effects")}</span>
                  <label className="ds-grant"><input type="checkbox" checked={!!cur.shadow} onChange={(e) => run({ op: "update", id: cur.id, patch: { shadow: e.target.checked ? { x: 6, y: 6, blur: 12, color: "#00000066" } : undefined } })} /><span>{t("cvx.shadow")}</span></label>
                  {cur.shadow && (["x", "y", "blur"] as const).map((k) => <label key={k}><span className="ds-lbl">{t(`cvx.shadow.${k}` as never)} · {cur.shadow![k]}</span><input type="range" min={k === "blur" ? 0 : -60} max={k === "blur" ? 60 : 60} step={1} value={cur.shadow![k]} onChange={(e) => run({ op: "update", id: cur.id, patch: { shadow: { ...cur.shadow!, [k]: Number(e.target.value) } } })} /></label>)}
                  <label><span className="ds-lbl">{t("cvx.blur")} · {cur.blur ?? 0}</span><input type="range" min={0} max={30} step={1} value={cur.blur ?? 0} onChange={(e) => { const v = Number(e.target.value); run({ op: "update", id: cur.id, patch: { blur: v || undefined } }); }} /></label>
                </div>
                <div className="ds-fx" data-testid="design-anim">
                  <span className="ds-lbl">{t("cvx.animation")}</span>
                  <select aria-label={t("cvx.animation")} value={cur.anim?.kind ?? ""} onChange={(e) => run({ op: "update", id: cur.id, patch: { anim: e.target.value ? { kind: e.target.value as (typeof ANIM_KINDS)[number], ms: cur.anim?.ms ?? 600, delay: cur.anim?.delay ?? 0 } : undefined } })}>
                    <option value="">{t("cvx.anim.none")}</option>
                    {ANIM_KINDS.map((k) => <option key={k} value={k}>{t(`cvx.anim.${k}` as never)}</option>)}
                  </select>
                  {cur.anim && <>
                    <label><span className="ds-lbl">{t("cvx.animDuration")} · {cur.anim.ms} ms</span><input type="range" min={100} max={3000} step={50} value={cur.anim.ms} onChange={(e) => run({ op: "update", id: cur.id, patch: { anim: { ...cur.anim!, ms: Number(e.target.value) } } })} /></label>
                    <label><span className="ds-lbl">{t("cvx.animDelay")} · {cur.anim.delay} ms</span><input type="range" min={0} max={3000} step={50} value={cur.anim.delay} onChange={(e) => run({ op: "update", id: cur.id, patch: { anim: { ...cur.anim!, delay: Number(e.target.value) } } })} /></label>
                  </>}
                </div>
                {cur.type === "image" && (
                  <div className="ds-magic" data-testid="design-magic">
                    <button className="btn compact" type="button" disabled={cur.locked||busy||magicBusy} onClick={()=>replaceRef.current?.click()}>{t("studio.shotMedia")}</button>
                    <input type="file" ref={replaceRef} hidden accept="image/png,image/jpeg,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void changeImageFile(f,cur);e.target.value=""}} />
                    <div className="ds-fx" data-testid="image-alpha-matte">
                      <strong>{localized.mask}</strong><p className="ds-hint">{localized.maskHint}</p>
                      <button className="btn compact" type="button" disabled={cur.locked||busy||magicBusy} onClick={()=>matteRef.current?.click()}>{localized.mask}</button>
                      <input type="file" ref={matteRef} hidden accept="image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void changeImageFile(f,cur,true);e.target.value=""}}/>
                      {cur.mask&&<button className="btn compact" type="button" disabled={cur.locked||busy||magicBusy} onClick={()=>run({op:"update",id:cur.id,patch:{mask:undefined}})}>{localized.removeMask}</button>}
                      <button className="btn compact" type="button" disabled={!portraitConfigured||portraitBusy||cur.locked||!cur.visible||busy||magicBusy} onClick={()=>void previewPortrait(cur)}>{portraitBusy?t("cvx.exporting"):portraitText.title}</button>
                      {!portraitConfigured&&<p className="ds-hint">{portraitText.unavailable}</p>}
                      <button className="btn compact" type="button" disabled={!objectConfigured||portraitBusy||cur.locked||!cur.visible||busy||magicBusy} onClick={()=>{if(!cur.src)return;setPortraitPreview(null);setObjectTarget({doc:hr.current.present,layerId:cur.id,source:cur.src,page:pgI});setObjectBox(null)}}>{objectText.title}</button>
                      {!objectConfigured&&<p className="ds-hint">{objectText.unavailable}</p>}
                      {objectTarget&&objectTarget.doc===doc&&objectTarget.layerId===cur.id&&objectTarget.page===pgI&&objectTarget.source===cur.src&&<div className="ds-fx" data-testid="object-box"><p>{objectText.hint}</p><div style={{position:"relative",touchAction:"none",userSelect:"none",cursor:"crosshair"}} onPointerDown={(e)=>{e.currentTarget.setPointerCapture(e.pointerId);const r=e.currentTarget.getBoundingClientRect();objectStart.current={x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};setObjectBox(null)}} onPointerMove={(e)=>{const a=objectStart.current;if(!a)return;const r=e.currentTarget.getBoundingClientRect(),x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));setObjectBox([Math.min(a.x,x),Math.min(a.y,y),Math.max(a.x,x),Math.max(a.y,y)])}} onPointerUp={()=>{objectStart.current=null}} onPointerCancel={()=>{objectStart.current=null;setObjectBox(null)}}><img src={objectTarget.source} alt={objectText.hint} draggable={false} style={{display:"block",width:"100%",pointerEvents:"none"}}/>{objectBox&&<span style={{position:"absolute",boxSizing:"border-box",pointerEvents:"none",border:"2px solid #00e9ac",left:`${objectBox[0]*100}%`,top:`${objectBox[1]*100}%`,width:`${(objectBox[2]-objectBox[0])*100}%`,height:`${(objectBox[3]-objectBox[1])*100}%`}}/>}</div><div className="ds-row"><button type="button" className="btn" onClick={()=>{setObjectTarget(null);setObjectBox(null)}}>{t("common.cancel")}</button><button type="button" className="btn btn-accent" disabled={portraitBusy||!objectBox||objectBox[2]-objectBox[0]<0.02||objectBox[3]-objectBox[1]<0.02} onClick={()=>{if(!objectBox||objectTarget.doc!==hr.current.present)return;setObjectTarget(null);void previewPortrait(cur,"object",objectBox)}}>{objectText.go}</button></div></div>}
                      {portraitPreview&&portraitPreview.layerId===cur.id&&portraitPreview.page===pgI&&<div className="ds-fx" data-testid="portrait-preview"><p>{portraitPreview.mode==="object"?objectText.preview:portraitText.preview}</p><img src={portraitPreview.preview} alt={portraitPreview.mode==="object"?objectText.preview:portraitText.preview} style={{width:"100%",maxHeight:180,objectFit:"contain"}}/><div className="ds-row"><button type="button" className="btn" onClick={()=>setPortraitPreview(null)}>{t("common.cancel")}</button><button type="button" className="btn btn-accent" disabled={portraitPreview.doc!==hr.current.present||portraitPreview.design!==sync.currentId||portraitPreview.version!==sync.version} onClick={applyPortrait}>{portraitText.apply}</button></div></div>}
                    </div>
                    <ImageCropControls value={cur.crop} disabled={cur.locked || magicBusy || busy || playing} onChange={(crop)=>run({op:"cropImage",id:cur.id,crop})} />
                    <span className="ds-lbl">{t("cvx.magicTitle")}</span>
                    <p className="ds-hint">{t("cvx.magicHint")}</p>
                    <label><span className="ds-lbl">{t("cvx.magicZones", { n: zoneCount })}</span><input type="range" min={MIN_ZONES} max={MAX_ZONES} step={1} value={zoneCount} onChange={(e) => setZoneCount(Number(e.target.value))} /></label>
                    <button className="btn" disabled={magicBusy || cur.locked} onClick={() => void magic(cur)}>{magicBusy ? t("cvx.magicBusy") : t("cvx.magicRun")}</button>
                  </div>
                )}
                <div className="ds-row">
                  {icon("up", t("cvx.up"), () => run({ op: "move", id: cur.id, to: idx + 1 }), { disabled: idx >= P.layers.length - 1 })}
                  {icon("down", t("cvx.down"), () => run({ op: "move", id: cur.id, to: idx - 1 }), { disabled: idx <= 0 })}
                  <span className="ds-sp" />
                  <button className="btn btn-ghost-danger" onClick={() => { run({ op: "remove", id: cur.id }); setSel(null); setTab("layers"); }}><Ic d={ICON.trash} />{t("cvx.delete")}</button>
                </div>
              </div>
            )}
          </aside>
        </div>
        <div className="ds-foot" hidden={screen !== "editor"}>{P.width}×{P.height} px · r{doc.revision} · {t("cvx.ctrlZUndoDelRemove")} · <button className="ds-link" onClick={() => setScreen("licences")}>{t("cvx.licences")}</button></div>
        </>}
      </div>
    </Modal>
  );
}
export default DesignStudio;
