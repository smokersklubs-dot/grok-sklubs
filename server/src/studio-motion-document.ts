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
