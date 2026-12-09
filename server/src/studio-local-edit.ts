import { closeSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { BuiltinTool, ToolContext } from "./agent/tools.js";
import { openLibraryFile, workspaceOf } from "./computer.js";
import { studioDesktopReady, studioExec } from "./studioexec.js";
import { buildRushPlan, videoPath, MAX_RANGES } from "./studio-cut-plan.js";
import { storyFor, saveProject } from "./videostudio.js";

const script = readFileSync(new URL("../templates/moneyprinter/media_inspect.py", import.meta.url), "utf8");
const supported = /^(uploads|audio)\/([^/\\\x00-\x1f]{1,180}\.(?:mp4|mov|webm|wav|mp3|m4a|aac|ogg|flac|opus))$/i;
const active = new Set<string>();
type MediaReport = {duration:number; bytes:number; video:null | {width?:number;height?:number;side_data_list?:{rotation?:number}[]}; audio:null | Record<string,unknown>};
const finite = (n: unknown, min:number, max:number): n is number => typeof n==="number"&&Number.isFinite(n)&&n>=min&&n<=max;

async function inspect(c: ToolContext, file: unknown, options: Record<string,unknown> = {}): Promise<MediaReport> {
  if ((c.origin && c.origin !== "user") || c.bot.userId !== c.user.id) throw Error("Media operations require the bot owner's request.");
  if (!studioDesktopReady()) throw Error("Local media inspection needs a Linux bot desktop.");
  if (typeof file !== "string") throw Error("Select a media file from this bot's library.");
  const match = supported.exec(file);
  if (!match) throw Error("Select a supported uploads/ or audio/ file from this bot's library.");
  if (c.signal.aborted) throw Error("Media operation cancelled.");
  if (active.has(c.user.id) || active.size >= 2) throw Error("Local media processor busy.");
  active.add(c.user.id);
  try {
    try { closeSync(openLibraryFile(c.bot.id, file).fd); } catch { throw Error("Media not found in this bot's library."); }
    const result = await studioExec(c.bot.id, c.user.id, workspaceOf(c.bot.id), ["python3","-I","-B","-c",script], 75, {
      input: JSON.stringify({...options,bot:c.bot.id,folder:match[1],filename:match[2]}), signal:c.signal,maxBytes:65536
    });
    if (c.signal.aborted) throw Error("Media operation cancelled.");
    if (result.code !== 0) throw Error("Media could not be inspected locally. Check format, audio and desktop tools.");
    const report = JSON.parse(result.stdout) as MediaReport;
    if (!report || !finite(report.duration,.04,86400) || !finite(report.bytes,1,1024**3) || (!report.video&&!report.audio)) throw Error("Invalid media report.");
    return report;
  } finally { active.delete(c.user.id); }
}
const fileSchema={type:"string",description:"Exact existing uploads/ or audio/ path in the current bot's library."};
export const studioMediaInspectTool: BuiltinTool = {
  spec: {name:"video_studio_media_inspect",description:"Inspect a private source with local FFprobe (actual duration, video dimensions, average frame rate, codecs, audio). Optional silence mode measures quiet intervals in source seconds over at most 60 s. Silence is an RMS estimate, not speech recognition or a deletion command. No source or project is changed.",
    inputSchema:{type:"object",properties:{file:fileSchema,mode:{type:"string",enum:["probe","silence"]},start:{type:"number",minimum:0,maximum:86399},length:{type:"number",minimum:.5,maximum:60},threshold:{type:"number",minimum:-65,maximum:-15},minimum:{type:"number",minimum:.2,maximum:5}},required:["file"]}},
  group:"computer",activity:"filming",label:"Diagnostic média local",
  run:async(a,c)=>{
    try{
      const mode=a.mode??"probe",start=a.start??0,length=a.length??60,threshold=a.threshold??-40,minimum=a.minimum??.5;
      if (!["probe","silence"].includes(String(mode)) || !finite(start,0,86399)||!finite(length,.5,60)||!finite(threshold,-65,-15)||!finite(minimum,.2,5)) throw Error("Invalid inspection parameters.");
      const report=await inspect(c,a.file,{mode,start,length,threshold,minimum});
      return {content:JSON.stringify(report),summary:"Local media inspection"};
    }catch(e){return {isError:true,content:e instanceof Error?e.message:"Media inspection failed."};}
  }
};
export const studioAssembleRushTool: BuiltinTool = {
  spec:{name:"video_studio_assemble_rush",description:"Create a NEW private editable Studio montage from explicitly requested or reviewed passages of one uploaded video. Uses actual FFprobe duration, preserves the original and pairs audio/video clips at identical offsets. Pass source times in playback order (can reorder). Review suggested silence cuts first; this tool does not silently choose cuts. Use video_studio_render for the finished MP4. No automatic subtitles.",
    inputSchema:{type:"object",properties:{file:fileSchema,title:{type:"string"},aspect:{type:"string",enum:["wide","vertical","square"]},volume:{type:"number",minimum:0,maximum:1},aiLabel:{type:"boolean",description:"Set true if the source contains AI-generated media."},ranges:{type:"array",minItems:1,maxItems:MAX_RANGES,items:{type:"object",properties:{start:{type:"number"},end:{type:"number"}},required:["start","end"]}}},required:["file","ranges"]}},
  group:"pages",activity:"filming",label:"Assembler les passages",
  run:async(a,c)=>{
    try{
      if(typeof a.file!=="string"||!videoPath.test(a.file))throw Error("Choose an uploaded MP4, MOV or WebM video.");
      if(a.aspect!==undefined&&!["wide","vertical","square"].includes(String(a.aspect)))throw Error("Invalid aspect.");
      const report=await inspect(c,a.file);
      const video=report.video;
      if(!video||!finite(video.width,1,16384)||!finite(video.height,1,16384))throw Error("No usable video stream.");
      const volume=a.volume===undefined?1:a.volume;
      if(!finite(volume,0,1))throw Error("Invalid audio volume.");
      const plan=buildRushPlan(a.file,{duration:report.duration,hasAudio:!!report.audio},a.ranges,volume);
      const rotation=video.side_data_list?.find(x=>typeof x.rotation==="number")?.rotation??0;
      const swapped=Math.abs(rotation)%180===90;
      const w=swapped?video.height:video.width,h=swapped?video.width:video.height;
      const title=typeof a.title==="string"&&a.title.trim()?a.title.trim().slice(0,110):"Montage de rush";
      const story=storyFor(c.bot.id,{title,aspect:a.aspect??(w===h?"square":w>h?"wide":"vertical"),scenes:plan.scenes,clips:plan.clips,audio:"",offset:0,muted:false,captionStyle:"editorial",...(a.aiLabel===true?{aiLabel:c.user.locale==="en"?"en":"fr"}:{})});
      if(!story)throw Error("The existing Studio rejected the proposed montage.");
      if(c.signal.aborted)throw Error("Media operation cancelled.");
      const name="artifact-video-"+randomUUID();
      const saved=saveProject(name,story,c);
      if(saved.isError)return saved;
      return {summary:title,content:"Private editable montage "+name+" ("+plan.duration.toFixed(2)+" s). Original media unchanged. Inspect the cuts and use video_studio_render for MP4. "+saved.content};
    }catch(e){return {isError:true,content:e instanceof Error?e.message:"Montage could not be created."};}
  }
};
