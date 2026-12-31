import { useEffect, useRef, useState } from "react";
import { useLocale, useT } from "../i18n";
import { Icon, type IconName } from "./Icon";
import { useReactFlow } from "@xyflow/react";
export type PaletteKind = "trigger" | "prompt" | "file" | "data" | "http" | "agent" | "condition" | "approval" | "report" | "subworkflow" | "record";
import { workspaceText } from "../lib/workflowCanvasText";
type FindNode = { id: string; label: string; caption: string; icon: IconName; tone: string };
export function WorkflowNodePalette({ disabled, add, onInspector, inspectorOpen, pan, onPan, findNodes, onFind }: {
  findNodes: FindNode[]; onFind: (id:string)=>void;
  disabled: boolean; add: (kind: PaletteKind) => void; onInspector: () => void; inspectorOpen: boolean; pan: boolean; onPan: (value: boolean) => void;
}) {
  const t=useT(), l=workspaceText(useLocale()), flow=useReactFlow();
  const [open,setOpen]=useState<"add"|"find"|null>(null), [query,setQuery]=useState(""), [advanced,setAdvanced]=useState(false);
  const field=useRef<HTMLInputElement>(null), button=useRef<HTMLButtonElement>(null), findButton=useRef<HTMLButtonElement>(null), root=useRef<HTMLDivElement>(null);
  function close(){setOpen(null);setQuery("");setAdvanced(false);(open==="find"?findButton:button).current?.focus();}
  function toggle(mode:"add"|"find"){if(open===mode)close();else{setQuery("");setAdvanced(false);setOpen(mode);}}
  function find(id:string){close();onFind(id);requestAnimationFrame(()=>void flow.fitView({nodes:[{id}],padding:.35,maxZoom:1.15,duration:180}));}
  useEffect(()=>{if(open)field.current?.focus();},[open]);
  useEffect(()=>{if(!open)return; const outside=(e:PointerEvent)=>{if(root.current&&!root.current.contains(e.target as Node)){setOpen(null);setQuery("");setAdvanced(false);}};document.addEventListener("pointerdown",outside);return()=>document.removeEventListener("pointerdown",outside);},[open]);
  const rows: { group: string; label: string; kind?: PaletteKind; icon: IconName; tone:string }[] = [
    {group:l.inputs,label:t("workflow.kind.trigger"),kind:"trigger",icon:"bolt",tone:"orange"},
    {group:l.inputs,label:l.prompt,kind:"prompt",icon:"chat",tone:"blue"},
    {group:l.inputs,label:l.resource,kind:"file",icon:"file",tone:"orange"},
    {group:l.steps,label:l.llm,icon:"sparkle",tone:"purple"},
    {group:l.steps,label:t("workflow.kind.agent"),kind:"agent",icon:"user",tone:"green"},
    {group:l.steps,label:l.image,icon:"image",tone:"pink"},
    {group:l.steps,label:l.video,icon:"film",tone:"pink"},
    {group:l.steps,label:t("workflow.block.data"),kind:"data",icon:"layers",tone:"blue"},
    {group:l.steps,label:t("workflow.block.http"),kind:"http",icon:"globe",tone:"blue"},
    {group:l.steps,label:t("workflow.block.sub"),kind:"subworkflow",icon:"hook",tone:"purple"},
    {group:l.steps,label:t("workflow.artifactRecord.title"),kind:"record",icon:"folder",tone:"orange"},
    {group:l.flow,label:t("workflow.kind.condition"),kind:"condition",icon:"hook",tone:"purple"},
    {group:l.flow,label:t("workflow.kind.approval"),kind:"approval",icon:"shield",tone:"orange"},
    {group:l.flow,label:l.output,kind:"report",icon:"send",tone:"blue"},
  ];
  const normalize=(s:string)=>s.toLocaleLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu,"");
  const advancedKinds=new Set<PaletteKind>(["data","http","subworkflow","record"]);
  const filtered=rows.filter(r=>normalize(r.label).includes(normalize(query.trim()))&&(query.trim()||advanced||!r.kind||!advancedKinds.has(r.kind)));
  const matches=findNodes.filter(n=>normalize(n.label+" "+n.caption).includes(normalize(query.trim())));
  return <div ref={root} className="wf-floating-tools nodrag nopan nowheel" onKeyDown={e=>{if(e.key==="Escape"&&open){e.stopPropagation();close();}}}>
    {open==="add"&&<div className="wf-node-palette" role="region" aria-label={l.add}>
      <label className="wf-palette-search"><Icon name="search" size={17}/><input ref={field} type="search" aria-label={l.search} placeholder={l.search} value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!disabled&&filtered.length===1&&filtered[0]?.kind){e.preventDefault();add(filtered[0].kind);close();}}}/></label>
      <div className="wf-palette-rows">{[l.inputs,l.steps,l.flow].map(group=>{const items=filtered.filter(r=>r.group===group);return items.length?<section key={group}><h4>{group}</h4>{items.map(r=><button type="button" key={r.label} className="wf-palette-row" data-tone={r.tone} disabled={!r.kind||disabled} onClick={()=>{if(r.kind){add(r.kind);close();}}}><Icon name={r.icon} size={17}/><span>{r.label}</span>{!r.kind&&<small>{l.unavailable}</small>}</button>)}{group===l.steps&&!query.trim()&&<button type="button" className="wf-palette-row" data-tone="blue" aria-expanded={advanced} onClick={()=>setAdvanced(v=>!v)}><Icon name="layers" size={17}/><span>{t("workflow.kind.action")}</span><Icon name="chevronDown" size={14}/></button>}</section>:null;})}{!filtered.length&&<p>{l.empty}</p>}</div>
    </div>}
    {open==="find"&&<div className="wf-node-palette" role="region" data-finder="true" aria-label={l.find}>
      <label className="wf-palette-search"><Icon name="search" size={17}/><input ref={field} type="search" aria-label={l.find} placeholder={l.find} value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&matches.length===1){e.preventDefault();find(matches[0]!.id);}}}/></label>
      <div className="wf-palette-rows">{matches.map(n=><button type="button" className="wf-palette-row" key={n.id} data-tone={n.tone} onClick={()=>find(n.id)}><Icon name={n.icon} size={17}/><span>{n.label}</span><small>{n.caption}</small></button>)}{!matches.length&&<p role="status">{l.empty}</p>}</div>
    </div>}
    <div className="wf-tool-dock" role="toolbar" aria-label={t("workflow.canvas.aria")}>
      <button type="button" aria-label={l.select} title={l.select} aria-pressed={!pan} onClick={()=>onPan(false)}><Icon name="cursor" size={20}/></button>
      <button type="button" aria-label={l.pan} title={l.pan} aria-pressed={pan} onClick={()=>onPan(true)}><Icon name="hand" size={20}/></button>
      <button type="button" aria-label={l.inspector} title={l.inspector} aria-pressed={inspectorOpen} onClick={onInspector}><Icon name="settings" size={19}/></button>
      <button ref={findButton} type="button" aria-label={l.find} title={l.find} aria-expanded={open==="find"} onClick={()=>toggle("find")}><Icon name="search" size={19}/></button>
      <span className="wf-tool-divider"/>
      <button ref={button} type="button" className="wf-add-node" aria-expanded={open==="add"} disabled={disabled} onClick={()=>toggle("add")}><Icon name="plus" size={19}/>{l.add}</button>
    </div>
  </div>;
}
