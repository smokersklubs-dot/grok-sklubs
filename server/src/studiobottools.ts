/**
 * The bot's fine-grained control of an open studio timeline (F19): read the project, apply a list of operations as
 * one version (one undo step for the owner), look at a still of any frame, browse the catalogue of presets, effects
 * and transitions, and follow an export. Each change goes through the same validation as a save from the editor
 * (storyFor), never half-applied; a stale version is refused so that the bot reads again. The operations themselves
 * are in studioops.ts.
 */
import { randomUUID } from "node:crypto";
import { readFileSync, readSync, closeSync } from "node:fs";
import type { BuiltinTool, ToolContext } from "./agent/tools.js";
import { pageFiles, pageVersions } from "./pagefiles.js";
import { saveProject, storyFor, type StudioStory } from "./videostudio.js";
import { parseStudioCube, MAX_CUBE_BYTES } from "./studio-cube.js";
import { applyOps, describeStory, OpError, type StudioOp } from "./studioops.js";
import { motionPresets, presetCategories, gridPlaces } from "./studiomotionpresets.js";
import { resolveMotionVoiceStarts } from "./studio-motion-production.js";
import { compileMotionSequence } from "./studio-motion-sequence.js";
import { exportMotionPack, importMotionPack } from "./studio-motion-pack.js";
import { decodeMotionImport, exportMotionDocument, motionBriefPlacements, MAX_MOTION_DOCUMENT_BYTES } from "./studio-motion-document.js";
import { studioEffectRecipes } from "./studio-effect-recipes.js";
import { effectControls, studioEffectIds } from "./studioeffects.js";
import { studioTransitions } from "./studiopresets.js";
import { layerBackgrounds, layerEases, layerKinds, layerShapes, numericProps, colorProps, validLayers } from "./studiolayers.js";
import { validEffects } from "./studioeffects.js";
import { inspectStudioImage, compareStudioImages, combineStudioComposition } from "./studio-visual-inspect.js";
import { readStudioVisualAsset } from "./studio-visual-assets.js";
import { prepareStudioCutout, classifyStudioImage, estimateStudioDepth, detectStudioObjects, validStudioQueries, upscaleStudioImage } from "./studio-visual-cutout.js";
import { trimStudioCutout } from "./studio-visual-framing.js";
import { validClips, playable, clipLength } from "./studioclips.js";
import { platformSpecs } from "./studioplatforms.js";
import { studioCanvasSource } from "./studiocanvassource.js";
import { computerKind, workspaceOf, storeBytes, openLibraryFile } from "./computer.js";
import { linuxExec } from "./linux.js";
import { latestExport, exportStatus } from "./studioqueue.js";

const projectName = /^artifact-video-[a-f0-9-]{36}$/;
const template = (name: string) => readFileSync(new URL("../templates/moneyprinter/" + name, import.meta.url), "utf8");

export function load(c: ToolContext, name: unknown, version?: unknown): { name: string; story: StudioStory; head: number } | { error: string } {
  if (c.origin && c.origin !== "user" || c.bot.userId !== c.user.id) return { error: "The video project can only be changed at its owner’s request." };
  if (typeof name !== "string" || !projectName.test(name)) return { error: "Unknown video project: pass the artifact-video-… name." };
  const path = "artifacts/" + name + ".html", head = pageVersions.list(c.bot.id, path)[0];
  const source = version === undefined ? pageFiles.get(c.bot.id, path, "studio.json")
    : pageVersions.get(c.bot.id, path, Number(version))?.files.find(f => f.file === "studio.json")?.content;
  const story = source ? storyFor(c.bot.id, JSON.parse(source)) : null;
  if (!head || !story) return { error: "Unknown video project or version." };
  return { name, story, head: head.id };
}

