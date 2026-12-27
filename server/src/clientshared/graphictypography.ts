// Optional native text attributes shared by client and server. No new renderer or font loading.
export const TEXT_ALIGNS = ["left", "center", "right", "justify"] as const;
export const TEXT_VERTICAL_ALIGNS = ["top", "middle", "bottom"] as const;
export const TEXT_WEIGHTS = ["normal", "bold"] as const;
export const TEXT_STYLES = ["normal", "italic"] as const;
export const TEXT_DECORATIONS = ["none", "underline", "line-through", "underline line-through"] as const;
export const TEXT_LIMITS = Object.freeze({ lineHeightMin: 0.5, lineHeightMax: 3, letterSpacingMin: -20, letterSpacingMax: 100, strokeWidthMax: 50 });
export interface TextTypography {
  align?: typeof TEXT_ALIGNS[number];
  /** An explicit vertical alignment opts into a fixed layer-height text box; otherwise height is automatic. */
  verticalAlign?: typeof TEXT_VERTICAL_ALIGNS[number];
  weight?: typeof TEXT_WEIGHTS[number];
  style?: typeof TEXT_STYLES[number];
  lineHeight?: number;
  letterSpacing?: number;
  decoration?: typeof TEXT_DECORATIONS[number];
  strokeColor?: string;
  strokeWidth?: number;
}
const allowed = new Set(["align","verticalAlign","weight","style","lineHeight","letterSpacing","decoration","strokeColor","strokeWidth"]);
const validNum = (v: unknown, min: number, max: number) => v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max);
const validChoice = (v: unknown, list: readonly string[]) => v === undefined || (typeof v === "string" && list.includes(v));
const validColor = (v: unknown) => v === undefined || (typeof v === "string" && /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|var\(--[a-z0-9-]+\))$/i.test(v));

export function assertTextTypography(value: unknown): asserts value is TextTypography {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(k => !allowed.has(k))) throw Error("Invalid text typography");
  const v=value as TextTypography, m=TEXT_LIMITS;
  if (!validChoice(v.align,TEXT_ALIGNS)||!validChoice(v.verticalAlign,TEXT_VERTICAL_ALIGNS)||!validChoice(v.weight,TEXT_WEIGHTS)||
    !validChoice(v.style,TEXT_STYLES)||!validChoice(v.decoration,TEXT_DECORATIONS)||!validNum(v.lineHeight,m.lineHeightMin,m.lineHeightMax)||
    !validNum(v.letterSpacing,m.letterSpacingMin,m.letterSpacingMax)||!validNum(v.strokeWidth,0,m.strokeWidthMax)||!validColor(v.strokeColor))
    throw Error("Invalid text typography");
}

/** Ratio-based line height and enumerated choices remain unchanged; only physical pixel effects scale. */
export function resizeTextTypography(v:TextTypography,scale:number):TextTypography {
  assertTextTypography(v);
  if (!Number.isFinite(scale)||scale<=0) throw Error("Invalid typography scale");
  const bounded=(x:number,min:number,max:number)=>Math.max(min,Math.min(max,Math.round(x*scale*100)/100));
  const m=TEXT_LIMITS;
  return {...v,...(v.letterSpacing===undefined?{}:{letterSpacing:bounded(v.letterSpacing,m.letterSpacingMin,m.letterSpacingMax)}),
    ...(v.strokeWidth===undefined?{}:{strokeWidth:bounded(v.strokeWidth,0,m.strokeWidthMax)})};
}

/** Props passed to the existing Konva Text. Older layers omit typography and receive precisely the previous defaults.
 * A fixed box is only requested when the owner deliberately chooses vertical alignment. */
export function konvaTypography(v:TextTypography|undefined,height:number,resolveColor:(color:string)=>string) {
  if (v===undefined) return {};
  assertTextTypography(v);
  const fontStyle=[v.style==="italic"?"italic":"",v.weight==="bold"?"bold":""].filter(Boolean).join(" ")||"normal";
  const strokeWidth=v.strokeWidth??0;
  return {
    align:v.align??"left",fontStyle,lineHeight:v.lineHeight??1,letterSpacing:v.letterSpacing??0,
    textDecoration:v.decoration&&v.decoration!=="none"?v.decoration:"",
    ...(v.verticalAlign===undefined?{}:{height,verticalAlign:v.verticalAlign}),
    ...(strokeWidth>0?{stroke:resolveColor(v.strokeColor??"#000000"),strokeWidth,fillAfterStrokeEnabled:true}:{}),
  };
}
