import { useEffect, useMemo, useRef, useState } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { ArtifactFrame } from "./ArtifactFrame";
import { InstallAppButton } from "./InstallAppButton";
import { useT } from "../i18n";
import { isEditable } from "../lib/atelier";
import { canOpenCreationVisual } from "../lib/creationVisualGate";
import { fileShape, fileSource } from "../lib/missionView";
import { getCreation } from "../lib/workApi";
import type { CanvixInput } from "../lib/creative-graphics/persistence";
import { CanvixEditor } from "./CanvixEditor";
import { renderMarkdown } from "../lib/markdown";
import type { Atelier } from "../lib/useAtelier";
import type { CreationDetail, VersionFile } from "../types";
import { VersionFileView } from "./CreationVersion";
import { Icon } from "./Icon";
import { ErrorNote, Loading } from "./ui";

/**
 * The Atelier's « Aperçu » tab: the current draft, live. A text file of the library is shown from the draft as it is
 * typed — Markdown through the app's sanitiser, HTML in a sandboxed frame (no same-origin: it can never reach the app;
 * the app's rules keep its scripts from running here, the published page runs them), other text as text; every other
 * file with the viewers that already exist (pictures, videos, sounds, a published page in its sandbox).
 */
export function AtelierPreview({ cr, a, onCode,onCompare,onWorkshop,onChange }: { cr: CreationDetail; a: Atelier; onCode: () => void;onCompare:()=>void;onWorkshop:()=>void;onChange:(creation:CreationDetail)=>void }) {
  const t = useT();
  const files = a.base?.files ?? [];
  const [path, setPath] = useState<string | null>(null);
  const [viewport,setViewport]=useState<"desktop"|"tablet"|"mobile">("desktop");
  const [zoom,setZoom]=useState("100");
  const canvas=useRef<HTMLDivElement>(null);
  const account=useStore(s=>s.user?.id);
  const [pickedVisual,setPickedVisual]=useState<string>("");
  const [visualError,setVisualError]=useState<string|null>(null);
  const [editingVisual,setEditingVisual]=useState<{account:string;creationId:string;input:CanvixInput}|null>(null);
  const visualScope=useRef({account,creationId:cr.id});
  useEffect(()=>{
    visualScope.current={account,creationId:cr.id};
    setEditingVisual(null);setPickedVisual("");setVisualError(null);
    return ()=>{visualScope.current={account:undefined,creationId:""};};
  },[account,cr.id]);
  const canEditVisual=!!account&&canOpenCreationVisual({owner:cr.access.owner,dirty:a.dirty,state:a.state,base:a.base?.id??null,selected:a.baseVersionId,latest:cr.currentVersionId});
  const attachedVisuals=files.filter(f=>f.kind==="library"&&f.available!==false&&fileShape(f)==="image"&&!/-source\.png$/i.test(f.path));
  const visual=attachedVisuals.find(f=>f.path===pickedVisual)??attachedVisuals[0];
  const openVisual=()=>{
    if(!account||!canEditVisual||!visual||!a.baseVersionId||useStore.getState().user?.id!==account)return;
    const imageUrl=fileSource(cr.botId,cr.id,visual);
    if(!imageUrl)return;
    setVisualError(null);
    setEditingVisual({account,creationId:cr.id,input:{imageUrl,preview:visual,files,baseVersionId:a.baseVersionId}});
  };
  const refreshAfterVisual=async(editor:{account:string;creationId:string})=>{
    const same=()=>useStore.getState().user?.id===editor.account &&
      visualScope.current.account===editor.account && visualScope.current.creationId===editor.creationId;
    if(!same())return;
    try {
      const updated=await getCreation(editor.creationId);
      if(!same()||updated.id!==editor.creationId||updated.botId!==cr.botId||!updated.access.owner)return;
      onChange(updated);
      setEditingVisual(null);
    } catch(e) { if(same())setVisualError(errText(e)); }
  };
  const shown = files.find((f) => f.path === path) ?? files.find((f) => /\.html?$/i.test(f.path) && isEditable(f)) ?? files.find((f) => f.kind === "page") ?? files[0];
  if (a.baseError) return <ErrorNote>{a.baseError}</ErrorNote>;
  if (!a.base) return a.baseVersionId ? <Loading label={t("creation.version.loading")} /> : <p className="muted">{t("creations.noVersion")}</p>;
  if (!shown) return <p className="muted">{t("creation.version.noFiles")}</p>;
  return (
    <div className="atelier-preview">
      <div className="atelier-preview-bar">
        {files.length > 0 && (
          <label className="work-filter atelier-file-pick">
            <span className="work-filter-label">{t("atelier.file")}</span>
            <select className="input input-small" value={shown.path} onChange={(e) => setPath(e.target.value)}>
              {files.map((f) => <option key={f.path} value={f.path}>{f.path}{a.changed.includes(f.path) ? " •" : ""}</option>)}
            </select>
          </label>
        )}
        {a.changed.includes(shown.path) && <span className="status-chip is-warn"><Icon name="edit" size={13} />{t("atelier.draftPreview")}</span>}
        {isEditable(shown) && a.state !== "readonly" && <button type="button" className="btn btn-small btn-ghost" onClick={onCode}><Icon name="terminal" size={14} />{t("atelier.editThis")}</button>}
      </div>
      {cr.access.owner&&attachedVisuals.length>0&&<div className="atelier-preview-bar">
        <label className="work-filter atelier-file-pick"><span className="work-filter-label">{t("atelier.file")}</span>
          <select className="input input-small" value={visual?.path??""} onChange={e=>setPickedVisual(e.target.value)}>
            {attachedVisuals.map(f=><option key={f.path} value={f.path}>{f.name||f.path}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-small btn-ghost" disabled={!canEditVisual} onClick={openVisual}><Icon name="image" size={14}/>{t("canvix.open")}</button>
      </div>}
      {visualError&&<ErrorNote>{visualError}</ErrorNote>}
      {editingVisual&&editingVisual.account===account&&editingVisual.creationId===cr.id&&cr.access.owner&&
        <CanvixEditor key={editingVisual.input.preview.path} input={editingVisual.input} title={editingVisual.input.preview.name||editingVisual.input.preview.path}
          botId={cr.botId} creationId={editingVisual.creationId} onClose={()=>setEditingVisual(null)} onSaved={()=>void refreshAfterVisual(editingVisual)}/>}
      <div className="owner-atelier-grid"><div className="owner-browser" ref={canvas}><div className="owner-browser-bar"><span className="owner-browser-dots" aria-hidden="true"><i/><i/><i/></span><span className="owner-browser-path">{shown.path}</span>{(["desktop","tablet","mobile"] as const).map((v,i)=><button type="button" className={"icon-btn "+(viewport===v?"is-active":"")} aria-pressed={viewport===v} title={t(("ownerUI."+v) as "ownerUI.desktop"|"ownerUI.tablet"|"ownerUI.mobile")} aria-label={t(("ownerUI."+v) as "ownerUI.desktop"|"ownerUI.tablet"|"ownerUI.mobile")} key={v} onClick={()=>setViewport(v)}><Icon name={(["monitor","panel","smartphone"] as const)[i]} size={16}/></button>)}<select className="input input-small owner-zoom" aria-label="Zoom" value={zoom} onChange={e=>setZoom(e.target.value)}>{["50","75","100","125"].map(n=><option key={n} value={n}>{n}%</option>)}</select><button type="button" className="icon-btn" aria-label={t("ownerUI.fullscreen")} onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen().catch(()=>undefined);else void canvas.current?.requestFullscreen?.().catch(()=>undefined);}}><Icon name="fullscreen" size={16}/></button></div><div className="owner-browser-scroll"><div className={"owner-browser-viewport is-"+viewport} style={{zoom:Number(zoom)/100}}>{isEditable(shown)?<DraftView a={a} f={shown}/>:<PublishedFile cr={cr} a={a} file={shown} files={files}/>}</div></div></div><div className="owner-atelier-inspector"><QuickEdit key={shown.path+":"+a.baseVersionId} a={a} file={shown}/><section className="home-section"><header className="home-section-head"><h2><Icon name="layers" size={17}/>{t("ownerUI.previewActions")}</h2></header>{a.base?.files.some(f=>f.kind==="page"&&f.pageToken)&&<button type="button" className="btn btn-small" disabled={!cr.access.owner||a.dirty} title={t("ownerUI.openWorkshop")} onClick={onWorkshop}><Icon name="sparkle" size={16}/>{t("ownerUI.variant")}</button>}<button type="button" className="btn btn-small" onClick={onCompare}><Icon name="layers" size={16}/>{t("ownerUI.compare")}</button></section></div></div>
    </div>
  );
}


