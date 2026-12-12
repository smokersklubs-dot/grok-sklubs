export const colorRoles=["canvas","surface","text","muted","accent","onAccent","border","focus","danger","onDanger"] as const;
export type ColorRole=typeof colorRoles[number];
export type Palette=Record<ColorRole,string>;
export type DesignSystem={version:1;title:string;intent:string;typography:{heading:"sans"|"serif";body:"sans"|"serif";baseSize:number;ratio:number};spacing:number[];radius:number;light:Palette;dark:Palette};
const invalid=():never=>{throw Error("Invalid design system");};
function exact(v:unknown,keys:readonly string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function text(v:unknown,max:number){if(typeof v!=="string"||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))return invalid();return v;}
function num(v:unknown,min:number,max:number,integer=false){if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max||integer&&!Number.isSafeInteger(v))return invalid();return v;}
function color(v:unknown){if(typeof v!=="string"||!/^#[0-9a-f]{6}$/i.test(v))return invalid();return v.toLowerCase();}
function palette(v:unknown):Palette{const o=exact(v,colorRoles);return Object.fromEntries(colorRoles.map(k=>[k,color(o[k])])) as Palette;}
export function parseDesignSystem(raw:unknown):DesignSystem{
 const o=exact(raw,["version","title","intent","typography","spacing","radius","light","dark"]);if(o.version!==1)return invalid();
 const t=exact(o.typography,["heading","body","baseSize","ratio"]);
 if((t.heading!=="sans"&&t.heading!=="serif")||(t.body!=="sans"&&t.body!=="serif"))return invalid();
 if(!Array.isArray(o.spacing)||o.spacing.length!==6)return invalid();
 const spacing=o.spacing.map(v=>num(v,4,96,true));if(spacing.some((v,i)=>i>0&&v<=spacing[i-1]))return invalid();
 return {version:1,title:text(o.title,100),intent:text(o.intent,500),typography:{heading:t.heading,body:t.body,baseSize:num(t.baseSize,14,20,true),ratio:num(t.ratio,1.15,1.35)},spacing,radius:num(o.radius,0,24,true),light:palette(o.light),dark:palette(o.dark)};
}
export function contrastRatio(a:string,b:string){
 const luminance=(value:string)=>{const s=color(value);const rgb=[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];};
 const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}
const pairs:[ColorRole,ColorRole,number][]=[["text","canvas",4.5],["text","surface",4.5],["muted","canvas",4.5],["muted","surface",4.5],["onAccent","accent",4.5],["onDanger","danger",4.5],["focus","canvas",3],["focus","surface",3],["border","surface",3]];
export function auditDesignSystem(raw:unknown){
 const spec=parseDesignSystem(raw);
 const checks=(["light","dark"] as const).flatMap(theme=>pairs.map(([foreground,background,minimum])=>{const ratio=contrastRatio(spec[theme][foreground],spec[theme][background]);return {theme,foreground,background,ratio:Number(ratio.toFixed(2)),minimum,pass:ratio>=minimum};}));
 const typeScale=Array.from({length:5},(_,i)=>Math.round(spec.typography.baseSize*spec.typography.ratio**i));
 return {spec,checks,typeScale,allCheckedPairsPass:checks.every(c=>c.pass),accessibilityCertified:false,notes:"Contrast checks for selected opaque token pairs only; verify real component states, typography, focus, keyboard, touch, responsive behavior and content before acceptance."};
}
export function designTokensCss(raw:unknown){
 const s=parseDesignSystem(raw),theme=(p:Palette)=>colorRoles.map(k=>"--"+k+":"+p[k]+";").join("");
 const fonts={sans:"system-ui, -apple-system, sans-serif",serif:"Georgia, serif"};
 return ":root{"+theme(s.light)+"--heading-font:"+fonts[s.typography.heading]+";--body-font:"+fonts[s.typography.body]+";--base:"+s.typography.baseSize+"px;--radius:"+s.radius+"px;"+s.spacing.map((n,i)=>"--space-"+(i+1)+":"+n+"px;").join("")+"} .theme-dark{"+theme(s.dark)+"}";
}