/** Which part of a refused montage is wrong, in words the bot can act on. */
function whyInvalid(s: StudioStory): string {
  const total = Math.max(s.scenes.reduce((n, c) => n + c.seconds, 0), ...(s.clips ?? []).map(c => c.start + clipLength(c)));
  if (s.scenes.some(c => !(c.seconds >= 0.5 && c.seconds <= 60))) return "Each shot lasts 0.5 to 60 seconds.";
  if (total > 300.0005) return "A film lasts 5 minutes at most.";
  if (!validClips(s.clips)) return "A picture or sound layer is invalid (path from this bot's uploads/ or audio/ library, times inside the file, x/y/opacity 0–1, scale 0.02–1, speed 0.25–4).";
  if (!validLayers(s.layers, total, validEffects)) return "A motion layer is invalid (see video_studio_catalog for kinds and properties; positions and sizes are shares of the frame, colours #rrggbb or @1–@3, children inside their group, the film is not lengthened by a layer, keyframe times inside the layer and rising).";
  if (!validEffects(s.effects) || s.clips?.some(c => c.effects && !validEffects(c.effects))) return "An effect is invalid (amount 0–1, speed 0–3, colours #rrggbb, 6 effects per item at most).";
  return "A value is out of range (check media paths, shot styles and transitions).";
}

export const studioReadTool: BuiltinTool = {
  spec: {
    name: "video_studio_read",
    description: "Read a studio project (shots, layers, ids, times). item gives one item in detail. Optional asset path measures an image already used in this project locally (palette, brightness, contrast, alpha, dimensions); optional asset_reference compares a second attached image locally; optional asset_classify runs opt-in local ImageNet classification (candidate labels only); optional asset_depth returns a local coarse relative depth grid; optional asset_queries detects objects from 1–4 short English descriptions; optional asset_ocr explicitly runs existing local Tesseract if available; no external AI or project changes. Edit with video_studio_edit.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "The artifact-video-… project name." }, item: { type: "string" }, asset: {type:"string",description:"Exact image path already attached to this private project"}, asset_reference:{type:"string",description:"Second exact image path already attached to this private project; optional aligned pixel comparison"}, asset_classify:{type:"boolean",description:"Explicitly request local image classification, no remote fallback."}, asset_depth:{type:"boolean",description:"Explicitly request a local relative depth grid; no remote fallback."}, asset_queries:{type:"array",items:{type:"string"},minItems:1,maxItems:4,description:"Short English object descriptions for local zero-shot detection."}, asset_ocr:{type:"boolean",description:"Also read image text using existing local Tesseract. No remote fallback."} }, required: ["name"] },
  },
  group: "pages", activity: "filming", label: "Lire le montage", parallel: true,
  run: async (a, c) => {
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    if(a.asset_queries!==undefined&&(!validStudioQueries(a.asset_queries)||a.asset===undefined))return {isError:true,content:"Choose a project asset and one to four short object descriptions."};
    if(a.asset_queries!==undefined&&(process.env.STUDIO_LOCAL_VISION!=="1"||process.env.STUDIO_LOCAL_OBJECTS!=="1"||computerKind()!=="linux"))return {isError:true,content:"Local object detection is not enabled."};
    if(a.asset_depth!==undefined&&(typeof a.asset_depth!=="boolean"||a.asset===undefined))return {isError:true,content:"Choose a project asset for local depth."};
    if(a.asset_depth===true&&(process.env.STUDIO_LOCAL_VISION!=="1"||process.env.STUDIO_LOCAL_DEPTH!=="1"||computerKind()!=="linux"))return {isError:true,content:"Local depth runtime is not enabled."};
    if(a.asset_classify!==undefined&&(typeof a.asset_classify!=="boolean"||a.asset===undefined))return {isError:true,content:"Choose a project asset for local classification."};
    if(a.asset_classify===true&&(process.env.STUDIO_LOCAL_VISION!=="1"||computerKind()!=="linux"))return {isError:true,content:"Local vision runtime is not enabled."};
    if(a.asset_ocr!==undefined&&(typeof a.asset_ocr!=="boolean"||a.asset===undefined))return {isError:true,content:"Choose an asset for local OCR."};
    if(a.asset_reference!==undefined&&(typeof a.asset_reference!=="string"||a.asset===undefined))return {isError:true,content:"Choose a project asset and a reference image."};
    if(a.asset!==undefined){
      try{
        if(a.item!==undefined||typeof a.asset!=="string"||!/^uploads\/[^/\\\x00-\x1f]{1,180}\.(?:png|jpe?g|webp)$/i.test(a.asset))throw Error("Choose one supported project image.");
        const asset=a.asset;
        const readAsset=(asset:string)=>readStudioVisualAsset(c.bot.id,p.story,asset,c.signal);
        const bytes=readAsset(asset);
        const report=await inspectStudioImage(bytes,c.signal);
        const classification=a.asset_classify===true?await classifyStudioImage(c.bot.id,c.user.id,bytes,c.signal):undefined;
        const depth=a.asset_depth===true?await estimateStudioDepth(c.bot.id,c.user.id,bytes,c.signal):undefined;
        const objects=validStudioQueries(a.asset_queries)?await detectStudioObjects(c.bot.id,c.user.id,bytes,a.asset_queries,c.signal):undefined;
        const comparison=typeof a.asset_reference==="string"?{asset:a.asset_reference,...await compareStudioImages(bytes,readAsset(a.asset_reference),c.signal)}:undefined;
        let ocr: {status:string;text?:string}|undefined;
        if(a.asset_ocr===true){
          if(computerKind()!=="linux")ocr={status:"unavailable"};
          else{
            // Decode and cap resolution before OCR, using the existing Sharp dependency.
            const sharp=(await import("sharp")).default;
            const png=await sharp(bytes,{limitInputPixels:24_000_000,failOn:"error"}).rotate().resize({width:1600,height:1600,fit:"inside",withoutEnlargement:true}).png().toBuffer();
            c.signal.throwIfAborted();
            const {readLocalImageText}=await import("./agent/imageocr.js");
            const text=await readLocalImageText(c.bot.id,c.user.id,png.toString("base64"),c.signal);
            c.signal.throwIfAborted();
            ocr=text===null?{status:"unavailable"}:{status:"local-tesseract",text:text.slice(0,20000)};
          }
        }
        const semanticComposition=objects||depth?combineStudioComposition(report.composition,objects,depth):undefined;
        c.signal.throwIfAborted();
        const current=load(c,p.name);if("error" in current||current.head!==p.head)throw Error("Project changed during local analysis; request the analysis again.");
        return {content:JSON.stringify({asset,...report,...(semanticComposition?{semanticComposition}:{}),...(classification?{classification}:{}),...(depth?{depth}:{}),...(objects?{objects}:{}),...(comparison?{comparison}:{}),...(ocr?{ocr}:{} )}),summary:"Local image measurements"};
      }catch(e){return {isError:true,content:e instanceof Error?e.message:"Local analysis failed."};}
    }
    if (typeof a.item === "string") {
      const shot = /^shot-(\d+)$/.exec(a.item);
      const item = shot ? p.story.scenes[Number(shot[1]) - 1] : p.story.clips?.find(x => x.id === a.item) ?? p.story.layers?.find(x => x.id === a.item);
      return item ? { content: JSON.stringify(item) } : { isError: true, content: `Not found: ${a.item}.` };
    }
    return { content: JSON.stringify(describeStory(p.story, p.head)) };
  },
};

