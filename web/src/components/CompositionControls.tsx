import { useState } from "react";
import { useDesignControlText } from "../lib/designControlText";
import { BLEND_MODES, type BlendMode, type Layer, type LinearGradient } from "../lib/creative-graphics/document";
import type { Composition } from "../lib/creative-graphics/compose";
export function CompositionControls({count,units,grouped,disabled,onCompose,onGroup,onUngroup}:{count:number;units:number;grouped:boolean;disabled:boolean;onCompose:(op:Composition)=>void;onGroup:()=>void;onUngroup:()=>void}){
 const [relativeTo,setRelative]=useState<"page"|"selection">("selection");
 const l=useDesignControlText();
 const align=(axis:"x"|"y",edge:"start"|"center"|"end")=>onCompose({kind:"align",axis,edge,relativeTo});
 const alignDisabled=disabled||!count||(relativeTo==="selection"&&units<2);
 return <section className="ds-fx ds-compose" data-testid="design-composition" aria-label={l.compTitle}><strong>{l.compTitle} · {count}</strong>
   <select aria-label={l.compTitle} value={relativeTo} onChange={e=>setRelative(e.target.value as "page"|"selection")}><option value="selection">{l.compSelection}</option><option value="page">{l.compPage}</option></select>
   <div className="ds-row"><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("x","start")}>{l.compLeft}</button><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("x","center")}>{l.compHorizontalCenter}</button><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("x","end")}>{l.compRight}</button></div>
   <div className="ds-row"><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("y","start")}>{l.compTop}</button><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("y","center")}>{l.compVerticalCenter}</button><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("y","end")}>{l.compBottom}</button></div>
   <div className="ds-row"><button type="button" className="btn compact" disabled={disabled||units<3} onClick={()=>onCompose({kind:"distribute",axis:"x"})}>{l.compH}</button><button type="button" className="btn compact" disabled={disabled||units<3} onClick={()=>onCompose({kind:"distribute",axis:"y"})}>{l.compV}</button></div>
   <div className="ds-row"><button type="button" className="btn compact" disabled={disabled||units<2} onClick={onGroup}>{l.compGroup}</button><button type="button" className="btn compact" disabled={disabled||!grouped} onClick={onUngroup}>{l.compUngroup}</button></div>
 </section>;
}
export function GradientBlendControls({layer,disabled,onChange}:{layer:Layer;disabled:boolean;onChange:(patch:{gradient?:LinearGradient;blendMode?:BlendMode})=>void}){
 const l=useDesignControlText();
 const g=layer.gradient, shape=layer.type==="rect"||layer.type==="ellipse";
 const set=(gradient:LinearGradient)=>onChange({gradient});
 return <section className="ds-fx" data-testid="design-gradient-blend">
   {shape&&<>
    <label className="ds-grant"><input type="checkbox" checked={!!g} disabled={disabled} onChange={e=>onChange({gradient:e.target.checked?{angle:0,stops:[{offset:0,color:layer.fill??"#000000"},{offset:1,color:"#ffffff"}]}:undefined})}/><span>{l.gradient}</span></label>
    {g&&<>
     <label><span className="ds-lbl">{l.angle} · {g.angle}°</span><input aria-label={l.angle} type="range" min={-360} max={360} step={1} value={g.angle} disabled={disabled} onChange={e=>set({...g,angle:Number(e.target.value)})}/></label>
     {g.stops.map((stop,i)=><div className="ds-row" key={i}><input aria-label={`${l.gradient} ${i+1}`} type="color" disabled={disabled} value={/^#[0-9a-f]{6}$/i.test(stop.color)?stop.color:"#888888"} onChange={e=>set({...g,stops:g.stops.map((v,k)=>k===i?{...v,color:e.target.value}:v)})}/><span>{Math.round(stop.offset*100)}%</span>
       {i>0&&i<g.stops.length-1&&<button type="button" className="btn compact" disabled={disabled} onClick={()=>set({...g,stops:g.stops.filter((_,k)=>k!==i)})}>{l.remove}</button>}</div>)}
     <button type="button" className="btn compact" disabled={disabled||g.stops.length>=8} onClick={()=>{let i=0;for(let k=1;k<g.stops.length-1;k++)if(g.stops[k+1].offset-g.stops[k].offset>g.stops[i+1].offset-g.stops[i].offset)i=k;const stops=[...g.stops];stops.splice(i+1,0,{offset:(stops[i].offset+stops[i+1].offset)/2,color:"#888888"});set({...g,stops})}}>{l.add}</button>
    </>}
   </>}
   <label><span className="ds-lbl">{l.blend}</span><select aria-label={l.blend} value={layer.blendMode??"source-over"} disabled={disabled} onChange={e=>onChange({blendMode:e.target.value as BlendMode})}>{BLEND_MODES.map(x=><option key={x} value={x}>{l[x]}</option>)}</select></label>
 </section>;
}
