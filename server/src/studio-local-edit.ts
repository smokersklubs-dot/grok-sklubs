import { closeSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { BuiltinTool, ToolContext } from "./agent/tools.js";
import { openLibraryFile, workspaceOf } from "./computer.js";
import { studioDesktopReady, studioExec } from "./studioexec.js";
import { buildRushPlan, buildMultiRushPlan, videoPath, MAX_RANGES } from "./studio-cut-plan.js";
import { storyFor, saveProject } from "./videostudio.js";
import { reviewSilences, exportMetadataReview } from "./studio-edit-review.js";
import { rankHighlights } from "./studio-highlight-ranking.js";
import { load } from "./studiobottools.js";
import { roughSource, validRoughReview, type RoughReview } from "./studioroughcut.js";

const script = readFileSync(new URL("../templates/moneyprinter/media_inspect.py", import.meta.url), "utf8");
const supported = /^(uploads|audio|exports)\/([^/\\\x00-\x1f]{1,180}\.(?:mp4|mov|webm|wav|mp3|m4a|aac|ogg|flac|opus))$/i;
const active = new Set<string>();
type MediaReport = {duration:number; bytes:number; video:null | ({width?:number;height?:number;side_data_list?:{rotation?:number}[]} & Record<string,unknown>); audio:null | Record<string,unknown>; analyzedStart?:number; analyzedSeconds?:number; silences?:unknown; peakDbfs?:number|null; rmsDbfs?:number|null; integratedLufs?:number|null; truePeakDbtp?:number|null; rangeLu?:number|null; decodePassed?:boolean};
const finite = (n: unknown, min:number, max:number): n is number => typeof n==="number"&&Number.isFinite(n)&&n>=min&&n<=max;

async function inspect(c: ToolContext, file: unknown, options: Record<string,unknown> = {}): Promise<MediaReport> {
  if ((c.origin && c.origin !== "user") || c.bot.userId !== c.user.id) throw Error("Media operations require the bot owner's request.");
  if (!studioDesktopReady()) throw Error("Local media inspection needs a Linux bot desktop.");
  if (typeof file !== "string") throw Error("Select a media file from this bot's library.");
  const match = supported.exec(file);
  if (!match || (match[1]==="exports" && options.mode==="silence")) throw Error("Select a supported private library media file.");
  if (c.signal.aborted) throw Error("Media operation cancelled.");
  if (active.has(c.user.id) || active.size >= 2) throw Error("Local media processor busy.");
  active.add(c.user.id);
  try {
    try { closeSync(openLibraryFile(c.bot.id, file).fd); } catch { throw Error("Media not found in this bot's library."); }
    const result = await studioExec(c.bot.id, c.user.id, workspaceOf(c.bot.id), ["python3","-I","-B","-c",script], options.mode==="decode"?150:95, {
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
    inputSchema:{type:"object",properties:{file:fileSchema,title:{type:"string"},aspect:{type:"string",enum:["wide","vertical","square"]},volume:{type:"number",minimum:0,maximum:1},cut_fade:{type:"number",minimum:0,maximum:.25,description:"Audio fade at each segment boundary, defaults to 0.03 s."},aiLabel:{type:"boolean",description:"Set true if the source contains AI-generated media."},ranges:{type:"array",minItems:1,maxItems:MAX_RANGES,items:{type:"object",properties:{start:{type:"number"},end:{type:"number"}},required:["start","end"]}}},required:["file","ranges"]}},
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
      const plan=buildRushPlan(a.file,{duration:report.duration,hasAudio:!!report.audio},a.ranges,volume,a.cut_fade??.03);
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

const spanSchema={type:"object",properties:{start:{type:"number"},end:{type:"number"}},required:["start","end"]};
export const studioReviewSilencesTool: BuiltinTool = {
  spec:{name:"video_studio_review_silences",description:"Prepare a read-only list of measured silence cuts and retained intervals from a private rush (up to 60 s). Accept protected source intervals from measured word timings or the owner, and retain padding. Return proposals for owner review; does not change any project. Quiet audio alone cannot prove a passage is irrelevant.",
    inputSchema:{type:"object",properties:{file:fileSchema,start:{type:"number",minimum:0},length:{type:"number",minimum:.5,maximum:60},threshold:{type:"number",minimum:-65,maximum:-15},minimum:{type:"number",minimum:.2,maximum:5},padding:{type:"number",minimum:0,maximum:1},protected:{type:"array",maxItems:240,items:spanSchema}},required:["file"]}},
  group:"computer",activity:"filming",label:"Proposer les coupes",
  run:async(a,c)=>{
    try{
      if(typeof a.file!=="string"||!videoPath.test(a.file))throw Error("Choose an uploaded video.");
      const start=a.start??0,length=a.length??60,threshold=a.threshold??-40,minimum=a.minimum??.5,padding=a.padding??.15;
      if(!finite(start,0,86399)||!finite(length,.5,60)||!finite(threshold,-65,-15)||!finite(minimum,.2,5)||!finite(padding,0,1))throw Error("Invalid cut review parameters.");
      const report=await inspect(c,a.file,{mode:"silence",start,length,threshold,minimum});
      if(!finite(report.analyzedStart,0,86399)||!finite(report.analyzedSeconds,.5,60.001)||!Array.isArray(report.silences))throw Error("Invalid silence report.");
      const end=Math.min(report.duration,report.analyzedStart+report.analyzedSeconds);
      // The worker rounds quiet boundaries to milliseconds; clamp to the decoded source window.
      const quiet=report.silences.map(s=>({start:Math.max(report.analyzedStart!,s.start),end:Math.min(end,s.end)})).filter(s=>s.end>s.start);
      const review=reviewSilences({start:report.analyzedStart,end},quiet,a.protected??[],padding);
      return {summary:"Proposed cuts — review required",content:JSON.stringify({file:a.file,...review,peakDbfs:report.peakDbfs,rmsDbfs:report.rmsDbfs,notes:"Review each proposed cut with the owner before assembling. RMS/peak dBFS are not integrated LUFS."})};
    }catch(e){return {isError:true,content:e instanceof Error?e.message:"Cut review failed."};}
  }
};
export const studioAssembleSourcesTool: BuiltinTool = {
  spec:{name:"video_studio_assemble_sources",description:"Create a NEW private editable montage from owner-requested or reviewed source intervals of up to 8 uploaded videos. Reuse actual inspected source duration, preserve original files and pair audio/video. Order is the array order. Up to 24 passages, 5 minutes total. Does not automatically choose cuts or generate subtitles.",
    inputSchema:{type:"object",properties:{title:{type:"string"},aspect:{type:"string",enum:["wide","vertical","square"]},cut_fade:{type:"number",minimum:0,maximum:.25,description:"Audio fade at each segment boundary, defaults to 0.03 s."},aiLabel:{type:"boolean"},ranges:{type:"array",minItems:1,maxItems:MAX_RANGES,items:{type:"object",properties:{file:fileSchema,start:{type:"number"},end:{type:"number"},volume:{type:"number",minimum:0,maximum:1}},required:["file","start","end"]}}},required:["ranges"]}},
  group:"pages",activity:"filming",label:"Assembler plusieurs vidéos",
  run:async(a,c)=>{
    try{
      if(!Array.isArray(a.ranges)||!a.ranges.length||a.ranges.length>MAX_RANGES)throw Error("Choose 1 to 24 passages.");
      if(a.aspect!==undefined&&!["wide","vertical","square"].includes(String(a.aspect)))throw Error("Invalid aspect.");
      const files=new Set<string>();
      for(const r of a.ranges){
        if(!r||typeof r.file!=="string"||!videoPath.test(r.file)||!finite(r.start,0,86400)||!finite(r.end,0,86400)||r.end-r.start<.5||r.end-r.start>60||(r.volume!==undefined&&!finite(r.volume,0,1)))throw Error("Invalid source passage.");
        files.add(r.file);
      }
      if(files.size>8)throw Error("Choose at most 8 source videos.");
      const sources=new Map<string,{duration:number;hasAudio:boolean}>();
      let defaultAspect="wide";
      for(const file of files){
        const report=await inspect(c,file);
        const v=report.video;if(!v||!finite(v.width,1,16384)||!finite(v.height,1,16384))throw Error("No usable video stream in a source.");
        if(!sources.size){const rotation=v.side_data_list?.find(x=>typeof x.rotation==="number")?.rotation??0;const swap=Math.abs(rotation)%180===90;const w=swap?v.height:v.width,h=swap?v.width:v.height;defaultAspect=w===h?"square":w>h?"wide":"vertical";}
        sources.set(file,{duration:report.duration,hasAudio:!!report.audio});
      }
      const plan=buildMultiRushPlan(sources,a.ranges,a.cut_fade??.03);
      const title=typeof a.title==="string"&&a.title.trim()?a.title.trim().slice(0,110):"Montage multi-rush";
      const story=storyFor(c.bot.id,{title,aspect:a.aspect??defaultAspect,scenes:plan.scenes,clips:plan.clips,audio:"",offset:0,muted:false,captionStyle:"editorial",...(a.aiLabel===true?{aiLabel:c.user.locale==="en"?"en":"fr"}:{})});
      if(!story)throw Error("The existing Studio rejected the montage.");
      if(c.signal.aborted)throw Error("Media operation cancelled.");
      const name="artifact-video-"+randomUUID(),saved=saveProject(name,story,c);
      if(saved.isError)return saved;
      return {summary:title,content:"Private editable montage "+name+" ("+plan.duration.toFixed(2)+" s). Preview and render using video_studio_render. "+saved.content};
    }catch(e){return {isError:true,content:e instanceof Error?e.message:"Assembly failed."};}
  }
};
export const studioVerifyExportTool: BuiltinTool = {
  spec:{name:"video_studio_verify_export",description:"Inspect a finished private exports/*.mp4 with actual FFprobe and compare container duration, dimensions, average frame rate, H.264 and expected AAC audio. Metadata checks are not a visual/audio or full decode verification; inspect the rendered file separately.",
    inputSchema:{type:"object",properties:{file:{type:"string",description:"Exact exports/ MP4 file from this bot."},duration:{type:"number",minimum:.5,maximum:300},width:{type:"integer",minimum:1,maximum:8192},height:{type:"integer",minimum:1,maximum:8192},fps:{type:"number",minimum:1,maximum:120},audio:{type:"boolean"}},required:["file","duration","width","height","fps","audio"]}},
  group:"computer",activity:"filming",label:"Vérifier le MP4 exporté",
  run:async(a,c)=>{
    try{
      if(typeof a.file!=="string"||!a.file.startsWith("exports/")||!a.file.toLowerCase().endsWith(".mp4")||!supported.test(a.file))throw Error("Select a private exported MP4.");
      const observed=await inspect(c,a.file,{mode:"probe"});
      const review=exportMetadataReview(observed,{duration:a.duration,width:a.width,height:a.height,fps:a.fps,audio:a.audio});
      return {summary:review.metadataPassed?"Export metadata matches target":"Export metadata differs from target",content:JSON.stringify({file:a.file,observed,...review})};
    }catch(e){return {isError:true,content:e instanceof Error?e.message:"Export inspection failed."};}
  }
};

export const studioRankHighlightsTool: BuiltinTool={
 spec:{name:"video_studio_rank_highlights",description:"Rank candidate passages in an existing private video's saved timed captions. Uses lexical query overlap, density and sentence endings. Not an LLM semantic score, not proof of quality, does not change the project. Preview candidates before editing.",inputSchema:{type:"object",properties:{name:{type:"string"},query:{type:"string",maxLength:300},limit:{type:"integer",minimum:1,maximum:12},maxLength:{type:"number",minimum:3,maximum:60}},required:["name"]}},
 group:"pages",activity:"filming",label:"Repérer les passages intéressants",
 run:async(a,c)=>{try{
  const p=load(c,a.name);if("error" in p)throw Error(p.error);
  if(!p.story.captions?.length)throw Error("Read or transcribe the rush first; no timed captions available.");
  const length=Math.max(p.story.scenes.reduce((n,s)=>n+s.seconds,0),...(p.story.clips??[]).map(x=>x.start+(x.outPoint-x.inPoint)/(x.speed??1)));
  return {content:JSON.stringify({version:p.head,...rankHighlights(p.story.captions,length,a.query??"",a.limit??4,a.maxLength??20)})};
 }catch(e){return {isError:true,content:e instanceof Error?e.message:"Highlight ranking failed."};}}
};
export const studioLoudnessTool: BuiltinTool={
 spec:{name:"video_studio_measure_loudness",description:"Measure integrated LUFS, true peak dBTP and loudness range on a private audio/video interval up to 300 seconds using FFmpeg loudnorm. Propose a bounded master gain, not an automatic normalization or true-peak limiter. Existing platform renders provide loudness normalization.",inputSchema:{type:"object",properties:{file:fileSchema,start:{type:"number",minimum:0},length:{type:"number",minimum:.5,maximum:300},target:{type:"number",minimum:-24,maximum:-10},ceiling:{type:"number",minimum:-6,maximum:-.1}},required:["file"]}},
 group:"computer",activity:"filming",label:"Mesurer la sonie LUFS",
 run:async(a,c)=>{try{
  const start=a.start??0,length=a.length??60,target=a.target??-14,ceiling=a.ceiling??-1;
  if(!finite(start,0,86399)||!finite(length,.5,300)||!finite(target,-24,-10)||!finite(ceiling,-6,-.1))throw Error("Invalid loudness request.");
  const r=await inspect(c,a.file,{mode:"loudness",start,length});
  const i=r.integratedLufs,tp=r.truePeakDbtp;
  const gain=finite(i,-120,20)&&finite(tp,-120,20)?Math.min(6,ceiling-tp,target-i):null;
  const suggestedGainDb=gain!==null&&gain>=-24?Math.floor(gain*100)/100:null;
  return {content:JSON.stringify({file:a.file,report:r,targetLufs:target,ceilingDbtp:ceiling,suggestedGainDb,requiresRemeasurement:true,notes:"Gain is an estimate on this interval, not a measured normalized export. Silence or an excessive correction yields no suggestion."})};
 }catch(e){return {isError:true,content:e instanceof Error?e.message:"Loudness measurement failed."};}}
};
export const studioSaveSilenceReviewTool: BuiltinTool={
 spec:{name:"video_studio_prepare_cut_review",description:"Save measured silence proposals to the existing graphical Rough Cut panel of a single continuous private rush up to 60 seconds. Protect all available word timings (or captions), preserve source offsets. Creates a new version with proposals only; user selects and applies cuts in the editor.",inputSchema:{type:"object",properties:{name:{type:"string"},version:{type:"integer"},threshold:{type:"number",minimum:-65,maximum:-15},minimum:{type:"number",minimum:.2,maximum:5},padding:{type:"number",minimum:0,maximum:1}},required:["name","version"]}},
 group:"pages",activity:"filming",label:"Préparer la validation des coupes",
 run:async(a,c)=>{try{
  const p=load(c,a.name);if("error" in p)throw Error(p.error);
  if(a.version!==p.head)throw Error("Project version changed; read it again.");
  const source=roughSource(p.story);
  if(!source||source.duration>60||!source.audio)throw Error("Choose a single continuous rush with audio, up to 60 seconds.");
  const threshold=a.threshold??-40,minimum=a.minimum??.5,padding=a.padding??.15;
  if(!finite(threshold,-65,-15)||!finite(minimum,.2,5)||!finite(padding,0,1))throw Error("Invalid cut review parameters.");
  const base=source.visual.inPoint;
  const report=await inspect(c,source.visual.path,{mode:"silence",start:base,length:source.duration,threshold,minimum});
  if(!finite(report.analyzedSeconds,.5,60.001)||!Array.isArray(report.silences)||!finite(report.analyzedStart,base,base))throw Error("Invalid silence report.");
  const end=Math.min(base+source.duration,base+report.analyzedSeconds);
  if(end-base<source.duration-.05)throw Error("Audio coverage is shorter than the timeline.");
  const protect=(p.story.words?.length?p.story.words:p.story.captions??[]).map(w=>({start:Math.max(base,base+w.start),end:Math.min(end,base+w.end)})).filter(w=>w.end>w.start);
  // Merge nearby speech before passing the bounded interval contract.
  const combined:{start:number;end:number}[]=[];
  for(const w of protect){const prev=combined.at(-1);if(prev&&w.start<=prev.end+.12)prev.end=Math.max(prev.end,w.end);else combined.push({...w});}
  const quiet=report.silences.map(s=>({start:Math.max(base,s.start),end:Math.min(end,s.end)})).filter(s=>s.end>s.start);
  const review=reviewSilences({start:base,end},quiet,combined,padding);
  const round=(n:number)=>Math.round(n*1000)/1000;
  const rough:RoughReview={cuts:review.proposals.map(x=>({start:round(x.start-base),end:round(x.end-base),reason:"silence"})),highlights:p.story.roughCut?.highlights??[]};
  if(!validRoughReview(rough,source.duration))throw Error("Invalid graphical proposals.");
  const latest=load(c,a.name);if("error" in latest||latest.head!==p.head)throw Error("Project changed during analysis; nothing saved.");
  const checked=storyFor(c.bot.id,{...p.story,roughCut:rough});if(!checked)throw Error("Studio rejected the review.");
  c.signal.throwIfAborted();const saved=saveProject(p.name,checked,c);if(saved.isError)return saved;
  return {summary:"Cut proposals saved; no cuts applied",content:"Open the Rough Cut panel to review "+rough.cuts.length+" measured proposals. No source was changed. "+saved.content};
 }catch(e){return {isError:true,content:e instanceof Error?e.message:"Cut review failed."};}}
};
export const studioDecodeExportTool: BuiltinTool={
 spec:{name:"video_studio_decode_export",description:"Run FFmpeg full decode of the first video and optional first audio streams in a private MP4 export (up to 5 minutes, 4096 pixels per side). Report decoding success; still inspect picture, sound, and timing. Never overwrite or automatically repair the export.",inputSchema:{type:"object",properties:{file:{type:"string"}},required:["file"]}},
 group:"computer",activity:"filming",label:"Contrôler le décodage MP4",
 run:async(a,c)=>{try{
  if(typeof a.file!=="string"||!a.file.startsWith("exports/")||!a.file.toLowerCase().endsWith(".mp4")||!supported.test(a.file))throw Error("Choose an exported MP4.");
  const r=await inspect(c,a.file,{mode:"decode"});
  if(r.decodePassed!==true)throw Error("Decode not verified.");
  return {content:JSON.stringify({file:a.file,decodePassed:true,scope:"first-video-and-optional-first-audio",visualAndAudioInspectionRequired:true}),summary:"Full selected-stream decode succeeded"};
 }catch(e){return {isError:true,content:(e instanceof Error?e.message:"Decode failed.")+" Re-read the saved project, inspect source media and re-render a new version after a targeted correction; do not overwrite the original."};}}
};