const opSchema = {
  type: "object",
  description: "One operation. op: add_layer {layer}, add_clip {clip}, add_shot {index?, text, seconds}, update {id, set}, delete {id}, duplicate {id, start?}, move {id, start | index for shots}, trim {id, start?, end? | seconds for shots}, split {id, at}, order {id, to: front|back|forward|backward}, layer_track {id, points:[{t,x,y}]} (replace x/y keyframes with measured layer-local frame-space points), keyframe {id, property, at, value, ease?}, delete_keyframe {id, property, at}, move_keyframe {id, property, at, to}, preset {preset, start, length?, place?, values?, backdrop?}, preset_update {id, values?, length?, place?}, break_apart {id}, effect_add {target: id|\"film\", effect, amount?, color?, color2?, speed?, file? (private .cube for grade-custom)}, effect_set {target, index, amount?...}, effect_remove {target, index}, effect_recipe {target, recipe, strength?, seed?, mode? (append or explicit replace)}, batch {ids? | kind?, match?, set}, captions {set: {look, ink, accent, place, perLine, upper, emoji}}, brand {colors: [3 colours]}, film {set: {title, look}}. Times are seconds of the film (at, start, end); set null to remove a property.",
  properties: { op: { type: "string" } },
  required: ["op"],
  additionalProperties: true,
};