interface PublishedProps { cr: CreationDetail; a: Atelier; file: VersionFile; files: VersionFile[] }
interface WorkshopStatus {
  botId: string;
  artifact: boolean;
  token: string;
  versions: { id: number; current: boolean; preview: string }[];
}

/** A creation can still point at an earlier snapshot of a page. Only the owner looking at both
 * current versions can interact with the app. Comparisons, old versions and drafts stay passive. */
function PublishedFile({ cr, a, file, files }: PublishedProps) {
  const account = useStore(s => s.user?.id);
  const props = { botId: cr.botId, creationId: cr.id, versionId: a.baseVersionId ?? undefined, f: file, files };
  if (!account || !cr.access.owner || a.dirty || a.state !== "saved" ||
      !a.base || a.base.id !== cr.currentVersionId || a.base.id !== a.baseVersionId ||
      file.kind !== "page" || !file.path.startsWith("artifacts/") || file.available === false || !file.pageToken || !file.pageVersion)
    return <VersionFileView {...props} />;
  return <CurrentArtifact key={JSON.stringify([account, cr.id, a.base.id, file.pageToken, file.pageVersion])}
    {...props} token={file.pageToken} account={account} />;
}

function CurrentArtifact({ account, token, ...props }: {
  account: string; token: string; botId: string; creationId: string; versionId?: string; f: VersionFile; files: VersionFile[];
}) {
  const [result, setResult] = useState<{ revision: number; project?: WorkshopStatus } | null>(null);
  const activeToken = result?.project?.token ?? token;
  const revision = useStore(s => s.pageChanges[activeToken] ?? 0);
  useEffect(() => {
    const controller = new AbortController();
    api<WorkshopStatus>("GET", "/pages/" + encodeURIComponent(token) + "/versions", undefined, controller.signal, account)
      .then(project => {
        if (!controller.signal.aborted) setResult({ revision, project: project.botId === props.botId ? project : undefined });
      }, () => {
        if (!controller.signal.aborted) setResult({ revision });
      });
    return () => controller.abort();
  }, [token, account, props.botId, revision]);
  if (result?.revision !== revision) return <VersionFileView {...props} pagePreview={<Loading />} />;
  const project = result.project;
  const first = project?.versions[0];
  const frame = project?.artifact && first?.current && first.id === props.f.pageVersion && first.preview
    ? <>
        <div className="app-install-bar"><InstallAppButton token={activeToken} title={props.f.name || props.f.path} /></div>
        <ArtifactFrame className="version-page" token={activeToken} src={first.preview} botId={props.botId} title={props.f.name || props.f.path} />
      </>
    : undefined;
  return <VersionFileView {...props} f={{ ...props.f, pageToken: activeToken }} pagePreview={frame} />;
}

