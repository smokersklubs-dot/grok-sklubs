import { useEffect, useRef, useState, type PointerEvent } from "react";
import { BotAvatar } from "./Avatar";
import type { Bot } from "../types";
import type { WorkflowRuntimeStatus, WorkflowNodeStatus } from "../../../server/src/workflow-runtime-status.js";
import { WORKFLOW_POSITION_MAX, type WorkflowDraft, type WorkflowPosition, type WorkflowNodeKind } from "../../../server/src/workflow-draft.js";

const NODE_W=172, NODE_H=72, GAP_X=220, GAP_Y=116;
const clamp=(n:number)=>Math.max(0,Math.min(WORKFLOW_POSITION_MAX,Math.round(n)));
type Drag={id:string;pointer:number;startX:number;startY:number;origin:WorkflowPosition;position:WorkflowPosition};
type Props={draft:WorkflowDraft;selected:string;disabled:boolean;labels:Record<WorkflowNodeKind,string>;agents:Bot[];runtime:WorkflowRuntimeStatus|null;onSelect:(id:string)=>void;onMove:(id:string,position:WorkflowPosition)=>void};

/** Draft dependencies and observed, verified copy receipts; no fabricated live messages. */
export function WorkflowCanvas({draft,selected,disabled,labels,agents,runtime,onSelect,onMove}:Props){
  const states=new Map(runtime?.nodes.map(n=>[n.nodeId,n.state])??[]);
  const transfers=new Map(runtime?.transfers.map(t=>[t.edgeId,t])??[]);
  const prior=useRef<{scope:string;ids:Set<string>}|null>(null);
  const [pulses,setPulses]=useState<Set<string>>(new Set());
  useEffect(()=>{
    if(!runtime){prior.current=null;setPulses(new Set());return;}
    const scope=runtime.workflowId+":"+runtime.revision+":"+runtime.chantierId;
    const ids=new Set(runtime.transfers.map(t=>t.receiptId));
    const previous=prior.current;
    prior.current={scope,ids};
    const fresh=previous?.scope===scope?runtime.transfers.filter(t=>!previous.ids.has(t.receiptId)&&runtime.observedAt-t.verifiedAt>=0&&runtime.observedAt-t.verifiedAt<=15000).slice(0,12).map(t=>t.edgeId):[];
    setPulses(new Set(fresh));
    const timer=window.setTimeout(()=>setPulses(new Set()),1800);
    return()=>window.clearTimeout(timer);
  },[runtime]);
  const statusLabels:Record<WorkflowNodeStatus["state"],string>={waiting:"En attente",running:"En cours",checking:"Vérification",accepted:"Accepté",repairing:"Correction",blocked:"Bloqué",stopped:"Arrêté",planned:"À approuver",unknown:"Inconnu"};
  const drag=useRef<Drag|null>(null);
  const [temporary,setTemporary]=useState<{id:string;position:WorkflowPosition}|null>(null);
  const positions=new Map(draft.nodes.map((n,i)=>[n.id,temporary?.id===n.id?temporary.position:n.position??{x:24+(i%3)*GAP_X,y:24+Math.floor(i/3)*GAP_Y}]));
  const width=Math.max(680,...Array.from(positions.values(),p=>p.x+NODE_W+24));
  const height=Math.max(300,...Array.from(positions.values(),p=>p.y+NODE_H+24));
  function begin(e:PointerEvent<HTMLButtonElement>,id:string){
    if(disabled||drag.current||e.button!==0)return;
    const origin=positions.get(id);if(!origin)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={id,pointer:e.pointerId,startX:e.clientX,startY:e.clientY,origin,position:origin};
    onSelect(id);
  }
  function moving(e:PointerEvent<HTMLButtonElement>){
    const d=drag.current;if(!d||d.pointer!==e.pointerId||disabled)return;
    d.position={x:clamp(d.origin.x+e.clientX-d.startX),y:clamp(d.origin.y+e.clientY-d.startY)};
    setTemporary({id:d.id,position:d.position});
  }
  function end(e:PointerEvent<HTMLButtonElement>,commit:boolean){
    const d=drag.current;if(!d||d.pointer!==e.pointerId)return;
    drag.current=null;setTemporary(null);
    if(commit&&!disabled&&(d.position.x!==d.origin.x||d.position.y!==d.origin.y))onMove(d.id,d.position);
  }
  return <section className="wf-canvas-section" aria-label="Carte du workflow">
    <h3>Carte des étapes</h3>
    <p>Déplace les blocs à la souris ou au toucher. Au clavier, utilise les flèches sur un bloc. Sélectionne une source pour ajouter une branche. Enregistre pour conserver la disposition.</p>
    <div className="wf-canvas-scroll" tabIndex={0} aria-label="Zone défilante des étapes">
      <div className="wf-canvas-surface" style={{width,height}}>
        <svg className="wf-canvas-edges" width={width} height={height} aria-hidden="true">
          {draft.edges.map(edge=>{
            const a=positions.get(edge.source),b=positions.get(edge.target);if(!a||!b)return null;
            const x1=a.x+NODE_W,y1=a.y+NODE_H/2,x2=b.x,y2=b.y+NODE_H/2;
            const bend=Math.max(36,Math.abs(x2-x1)/2);
            const receipt=transfers.get(edge.id);
            const curve=`M${x1} ${y1} C${x1+bend} ${y1} ${x2-bend} ${y2} ${x2} ${y2}`;
            const fresh=!!receipt&&pulses.has(edge.id);
            const sourceNode=draft.nodes.find(n=>n.id===edge.source);
            const rawBranches=sourceNode?.kind==="condition"?sourceNode.config?.branches:null;
            const branches=rawBranches&&typeof rawBranches==="object"&&!Array.isArray(rawBranches)?rawBranches as Record<string,unknown>:null;
            const branch=branches?.yes===edge.target?"VRAI":branches?.no===edge.target?"FAUX":null;
            return <g key={edge.id} data-verified={receipt?"true":undefined}><path className="wf-edge-base" d={curve}/><path d={`M${x2-7} ${y2-4} L${x2} ${y2} L${x2-7} ${y2+4}`}/>{fresh&&<path key={receipt.receiptId} className="wf-edge-packet" d={curve} pathLength={100}/>} {branch&&<text x={(x1+x2)/2} y={(y1+y2)/2-7} textAnchor="middle" fontSize={10} style={{fill:"var(--text-2)",stroke:"none"}}>{branch}</text>}</g>;
          })}
        </svg>
        {draft.nodes.map(n=>{
          const p=positions.get(n.id)!;
          const state=states.get(n.id);
          const bot=n.kind==="agent"&&n.agentId?agents.find(b=>b.id===n.agentId):undefined;
          return <button type="button" className="wf-canvas-node" data-runtime={state} data-kind={n.kind} key={n.id} style={{left:p.x,top:p.y,width:NODE_W,height:NODE_H}} disabled={disabled}
            aria-label={labels[n.kind]+": "+n.label+(state?" · "+statusLabels[state]:"")} aria-pressed={selected===n.id}
            onClick={()=>onSelect(n.id)} onPointerDown={e=>begin(e,n.id)} onPointerMove={moving}
            onPointerUp={e=>end(e,true)} onPointerCancel={e=>end(e,false)} onLostPointerCapture={e=>end(e,false)}
            onKeyDown={e=>{
              if(disabled||!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;
              e.preventDefault();onSelect(n.id);
              onMove(n.id,{x:clamp(p.x+(e.key==="ArrowLeft"?-16:e.key==="ArrowRight"?16:0)),y:clamp(p.y+(e.key==="ArrowUp"?-16:e.key==="ArrowDown"?16:0))});
            }}>
            <span className="wf-canvas-node-content">{bot&&<span className="wf-canvas-avatar"><BotAvatar bot={bot} size={32} named/></span>}<span className="wf-canvas-node-text"><small>{bot?bot.name:labels[n.kind]}</small><strong>{n.label}</strong>{n.kind==="agent"&&<small>{state?statusLabels[state]:bot?(bot.model||"Modèle par défaut"):n.agentId?"Indisponible":"Non attribué"}</small>}</span></span>
          </button>;
        })}
      </div>
    </div>
    <p className="wf-canvas-hint">Les avatars reflètent l’état général des agents. Les liens verts signalent une copie vérifiée enregistrée, et non une lecture confirmée par le destinataire. Une impulsion représente une nouvelle preuve de copie observée, pas un transfert en direct.</p>
    {!!runtime?.transfers.length&&<ul className="wf-transfer-list" aria-label="Copies vérifiées">{runtime.transfers.map(t=>{
      const edge=draft.edges.find(e=>e.id===t.edgeId);
      const label=(id:string|undefined)=>draft.nodes.find(n=>n.id===id)?.label??"Étape";
      return <li key={t.receiptId}>{label(edge?.source)} → {label(edge?.target)} : {t.files} fichier(s), {t.bytes} octets · tentative {t.attempt} · {new Date(t.verifiedAt).toLocaleTimeString()}</li>;
    })}</ul>}
  </section>;
}