export const studioEditTool: BuiltinTool = {
  spec: {
    name: "video_studio_edit",
    description: "Edit a studio project with operations applied as ONE undoable version. Read it first and pass its version; group all requested changes in one call. On a stale version read again and retry once. Tell the user in one plain sentence what changed.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        version: { type: "integer", description: "The version returned by video_studio_read (or by the previous edit)." },
        operations: { type: "array", minItems: 1, maxItems: 60, items: opSchema },
      },
      required: ["name", "version", "operations"],
    },
  },
  group: "pages", activity: "filming", label: "Modifier le montage",
  run: async (a, c) => {
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    if (a.version !== p.head) return { isError: true, content: `The timeline has changed (current version ${p.head}). Read it again with video_studio_read, then retry once; if it changes again, ask the user.` };
    let result: { story: StudioStory; done: string[] };
    try {
      if(!Array.isArray(a.operations)||a.operations.length>60)throw new OpError("Invalid operations.");
      const ops=a.operations.map((o:StudioOp)=>{
        if(o?.op!=="effect_add"||o.effect!=="grade-custom")return o;
        if(typeof o.file!=="string"||!/^uploads\/[^/\\\x00-\x1f]{1,180}\.cube$/i.test(o.file))throw new OpError("Choose a private uploaded .cube file.");
        const {fd,size}=openLibraryFile(c.bot.id,o.file);
        try{
          if(size<1||size>MAX_CUBE_BYTES)throw new OpError("LUT file exceeds limit.");
          const bytes=Buffer.alloc(size+1);let at=0;
          while(at<bytes.length){const n=readSync(fd,bytes,at,bytes.length-at,null);if(!n)break;at+=n;}
          if(at!==size)throw new OpError("LUT changed during read.");
          return {...o,lut:parseStudioCube(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,at)))};
        }finally{closeSync(fd);}
      });
      c.signal.throwIfAborted();result = applyOps(p.story, ops as StudioOp[], () => "b" + randomUUID().slice(0, 8));
    }
    catch (e) { return { isError: true, content: e instanceof OpError ? e.message : "The operations could not be applied. Nothing was changed." }; }
    const checked = storyFor(c.bot.id, result.story);
    if (!checked) return { isError: true, content: "The result was refused: " + whyInvalid(result.story) + " Nothing was changed." };
    const out = saveProject(p.name, checked, c);
    if (out.isError) return out;
    const head = pageVersions.list(c.bot.id, "artifacts/" + p.name + ".html")[0]?.id;
    return { summary: result.done.length === 1 ? result.done[0] : `${result.done.length} changes`, content: `Saved as version ${head}. ${result.done.join(" ")}` };
  },
};

export const studioCatalogTool: BuiltinTool = {
  spec: {
    name: "video_studio_catalog",
    description: "Catalogue for video_studio_edit: presets, effects, transitions, layer kinds, properties, easings. Name them to the user in plain words, never by id.",
    inputSchema: { type: "object", properties: { category: { type: "string", enum: [...presetCategories], description: "Only the presets of this category." } } },
  },
  group: "pages", activity: "filming", label: "Catalogue du studio", parallel: true,
  run: async a => ({ content: JSON.stringify({
    presets: motionPresets.filter(p => !a.category || p.category === a.category).map(p => ({ id: p.id, category: p.category, length: p.length, place: p.place,
      inputs: Object.fromEntries(Object.entries(p.inputs).map(([k, i]) => [k, i.kind === "number" ? `${i.kind} ${i.min}–${i.max} (default ${i.default})` : `${i.kind} (default ${JSON.stringify(i.default)})`])) })),
    places: gridPlaces, effects: studioEffectIds.map(id => ({ id, controls: effectControls[id], ...(id==="grade-custom"?{requiresPrivateCube:true}:{}) })), effectRecipes:studioEffectRecipes, transitions: studioTransitions,
    layers: { kinds: layerKinds, shapes: layerShapes, backgrounds: layerBackgrounds, animatable: [...numericProps, ...colorProps], eases: layerEases,
      notes: "x, y: anchor position (0–1 of the frame); w, h: box size (share of frame width / height); size: text height (share of frame height); colours #rrggbb or @1 @2 @3 (brand); progress 0–1 with reveal letters|words|rise|wipe; trim 0–1 draws an outline; children of a group use its clock (start relative to the group)." },
  }) }),
};

