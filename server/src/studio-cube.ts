/** CS04.4: data-only .cube parser, bounded RGB lattice, no executable content. */
export const MAX_CUBE_BYTES=512_000;
export type StudioCube={size:number;rgb:string};
export function parseStudioCube(source:string):StudioCube{
 if(typeof source!=="string"||new TextEncoder().encode(source).byteLength>MAX_CUBE_BYTES||source.includes("\0"))throw Error("Invalid LUT document");
 let size=0,min=false,max=false,title=false;const values:string[]=[];
 const number=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
 const triple=(parts:string[])=>{
  if(parts.length!==3||parts.some(v=>!number.test(v)||!Number.isFinite(Number(v))))throw Error("Invalid LUT RGB row");
  return parts.map(Number);
 };
 for(const line of source.split(/\r?\n/)){
  const s=line.trim();if(!s||s.startsWith("#"))continue;
  const parts=s.split(/\s+/),tag=parts[0];
  if(tag==="TITLE"&&!title&&!values.length){if(!/^TITLE\s+"[^"\r\n]{0,100}"$/.test(s))throw Error("Invalid LUT title");title=true;continue;}
  if(tag==="LUT_3D_SIZE"&&!size&&!values.length){if(parts.length!==2||!/^\d+$/.test(parts[1]))throw Error("Invalid LUT size");size=Number(parts[1]);if(size<2||size>17)throw Error("Supported LUT sizes: 2–17");continue;}
  if((tag==="DOMAIN_MIN"||tag==="DOMAIN_MAX")&&!values.length){
   const isMin=tag==="DOMAIN_MIN";if(isMin?min:max)throw Error("Duplicate LUT domain");
   if(triple(parts.slice(1)).some(v=>v!==(isMin?0:1)))throw Error("Only normalized 0–1 LUT domains are supported");
   if(isMin)min=true;else max=true;continue;
  }
  if(!size||values.length>=size**3)throw Error("Unexpected LUT data");
  const rgb=triple(parts);if(rgb.some(v=>v<0||v>1))throw Error("LUT RGB outside 0–1");
  values.push(rgb.map(v=>Math.round(v*255).toString(16).padStart(2,"0")).join(""));
 }
 if(!size||values.length!==size**3)throw Error("Incomplete LUT lattice");
 return {size,rgb:values.join("")};
}
