/** Split only explicitly labelled top-level fenced data. Never interpret a nested example.
 * Complete JSON is validated by the existing Product Master contract in the lazy renderer. */
export type RichMessagePart={kind:"md";text:string}|{kind:"rich";text:string;source:string;ready:boolean};
export const RICH_MESSAGE_MAX=200_000;
const opening=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/;
const close=(line:string,fence:string)=>new RegExp("^ {0,3}"+fence[0]+"{"+fence.length+",}[ \t]*\\r?$").test(line);
export function splitRichMessage(text:string,ready=false):RichMessagePart[]{
 if(!text.includes("rich-response"))return [{kind:"md",text}];
 const lines=text.split("\n"),out:RichMessagePart[]=[];
 let md:string[]=[],other:string|null=null,accepted=0;
 const flush=()=>{if(md.length){out.push({kind:"md",text:md.join("\n")});md=[];}};
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(other){md.push(line);if(close(line,other))other=null;continue;}
  const m=opening.exec(line);
  if(!m){md.push(line);continue;}
  const fence=m[1],info=m[2].trim();
  if(info!=="rich-response"){other=fence;md.push(line);continue;}
  let j=i+1;while(j<lines.length&&!close(lines[j],fence))j++;
  const complete=j<lines.length,source=lines.slice(i+1,j).join("\n");
  flush();
  const canRender=ready&&complete&&source.length<=RICH_MESSAGE_MAX&&accepted<3;
  if(canRender)accepted++;
  out.push({kind:"rich",text:lines.slice(i,complete?j+1:j).join("\n"),source,ready:canRender});
  i=complete?j:lines.length-1;
 }
 flush();return out;
}
/** Declarative payload strings are not instructions to auto-fetch link/file/page previews. */
export function richPreviewText(text:string):string{return splitRichMessage(text).filter(p=>p.kind==="md").map(p=>p.text).join("\n");}