export const studioStillTool: BuiltinTool = {
  spec: {
    name: "video_studio_still",
    description: "One frame of a project as JPEG, to check your work.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, time: { type: "number", minimum: 0, description: "Seconds of the film." }, version: { type: "integer" } }, required: ["name", "time"] },
  },
  group: "computer", activity: "filming", label: "Image du montage",
  run: async (a, c) => {
    if (computerKind() !== "linux") return { isError: true, content: "Stills need the bot's Linux computer." };
    const p = load(c, a.name, a.version);
    if ("error" in p) return { isError: true, content: p.error };
    const story = playable(p.story), total = Math.max(story.scenes.reduce((n, s) => n + s.seconds, 0), ...(story.clips ?? []).map(x => x.start + clipLength(x)));
    const time = Math.max(0, Math.min(total - 1 / 30, Number(a.time) || 0));
    const spec = story.platform ? platformSpecs[story.platform] : null;
    // A still at a reduced size: enough to judge the frame, and quick to send.
    const [width, height] = spec ? [spec.width / 2, spec.height / 2] : story.aspect === "wide" ? [960, 540] : story.aspect === "square" ? [720, 720] : [540, 960];
    const input = JSON.stringify({ bot: c.bot.id, story, time, width, height, javascript: studioCanvasSource(), "frames.py": template("frames.py"), "render.py": template("render.py") });
    const out = await linuxExec(c.bot.id, c.bot.userId, workspaceOf(c.bot.id), ["python3", "-I", "-B", "-c", template("still.py")], 120,
      { input, binary: true, maxBytes: 8_000_000, signal: c.signal });
    const data = Buffer.isBuffer(out.raw) ? out.raw : Buffer.alloc(0);
    if (out.code !== 0 || data.length < 100) return { isError: true, content: "The still could not be drawn. Check the project's media, then retry." };
    return { summary: `Image à ${time.toFixed(1)} s`, content: [{ type: "text", text: `Frame at ${time.toFixed(2)} s of version ${a.version ?? p.head}.` }, { type: "image", mediaType: "image/jpeg", data: data.toString("base64") }] };
  },
};

export const studioRenderStatusTool: BuiltinTool = {
  spec: {
    name: "video_studio_render_status",
    description: "Status of an MP4 export: queued, rendering, ready or failed.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, version: { type: "integer" } }, required: ["name"] },
  },
  group: "pages", activity: "filming", label: "Suivre l’export", parallel: true,
  run: async (a, c) => {
    const p = load(c, a.name, a.version);
    if ("error" in p) return { isError: true, content: p.error };
    const job = latestExport(c.bot, p.name, typeof a.version === "number" ? a.version : p.head, c.thread ?? 0);
    if (!job) return { content: "No export of this version yet. Start one with video_studio_render." };
    const st = exportStatus(job);
    return { content: JSON.stringify({ state: st.state, file: st.file?.path, error: st.error }) };
  },
};

