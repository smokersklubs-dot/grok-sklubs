import { useLocale } from "../i18n";
import { TEXT_ALIGNS, TEXT_VERTICAL_ALIGNS, TEXT_WEIGHTS, TEXT_STYLES, TEXT_DECORATIONS, TEXT_LIMITS, type TextTypography } from "../lib/creative-graphics/document";

export function TypographyControls({value,disabled,onChange}:{value?:TextTypography;disabled?:boolean;onChange:(value:TextTypography)=>void}){
  const locale=useLocale(), v=value??{}, m=TEXT_LIMITS;
  const fr={title:"Typographie",align:"Alignement",left:"Gauche",center:"Centre",right:"Droite",justify:"Justifié",vertical:"Alignement vertical",auto:"Automatique",top:"Haut",middle:"Milieu",bottom:"Bas",weight:"Graisse",normal:"Normal",bold:"Gras",style:"Style",italic:"Italique",lineHeight:"Interligne",letterSpacing:"Espacement des lettres",decoration:"Décoration",none:"Aucune",underline:"Souligné","line-through":"Barré","underline line-through":"Souligné et barré",strokeWidth:"Épaisseur du contour",strokeColor:"Couleur du contour"};
  const zh={title:"字体排版",align:"对齐",left:"左侧",center:"居中",right:"右侧",justify:"两端对齐",vertical:"垂直对齐",auto:"自动",top:"顶部",middle:"中间",bottom:"底部",weight:"字重",normal:"正常",bold:"粗体",style:"样式",italic:"斜体",lineHeight:"行高",letterSpacing:"字距",decoration:"修饰",none:"无",underline:"下划线","line-through":"删除线","underline line-through":"下划线和删除线",strokeWidth:"描边宽度",strokeColor:"描边颜色"};
  const en={title:"Typography",align:"Alignment",left:"Left",center:"Centre",right:"Right",justify:"Justified",vertical:"Vertical alignment",auto:"Automatic",top:"Top",middle:"Middle",bottom:"Bottom",weight:"Weight",normal:"Normal",bold:"Bold",style:"Style",italic:"Italic",lineHeight:"Line spacing",letterSpacing:"Letter spacing",decoration:"Decoration",none:"None",underline:"Underline","line-through":"Strikethrough","underline line-through":"Underline and strike",strokeWidth:"Outline thickness",strokeColor:"Outline colour"};
  const l:Record<string,string>=locale==="fr"?fr:locale==="zh"?zh:en;
  const patch=(p:Partial<TextTypography>)=>onChange({...v,...p});
  const select=(key:keyof TextTypography,label:string,values:readonly string[],fallback:string,allowAuto=false)=><label><span className="ds-lbl">{label}</span><select aria-label={label} value={String(v[key]??fallback)} disabled={disabled} onChange={e=>patch({[key]:allowAuto&&!e.target.value?undefined:e.target.value} as Partial<TextTypography>)}>{allowAuto&&<option value="">{l.auto}</option>}{values.map(x=><option key={x} value={x}>{l[x]??x}</option>)}</select></label>;
  return <section className="ds-fx" data-testid="design-typography" aria-label={l.title}>
    <strong>{l.title}</strong>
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