function DraftView({ a, f }: { a: Atelier; f: VersionFile }) {
  const t = useT();
  const text = a.textOf(f.path);
  const kind = /\.(md|markdown)$/i.test(f.path) ? "md" : /\.html?$/i.test(f.path) ? "html" : "text";
  const html = useMemo(() => (text !== null && kind === "md" ? renderMarkdown(text) : ""), [text, kind]);
  const opened = a.texts[f.path];
  if (opened && "error" in opened) return <ErrorNote>{opened.error}</ErrorNote>;
  if (text === null) return <Loading />;
  if (kind === "md") return <div className="md version-text atelier-md" dangerouslySetInnerHTML={{ __html: html }} />;
  if (kind === "html") return (
    <>
      <iframe className="version-page atelier-frame" srcDoc={text} title={t("atelier.previewOf", { file: f.path })} sandbox="allow-scripts" referrerPolicy="no-referrer" />
      <p className="field-hint">{t("atelier.scriptsNote")}</p>
    </>
  );
  return <pre className="version-text"><code>{text}</code></pre>;
}

/** Edit only uniquely identifiable, plain text nodes of a library HTML file.
 * The existing Atelier draft, save and revision handling remain the sole write path.
 */
function QuickEdit({a,file}:{a:Atelier;file:VersionFile}){
 const t=useT();const text=a.textOf(file.path);
 const fields=useMemo(()=>{
 if(!text||!isEditable(file)||!/\.html?$/i.test(file.path))return [];
 const template=document.createElement("template");template.innerHTML=text;
 const plainSource=text.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,m=>" ".repeat(m.length));
 return ([["title","h1"],["subtitle","h1 + p"],["offer","[data-offer], .sale"],["button","a[data-cta], a.cta, a.btn, button"]] as const).map(([id,selector])=>{const el=template.content.querySelector(selector);const value=el?.textContent?.trim()??"";const html=el?.innerHTML??"";const tag=el?.tagName.toLowerCase()??"";const matches=[...plainSource.matchAll(/<([a-z][\w:-]*)\b[^>]*>[^<]*<\/\1\s*>/gi)].filter(m=>m[1].toLowerCase()===tag&&m[0].slice(m[0].indexOf(">")+1,m[0].lastIndexOf("</"))===html);const needle=matches.length===1?text.slice(matches[0].index!,matches[0].index!+matches[0][0].length):"";const from=needle.indexOf(">")+1;const end=needle.lastIndexOf("</");return {id,value,needle,start:needle.slice(0,from),end:needle.slice(end),editable:!!value&&!!el&&!el.children.length&&!!needle&&text.split(needle).length===2};});
 },[file.path,text]);
 const [draft,setDraft]=useState<Record<string,{from:string;value:string}>>({});
 const readonly=a.state==="readonly"||a.state==="saving"||a.state==="conflict";
 const changes=fields.filter(f=>f.editable&&draft[f.id]?.from===f.needle&&draft[f.id].value!==f.value);
 const apply=()=>{if(!text||readonly)return;let next=text;for(const f of changes){if(next.split(f.needle).length!==2)return;const value=draft[f.id].value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");next=next.replace(f.needle,()=>f.start+value+f.end);}a.edit(file.path,next);setDraft({});};
 return <section className="home-section"><header className="home-section-head"><h2><Icon name="sparkle" size={17}/>{t("ownerUI.quickEdit")}</h2></header>{fields.length?fields.map(f=><label key={f.id} className="field"><span>{t(("ownerUI."+f.id) as "ownerUI.title"|"ownerUI.subtitle"|"ownerUI.offer"|"ownerUI.button")}</span><input className="input input-small" value={draft[f.id]?.from===f.needle?draft[f.id].value:f.value} disabled={readonly||!f.editable} placeholder={t("ownerUI.notAvailable")} onChange={e=>setDraft(d=>({...d,[f.id]:{from:f.needle,value:e.target.value}}))}/></label>):<p className="muted small">{t("ownerUI.notAvailable")}</p>}{fields.length>0&&<button type="button" className="btn btn-small" disabled={readonly||!changes.length} onClick={apply}>{t("ownerUI.apply")}</button>}</section>;
}