export const studioMotionSequenceTool: BuiltinTool = {
 spec:{
  name:"video_studio_compose_motion",
  description:"Build 1–20 editable animated graphic compositions in an existing private video project. Read the current project and catalogue first. Supply explicit timeline starts or zero-based wordIndex from existing speech timings, lengths and approved text/data. Supports overlapping or consecutive presets, safe margins and brand colours. Saves all new groups atomically as one version; preserves existing layers and source media. No arbitrary HTML/JS, no external generation, no automatic publication. Inspect frames and render separately.",
  inputSchema:{type:"object",properties:{
    name:{type:"string"},version:{type:"integer"},
    compositions:{type:"array",minItems:1,maxItems:20,items:{type:"object",additionalProperties:false,properties:{
      preset:{type:"string"},start:{type:"number",minimum:0},wordIndex:{type:"integer",minimum:0,description:"Existing transcript word index, instead of start."},length:{type:"number",minimum:.3,maximum:60},
      place:{type:"string",enum:[...gridPlaces]},backdrop:{type:"boolean"},seed:{type:"integer",minimum:0,maximum:99999},
      values:{type:"object",description:"Editable values from video_studio_catalog for this preset."}
    },required:["preset"]}}
  },required:["name","version","compositions"]}
 },
 group:"pages",activity:"filming",label:"Composer les animations",
 run:async(a,c)=>{
  try{
   const p=load(c,a.name);if("error" in p)throw Error(p.error);
   if(a.version!==p.head)throw Error("The project version changed. Read the current version first.");
   const duration=Math.max(p.story.scenes.reduce((n,s)=>n+s.seconds,0),...(p.story.clips??[]).map(x=>x.start+clipLength(x)));
   const result=compileMotionSequence(resolveMotionVoiceStarts(a.compositions,p.story.words,duration),duration,p.story.layers??[],()=>"cs03-"+randomUUID().replace(/-/g,"").slice(0,20),p.story.platform);
   const checked=storyFor(c.bot.id,{...p.story,layers:result.layers});if(!checked)throw Error("Studio rejected the composition. Nothing was saved.");
   c.signal.throwIfAborted();const out=saveProject(p.name,checked,c);if(out.isError)return out;
   const version=pageVersions.list(c.bot.id,"artifacts/"+p.name+".html")[0]?.id;
   return {summary:result.groups.length+" animated compositions",content:JSON.stringify({version,groups:result.groups,layerCount:result.layers.length,notes:"Editable native groups saved. Inspect actual frames and export separately."})};
  }catch(e){return {isError:true,content:e instanceof Error?e.message:"Motion composition failed."};}
 }
};

