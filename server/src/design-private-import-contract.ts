/** A deliberately small data-only subset of the Open Design package contract.
 * No ZIP, paths, manifests, executable HTML, CSS selectors, external resources or prompt execution.
 * DESIGN.md is inert owner-supplied reference text; only seven validated scalar tokens enter the design editor.
 */
import type { SystemTokens } from "./design-ops.js";
import { DesignDocError } from "./design-doc.js";
import { createHash } from "node:crypto";
export const IMPORT_LIMITS={design:48_000,css:24_000,request:100_000,perOwner:60} as const;
const refuse=():never=>{throw new DesignDocError("design.err.import");};
const required=["bg","surface","fg","accent","muted","font-display","font-body"] as const;
const clean=(v:unknown,max:number):string=>{
  if(typeof v!=="string"||!v.trim()||Buffer.byteLength(v)>max||/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\u007f]/.test(v))return refuse();
  return v.replace(/\r\n?/g,"\n").trim();
};
const label=(v:unknown,max:number)=>{
  const s=clean(v,max);
  if(/[\n<>]/.test(s))return refuse();return s;
};
const hex=(v:unknown)=>{
  if(typeof v!=="string"||!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(v))return refuse();
  return v.length===4?("#"+[...v.slice(1)].map(c=>c+c).join("")).toLowerCase():v.toLowerCase();
};
const font=(v:unknown)=>{
  if(typeof v!=="string"||v.length>120)return refuse();
  const parts=v.split(",").map(x=>x.trim().replace(/^(["'])([^"']+)\1$/,"$2"));
  if(!parts.length||parts.length>6||parts.some(x=>!x||!(/^[\p{L}\p{N} -]+$/u.test(x))))return refuse();
  return parts.join(", ");
};
export function parseDesignImport(raw:unknown) {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return refuse();
  const b=raw as Record<string,unknown>;
  if(Object.keys(b).some(k=>!["design","tokensCss","provenance","confirmRights","sectionId","previewFingerprint"].includes(k))||b.confirmRights!==true)return refuse();
  const design=clean(b.design,IMPORT_LIMITS.design),css=clean(b.tokensCss,IMPORT_LIMITS.css),provenance=label(b.provenance,160);
  // Markdown is never rendered as HTML or passed as instructions. Refuse raw markup and executable links as an additional boundary.
  if(/<\/?[a-z!][^>]*>|javascript\s*:|data\s*:/i.test(design))return refuse();
  const heading=/^#\s+([^\n]+)$/m.exec(design);if(!heading)return refuse();
  const name=label(heading[1],120);
  const section=css.replace(/\/\*[\s\S]*?\*\//g,"").trim();
  if(/@|\\|<|>|url\s*\(|expression\s*\(|javascript\s*:/i.test(section))return refuse();
  const root=/^:root\s*\{([^{}]*)\}$/.exec(section);if(!root)return refuse();
  const map=new Map<string,string>();
  for(const entry of root[1]!.split(";")){
   if(!entry.trim())continue;
   const m=/^\s*--([a-z][a-z0-9-]{0,80})\s*:\s*([^;{}]+?)\s*$/.exec(entry);
   if(!m||map.has(m[1]!))return refuse();
   map.set(m[1]!,m[2]!);if(map.size>250)return refuse();
  }
  if(required.some(k=>!map.has(k)))return refuse();
  const tokens:SystemTokens={bg:hex(map.get("bg")),surface:hex(map.get("surface")),fg:hex(map.get("fg")),accent:hex(map.get("accent")),muted:hex(map.get("muted")),fontDisplay:font(map.get("font-display")),fontBody:font(map.get("font-body"))};
  const ignored=map.size-required.length;
  const fingerprint=createHash("sha256").update(JSON.stringify({name,design,tokens,css,provenance,ignored})).digest("hex");
  return {name,design,tokens,provenance,ignored,fingerprint};
}
export type ParsedDesignImport=ReturnType<typeof parseDesignImport>;
