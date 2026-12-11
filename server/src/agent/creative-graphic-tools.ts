import sharp from "sharp";
import {compileGraphic} from "../creative-graphic.js";
import {RateWindow} from "../hardening.js";
import {aiXmp} from "../aimedia.js";
import {storeBytes,botPathOf,checkLibraryUpload} from "../computer.js";
import {rows,bots} from "../store.js";
import type {BuiltinTool} from "./tools.js";
const rate=new RateWindow(10,60_000);
const active=new Set<string>();
const number={type:"integer"};
const color={type:"string",pattern:"^#[0-9a-fA-F]{6}$"};
const shape=(kind:string,properties:Record<string,unknown>)=>({type:"object",properties:{kind:{type:"string",const:kind},...properties,color},required:["kind",...Object.keys(properties),"color"],additionalProperties:false});
export const creativeGraphicTools:BuiltinTool[]=[{
 spec:{name:"creative_graphic_render",description:"Create a new private graphic in the current chat, rendered locally as PNG plus editable JSON geometry. Supply bounded geometric shapes, text and colors; no arbitrary SVG, URLs, external AI or paid provider. For edits, read the previous JSON and supply the revised complete geometry; original files remain unchanged. Use only for explicitly requested simple geometric artwork, diagrams, wireframes or technical assets. Never use as a silent substitute for premium campaign imagery, photorealism, complex brand design or professional UI/UX. Prepare art direction and select an appropriate authorized engine instead.",inputSchema:{type:"object",properties:{title:{type:"string",maxLength:120},width:{type:"integer",minimum:64,maximum:2048},height:{type:"integer",minimum:64,maximum:2048},background:color,shapes:{type:"array",minItems:1,maxItems:100,items:{oneOf:[shape("rect",{x:number,y:number,width:number,height:number}),shape("circle",{cx:number,cy:number,r:number}),shape("line",{x1:number,y1:number,x2:number,y2:number,stroke:number}),shape("text",{x:number,y:number,size:number,text:{type:"string",maxLength:160}})]}}},required:["title","width","height","background","shapes"],additionalProperties:false}},
 activity:"saving",group:"images",audited:true,label:"Rendering a local graphic",
 async run(args,c){
  if(c.bot.userId!==c.user.id||c.signal.aborted)return {content:"Graphic unavailable.",isError:true};
  if(active.has(c.user.id)||active.size>=2||rate.over(c.user.id))return {content:"Graphic renderer busy or rate limited.",isError:true};
  active.add(c.user.id);
  try{
   const {graphic,svg}=compileGraphic({version:1,...args});
   const png=await sharp(Buffer.from(svg),{limitInputPixels:2048*2048,failOn:"error"}).png().withXmp(aiXmp("Sklubot Creative Graphic")).toBuffer();
   if(c.signal.aborted)return {content:"Graphic cancelled before saving.",isError:true};
   if(bots.byId(c.bot.id)?.userId!==c.user.id)return {content:"Graphic access changed.",isError:true};
   const source=Buffer.from(JSON.stringify(graphic,null,2));
   if(png.length>20_000_000||source.length>100_000)throw new Error("Output limit");
   checkLibraryUpload(c.bot.id,png.length+source.length,true);
   const preview=storeBytes(c.bot.id,"images","creative-graphic.png",png);
   const definition=storeBytes(c.bot.id,"images","creative-graphic.json",source);
   rows.append(c.bot,{kind:"message",role:"assistant",text:graphic.title+" — local graphic and editable geometry. Generated with AI assistance.",attachments:[preview,definition]},c.thread||0);
   bots.bumpUnread(c.bot.id);
   return {content:JSON.stringify({rendered:true,preview:botPathOf(preview.path),source:botPathOf(definition.path),width:graphic.width,height:graphic.height,engine:"local sharp",paidProvider:false}),summary:"Local graphic saved and attached"};
  }catch{return {content:"Graphic could not be rendered or saved. Check geometry, fonts, quotas and storage. A partial saved file may remain if a later save failed.",isError:true};}finally{active.delete(c.user.id);}
 }
}];
