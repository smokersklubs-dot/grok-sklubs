/** Motion.md is a creative brief, not an executable timeline. Only our explicit
 * native extension can be imported losslessly; never follow links or run code. */
import {MAX_PACK_BYTES,validateMotionPack} from "./studio-motion-pack.js";
export const MAX_MOTION_DOCUMENT_BYTES=MAX_PACK_BYTES+16*1024;
const opening="```sklubot-motion-pack";
const closing="```";
export function exportMotionDocument(input:unknown):string{
 const pack=validateMotionPack(input);
 return ["# Motion Design","", "## Motion", "", "Editable native graphics; timings are seconds relative to the composition.", "", "## Sound", "", "Audio and voice remain in the destination project.", "", "## Review", "", "Review the rendered frames in the existing Creative Studio.", "", "## SKLUBOT native extension", "", opening,JSON.stringify(pack),closing,""].join("\n");
}
export function readMotionDocument(source:string){
 if(typeof source!=="string"||Buffer.byteLength(source)>MAX_MOTION_DOCUMENT_BYTES||source.includes("\0"))throw new TypeError("Invalid motion document size or encoding");
 const lines=source.replace(/\r\n/g,"\n").split("\n");
 // Accept a single explicitly labelled native extension, outside other fenced blocks.
 let fence:string|undefined;let start=-1;let end=-1;let count=0;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(fence){if(new RegExp("^"+fence[0]+"{"+fence.length+",}\\s*$").test(line.trim())){if(start>=0&&end<0)end=i;fence=undefined;}continue;}
  const marker=/^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if(!marker)continue;
  fence=marker[1];
  if(line===opening){count++;if(count>1)throw new TypeError("Multiple native motion extensions");start=i;}
 }
 if(fence)throw new TypeError("Unclosed motion document fence");
 if(start<0||end<=start)throw new TypeError("Motion.md is a creative brief, not editable layer data. Use the existing compose motion tool to reconstruct it, or supply a SKLUBOT native extension.");
 const raw=lines.slice(start+1,end).join("\n");
 if(Buffer.byteLength(raw)>MAX_PACK_BYTES)throw new TypeError("Motion pack too large");
 return validateMotionPack(JSON.parse(raw));
}
export function decodeMotionImport(filename:string,bytes:Buffer){
 const source=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
 if(/\.md$/i.test(filename))return readMotionDocument(source);
 if(bytes.length>MAX_PACK_BYTES)throw new TypeError("Motion pack too large");
 return validateMotionPack(JSON.parse(source));
}

/** Restricted OpenMotion-style time table adapter. The caller chooses native presets;
 * prose never becomes code, a URL, a file path or a tool instruction. */
export function motionBriefPlacements(source:string,mappings:unknown,offset:number){
 if(typeof source!=="string"||Buffer.byteLength(source)>MAX_MOTION_DOCUMENT_BYTES||source.includes("\0"))throw new TypeError("Invalid motion document");
 if(!Number.isFinite(offset)||offset<0||!Array.isArray(mappings)||!mappings.length||mappings.length>20)throw new TypeError("Invalid shot mapping");
 const shots:{start:number;end:number}[]=[];
 let fence:string|undefined,table=false;
 for(const raw of source.replace(/\r\n/g,"\n").split("\n")){
  const line=raw.trim();
  if(fence){if(new RegExp("^"+fence[0]+"{"+fence.length+",}\\s*$").test(line))fence=undefined;continue;}
  const marker=/^(\x60{3,}|~{3,})/.exec(line);if(marker){fence=marker[1];table=false;continue;}
  if(!line.startsWith("|")){table=false;continue;}
  const cell=line.split("|")[1]?.trim()??"";
  if(/^(time|timing|temps)$/i.test(cell)){table=true;continue;}
  if(!table)continue;
  if(/^:?-{3,}:?$/.test(cell))continue;
  const m=/^(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)\s*s$/i.exec(cell);
  if(!m)throw new TypeError("Unsupported time-table row");
  const start=Number(m[1]),end=Number(m[2]);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>300||start<(shots.at(-1)?.end??0))throw new TypeError("Invalid or overlapping shot times");
  shots.push({start,end});if(shots.length>20)throw new TypeError("Too many shots");
 }
 if(fence||!shots.length||mappings.length!==shots.length)throw new TypeError("Map each timed shot explicitly to a native preset");
 return mappings.map((m,i)=>{
  if(!m||typeof m!=="object"||Array.isArray(m)||Object.keys(m).some(k=>!["preset","values","place","backdrop","seed"].includes(k)))throw new TypeError("Invalid native shot mapping");
  const {start,end}=shots[i];
  return {...m,start:offset+start,length:end-start};
 });
}
