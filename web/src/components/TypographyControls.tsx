import { useDesignControlText } from "../lib/designControlText";
import { TEXT_ALIGNS, TEXT_VERTICAL_ALIGNS, TEXT_WEIGHTS, TEXT_STYLES, TEXT_DECORATIONS, TEXT_LIMITS, type TextTypography } from "../lib/creative-graphics/document";

export function TypographyControls({value,disabled,onChange}:{value?:TextTypography;disabled?:boolean;onChange:(value:TextTypography)=>void}){
  const v=value??{}, m=TEXT_LIMITS;
  const l:Record<string,string>=useDesignControlText();
  const patch=(p:Partial<TextTypography>)=>onChange({...v,...p});
  const select=(key:keyof TextTypography,label:string,values:readonly string[],fallback:string,allowAuto=false)=><label><span className="ds-lbl">{label}</span><select aria-label={label} value={String(v[key]??fallback)} disabled={disabled} onChange={e=>patch({[key]:allowAuto&&!e.target.value?undefined:e.target.value} as Partial<TextTypography>)}>{allowAuto&&<option value="">{l.auto}</option>}{values.map(x=><option key={x} value={x}>{l[x]??x}</option>)}</select></label>;
  return <section className="ds-fx" data-testid="design-typography" aria-label={l.typographyTitle}>
    <strong>{l.typographyTitle}</strong>
    {select("align",l.align,TEXT_ALIGNS,"left")}
    {select("verticalAlign",l.vertical,TEXT_VERTICAL_ALIGNS,"",true)}
    {select("weight",l.weight,TEXT_WEIGHTS,"normal")}
    {select("style",l.style,TEXT_STYLES,"normal")}
    <label><span className="ds-lbl">{l.lineHeight} · {v.lineHeight??1}</span><input aria-label={l.lineHeight} type="range" min={m.lineHeightMin} max={m.lineHeightMax} step={0.1} value={v.lineHeight??1} disabled={disabled} onChange={e=>patch({lineHeight:Number(e.target.value)})}/></label>
    <label><span className="ds-lbl">{l.letterSpacing} · {v.letterSpacing??0} px</span><input aria-label={l.letterSpacing} type="range" min={m.letterSpacingMin} max={m.letterSpacingMax} step={1} value={v.letterSpacing??0} disabled={disabled} onChange={e=>patch({letterSpacing:Number(e.target.value)})}/></label>
    {select("decoration",l.decoration,TEXT_DECORATIONS,"none")}
    <label><span className="ds-lbl">{l.strokeWidth} · {v.strokeWidth??0} px</span><input aria-label={l.strokeWidth} type="range" min={0} max={m.strokeWidthMax} step={1} value={v.strokeWidth??0} disabled={disabled} onChange={e=>patch({strokeWidth:Number(e.target.value)})}/></label>
    <label><span className="ds-lbl">{l.strokeColor}</span><input aria-label={l.strokeColor} type="color" value={/^#[0-9a-f]{6}$/i.test(v.strokeColor??"")?v.strokeColor!:"#000000"} disabled={disabled||!(v.strokeWidth??0)} onChange={e=>patch({strokeColor:e.target.value})}/></label>
  </section>;
}