const motionPackPath=/^(?:exports|uploads)\/(?:[^/\\\x00-\x1f]{1,180}\.motion\.(?:json|md)|MOTION(?:_DESIGN)?\.md)$/i;
const projectDuration=(s:StudioStory)=>Math.max(s.scenes.reduce((n,x)=>n+x.seconds,0),...(s.clips??[]).map(x=>x.start+clipLength(x)));
export const studioExportMotionPackTool: BuiltinTool={
 spec:{name:"video_studio_export_motion_pack",description:"Export selected top-level native graphics or all native graphic layers from a private project to a reusable .motion.json file or Motion.md document with an explicit native extension in the same bot library. Includes editable keyframes and relative timing; no media, external scripts, fonts or brand assets. Destination project brand tokens resolve against its own brand. Use file_send if the owner requests the file.",inputSchema:{type:"object",properties:{name:{type:"string"},version:{type:"integer"},roots:{type:"array",maxItems:120,items:{type:"string"}},format:{type:"string",enum:["json","markdown"]}},required:["name","version"]}},
 group:"pages",activity:"filming",label:"Exporter les graphismes animés",
 run:async(a,c)=>{try{
  const p=load(c,a.name);if("error" in p)throw Error(p.error);
  if(a.version!==p.head)throw Error("Read the current version first.");
  const pack=exportMotionPack(p.story.layers??[],projectDuration(p.story),a.roots);
  c.signal.throwIfAborted();
  if(a.format!==undefined&&a.format!=="json"&&a.format!=="markdown")throw Error("Unsupported motion export format");
  const markdown=a.format==="markdown";
  const file=storeBytes(c.bot.id,"exports","motion-"+randomUUID()+(markdown?".motion.md":".motion.json"),Buffer.from(markdown?exportMotionDocument(pack):JSON.stringify(pack)));
  return {summary:"Editable motion pack saved",content:JSON.stringify({file:file.path,duration:pack.duration,layers:pack.layers.length,format:pack.format})};
 }catch(e){return {isError:true,content:e instanceof Error?e.message:"Motion pack export failed."};}}
};
export const studioImportMotionPackTool: BuiltinTool={
 spec:{name:"video_studio_import_motion_pack",description:"Import an existing private .motion.json native SKLUBOT pack from uploads/ or exports/ at an explicit timeline start. Validates data-only schema, remaps layer/group/mask IDs, preserves original layers and saves as one undoable version. Also accepts a Motion.md document with the explicit SKLUBOT native extension. For OpenMotion-style Markdown time tables, provide shotMappings (one native preset and approved values per timed row); arbitrary prose requires reconstruction. Never executes foreign code.",inputSchema:{type:"object",properties:{name:{type:"string"},version:{type:"integer"},file:{type:"string"},start:{type:"number",minimum:0},shotMappings:{type:"array",minItems:1,maxItems:20,items:{type:"object",additionalProperties:false,properties:{preset:{type:"string"},values:{type:"object"},place:{type:"string",enum:[...gridPlaces]},backdrop:{type:"boolean"},seed:{type:"integer"}},required:["preset"]}}},required:["name","version","file","start"]}},
 group:"pages",activity:"filming",label:"Importer des graphismes animés",
 run:async(a,c)=>{try{
  const p=load(c,a.name);if("error" in p)throw Error(p.error);
  if(a.version!==p.head)throw Error("Read the current version first.");
  if(typeof a.file!=="string"||!motionPackPath.test(a.file))throw Error("Select a native motion pack or supported Motion.md document in this bot\'s library.");
  const {fd,size}=openLibraryFile(c.bot.id,a.file);
  let bytes:Buffer;
  try{
   if(size<1||size>MAX_MOTION_DOCUMENT_BYTES)throw Error("Invalid motion pack size");
   bytes=Buffer.alloc(MAX_MOTION_DOCUMENT_BYTES+1);let at=0;
   while(at<bytes.length){const n=readSync(fd,bytes,at,bytes.length-at,null);if(!n)break;at+=n;}
   if(at>MAX_MOTION_DOCUMENT_BYTES)throw Error("Motion pack too large");
   bytes=bytes.subarray(0,at);
  }finally{closeSync(fd);}
  const makeId=()=>"pack-"+randomUUID().replace(/-/g,"").slice(0,20);
  const duration=projectDuration(p.story);
  const result=(()=>{
   if(a.shotMappings===undefined)return importMotionPack(decodeMotionImport(a.file as string,bytes),duration,p.story.layers??[],a.start,makeId);
   if(!/\.md$/i.test(a.file as string)||typeof a.start!=="number")throw Error("Shot mappings require a Markdown brief and explicit start.");
   const placements=motionBriefPlacements(new TextDecoder("utf-8",{fatal:true}).decode(bytes),a.shotMappings,a.start);
   const built=compileMotionSequence(placements,duration,p.story.layers??[],makeId,p.story.platform);
   return {layers:built.layers,roots:built.groups.map(g=>g.id),imported:built.layers.length-(p.story.layers?.length??0)};
  })();
  const checked=storyFor(c.bot.id,{...p.story,layers:result.layers});if(!checked)throw Error("Studio rejected the import. Nothing was saved.");
  c.signal.throwIfAborted();const out=saveProject(p.name,checked,c);if(out.isError)return out;
  return {summary:"Editable motion pack imported",content:JSON.stringify({version:pageVersions.list(c.bot.id,"artifacts/"+p.name+".html")[0]?.id,imported:result.imported,roots:result.roots})};
 }catch(e){return {isError:true,content:e instanceof Error?e.message:"Motion pack import failed."};}}
};
export const studioBotTools: BuiltinTool[] = [studioReadTool, studioEditTool, studioCatalogTool, studioMotionSequenceTool, studioExportMotionPackTool, studioImportMotionPackTool];
/** Local segmentation is opt-in and does not change the project or call remote providers. */
export const studioCutoutTool: BuiltinTool={
 spec:{name:"video_studio_prepare_cutout",description:"Create a new transparent PNG from an attached project image using the provisioned local U2NetP model. Requires explicit owner request, current project version, and enabled local vision runtime. Optional trim_margin_percent crops only transparent borders with 0–20% padding, retaining every nonzero-alpha pixel. No remote fallback; original and timeline remain unchanged. Review output, then attach it through the existing edit workflow if approved.",
 inputSchema:{type:"object",properties:{name:{type:"string"},version:{type:"integer"},asset:{type:"string"},trim_margin_percent:{type:"number",minimum:0,maximum:20}},required:["name","version","asset"]}},
 group:"pages",activity:"filming",label:"Détourer une image localement",
 run:async(a,c)=>{try{
  const p=load(c,a.name);if("error" in p)throw Error(p.error);
  if(p.head!==a.version)throw Error("Read the current project version first.");
  if(process.env.STUDIO_LOCAL_VISION!=="1"||computerKind()!=="linux")throw Error("Local vision runtime is not enabled.");
  if(a.trim_margin_percent!==undefined&&(typeof a.trim_margin_percent!=="number"||!Number.isFinite(a.trim_margin_percent)||a.trim_margin_percent<0||a.trim_margin_percent>20))throw Error("Invalid trim margin.");
  const bytes=readStudioVisualAsset(c.bot.id,p.story,a.asset,c.signal);
  const output=await prepareStudioCutout(c.bot.id,c.user.id,bytes,c.signal);
  const trimmed=typeof a.trim_margin_percent==="number"?await trimStudioCutout(output,a.trim_margin_percent,c.signal):undefined;
  c.signal.throwIfAborted();
  const current=load(c,p.name);if("error" in current||current.head!==p.head)throw Error("Project changed; request the cutout again.");
  const file=storeBytes(c.bot.id,"uploads","cutout-"+randomUUID()+".png",trimmed?.bytes??output);
  return {summary:"Local transparent image saved",content:JSON.stringify({file:file.path,model:"u2netp",source:a.asset,version:p.head,...(trimmed?{crop:trimmed.crop,originalSize:trimmed.source}:{}),notes:"Review the foreground mask. No project change or remote inference."})};
 }catch(e){return {isError:true,content:e instanceof Error?e.message:"Local cutout failed."};}}
};
export const studioUpscaleTool: BuiltinTool={
 spec:{name:"video_studio_upscale",description:"Create a separate local x4 AI PNG from an attached project image up to 512px per axis, explicit owner request and current version. Original and timeline unchanged. No remote fallback.",inputSchema:{type:"object",properties:{name:{type:"string"},version:{type:"integer"},asset:{type:"string"}},required:["name","version","asset"]}},
 group:"pages",activity:"filming",label:"Agrandir une image localement",
 run:async(a,c)=>{try{
  if((c.origin&&c.origin!=="user")||c.bot.userId!==c.user.id)throw Error("Owner request required.");
  const p=load(c,a.name);if("error" in p)throw Error(p.error);
  if(p.head!==a.version)throw Error("Read the current project version first.");
  if(process.env.STUDIO_LOCAL_VISION!=="1"||process.env.STUDIO_LOCAL_UPSCALE!=="1"||computerKind()!=="linux")throw Error("Local upscale is not enabled.");
  const bytes=readStudioVisualAsset(c.bot.id,p.story,a.asset,c.signal);
  const output=await upscaleStudioImage(c.bot.id,c.user.id,bytes,c.signal);
  c.signal.throwIfAborted();
  const current=load(c,p.name);if("error" in current||current.head!==p.head)throw Error("Project changed; request the upscale again.");
  const file=storeBytes(c.bot.id,"uploads","upscale-"+randomUUID()+".png",output);
  return {summary:"Local x4 image saved",content:JSON.stringify({file:file.path,model:"realesr-general-x4v3",scale:4,source:a.asset,version:p.head,notes:"Review generated details and transparency edges before attaching. Original and timeline unchanged."})};
 }catch(e){return {isError:true,content:e instanceof Error?e.message:"Local upscale failed."};}}
};
export const studioLinuxTools: BuiltinTool[] = [studioCutoutTool, studioUpscaleTool, studioStillTool, studioRenderStatusTool];
