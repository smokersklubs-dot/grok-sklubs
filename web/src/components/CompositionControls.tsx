import { useState } from "react";
import { useLocale } from "../i18n";
import { BLEND_MODES, type BlendMode, type Layer, type LinearGradient } from "../lib/creative-graphics/document";
import type { Composition } from "../lib/creative-graphics/compose";
export function CompositionControls({count,units,grouped,disabled,onCompose,onGroup,onUngroup}:{count:number;units:number;grouped:boolean;disabled:boolean;onCompose:(op:Composition)=>void;onGroup:()=>void;onUngroup:()=>void}){
 const locale=useLocale();const [relativeTo,setRelative]=useState<"page"|"selection">("selection");
 const l=locale==="fr"?{title:"Composition",selection:"Sélection",page:"Page",group:"Grouper",ungroup:"Dégrouper",h:"Répartir horizontalement",v:"Répartir verticalement"}:locale==="zh"?{title:"布局",selection:"选区",page:"页面",group:"编组",ungroup:"取消编组",h:"水平分布",v:"垂直分布"}:{title:"Composition",selection:"Selection",page:"Page",group:"Group",ungroup:"Ungroup",h:"Distribute horizontally",v:"Distribute vertically"};
 const align=(axis:"x"|"y",edge:"start"|"center"|"end")=>onCompose({kind:"align",axis,edge,relativeTo});
 const alignDisabled=disabled||!count||(relativeTo==="selection"&&units<2);
 return <section className="ds-fx ds-compose" data-testid="design-composition" aria-label={l.title}><strong>{l.title} · {count}</strong>
   <select aria-label={l.title} value={relativeTo} onChange={e=>setRelative(e.target.value as "page"|"selection")}><option value="selection">{l.selection}</option><option value="page">{l.page}</option></select>
   <div className="ds-row"><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("x","start")}>{locale==="fr"?"Gauche":locale==="zh"?"左对齐":"Left"}</button><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("x","center")}>{locale==="fr"?"Centre horizontal":locale==="zh"?"水平居中":"Horizontal center"}</button><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("x","end")}>{locale==="fr"?"Droite":locale==="zh"?"右对齐":"Right"}</button></div>
   <div className="ds-row"><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("y","start")}>{locale==="fr"?"Haut":locale==="zh"?"顶端":"Top"}</button><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("y","center")}>{locale==="fr"?"Centre vertical":locale==="zh"?"垂直居中":"Vertical center"}</button><button type="button" className="btn compact" disabled={alignDisabled} onClick={()=>align("y","end")}>{locale==="fr"?"Bas":locale==="zh"?"底端":"Bottom"}</button></div>
   <div className="ds-row"><button type="button" className="btn compact" disabled={disabled||units<3} onClick={()=>onCompose({kind:"distribute",axis:"x"})}>{l.h}</button><button type="button" className="btn compact" disabled={disabled||units<3} onClick={()=>onCompose({kind:"distribute",axis:"y"})}>{l.v}</button></div>
   <div className="ds-row"><button type="button" className="btn compact" disabled={disabled||units<2} onClick={onGroup}>{l.group}</button><button type="button" className="btn compact" disabled={disabled||!grouped} onClick={onUngroup}>{l.ungroup}</button></div>
 </section>;
}
export function GradientBlendControls({layer,disabled,onChange}:{layer:Layer;disabled:boolean;onChange:(patch:{gradient?:LinearGradient;blendMode?:BlendMode})=>void}){
 const locale=useLocale(), l=locale==="fr"?{gradient:"Dégradé",angle:"Angle",add:"Ajouter une couleur",remove:"Retirer",blend:"Mode de fusion","source-over":"Normal",multiply:"Produit",screen:"Écran",overlay:"Incrustation",darken:"Assombrir",lighten:"Éclaircir"}:locale==="zh"?{gradient:"渐变",angle:"角度",add:"添加颜色",remove:"移除",blend:"混合模式","source-over":"正常",multiply:"正片叠底",screen:"滤色",overlay:"叠加",darken:"变暗",lighten:"变亮"}:{gradient:"Gradient",angle:"Angle",add:"Add a color",remove:"Remove",blend:"Blend mode","source-over":"Normal",multiply:"Multiply",screen:"Screen",overlay:"Overlay",darken:"Darken",lighten:"Lighten"};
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
