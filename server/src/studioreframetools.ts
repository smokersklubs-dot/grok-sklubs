/**
 * F4 — follow the subject when a rush is shown in another format. The analysis runs on the bot's Linux desktop
 * (templates/moneyprinter/reframe.py: FFmpeg + NumPy, no model), then studioreframe.ts makes the calm camera path.
 *
 *  - POST /bots/:id/video-studio/reframe (owner only): analyses a passage of one of the bot's uploaded videos and
 *    returns the track (`split: true`: two people, two stacked crops); the editor puts it on the shot as an ordinary change (undo, save, same checks as any save).
 *  - video_studio_reframe (bot tool, asked by the owner): the same on a shot of a project, saved as one version.
 */
import { closeSync, readFileSync } from "node:fs";
import type { Hono } from "hono";
import type { BuiltinTool } from "./agent/tools.js";
import { bots } from "./store.js";
import { computerKind, openLibraryFile, workspaceOf } from "./computer.js";
import { linuxExec } from "./linux.js";
import { pageVersions } from "./pagefiles.js";
import { saveProject, storyFor, type StudioStory } from "./videostudio.js";
import { load } from "./studiobottools.js";
import { bakeFixedMaskTrack, bakeSimilarityMaskTrack } from "./studio-layer-track.js";
import { platformSpecs } from "./studioplatforms.js";
import { cropOf, studioTrackModes, trackPath, type StudioTrack, type StudioTrackMode } from "./studioreframe.js";

const python = "/opt/sklubot/audio-tools/bin/python";
const script = readFileSync(new URL("../templates/moneyprinter/reframe.py", import.meta.url), "utf8");
type TrackingRegion={x:number;y:number;w:number;h:number};
function validRegion(v:unknown):v is TrackingRegion {
 if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).sort().join(",")!=="h,w,x,y")return false;
 const {x,y,w,h}=v as TrackingRegion;
 return [x,y,w,h].every(Number.isFinite)&&x>=0&&y>=0&&w>=.04&&h>=.04&&w<=.65&&h<=.65&&x+w<=1.000001&&y+h<=1.000001;
}
const rush = /^uploads\/([^/\\\x00-\x1f]{1,180}\.(?:mp4|mov|webm))$/i;

/** Width / height of the film: its platform preset, or its format. */
export function filmRatio(story: Pick<StudioStory, "aspect" | "platform">): number {
  const spec = story.platform ? platformSpecs[story.platform] : undefined;
  if (spec) return spec.width / spec.height;
  return story.aspect === "vertical" ? 9 / 16 : story.aspect === "square" ? 1 : 16 / 9;
}

/** Analyse `length` seconds of the rush from `start` and make its track (or a reason in French). */
export async function analyseRush(botId: string, userId: string, media: string, start: number, length: number, ratio: number,
  mode: StudioTrackMode, fallback: { x: number; y: number } | undefined, signal?: AbortSignal, split = false, roi?: TrackingRegion, similarity = false): Promise<(StudioTrack & {transforms?:number[][]}) | { error: string }> {
  if (computerKind() !== "linux") return { error: "Le suivi du visage a besoin du bureau Linux du bot." };
  if(roi!==undefined&&(!validRegion(roi)||split))return {error:"Choisis une zone de suivi valide, sans écran partagé."};
  if(similarity&&(!roi||split||length>10))return {error:"Similarity tracking needs a selected region and a shot of at most 10 seconds."};
  const match = rush.exec(media);
  if (!match || !Number.isFinite(start) || start < 0 || start >= 86_400 || !Number.isFinite(length) || length < 0.5 || length > 60 ||
    !Number.isFinite(ratio) || ratio < 0.3 || ratio > 3.5) return { error: "Choisis un plan vidéo de ce bot (60 secondes au plus)." };
  try { closeSync(openLibraryFile(botId, media).fd); } catch { return { error: "Cette vidéo est introuvable dans la bibliothèque du bot." }; }
  const result = await linuxExec(botId, userId, workspaceOf(botId), [python, "-I", "-B", "-c", script], 140, {
    input: JSON.stringify({ bot: botId, folder: "uploads", filename: match[1], start, length, ...(split ? { two: true } : {}), ...(roi ? {roi} : {}), ...(similarity ? {similarity:true} : {}) }), signal, maxBytes: 131_072,
  });
  if (result.code !== 0) return { error: /numpy|audio-tools/.test(result.stderr) ? "Le moteur d’analyse est indisponible sur ce bureau Linux." : "Le studio n’a pas pu lire les images de ce passage." };
  const report = JSON.parse(result.stdout) as { aspect: number; seen: [number, number, number][]; second?: [number, number, number][]; transforms?:number[][] };
  // Split view: each person fills half of the film's height, so the crop is made for a frame twice as wide.
  const crop = cropOf(report.aspect, 1, split ? ratio * 2 : ratio, 1);
  const seen = report.seen.slice(0, 1200);
  const track: StudioTrack = { of: media, mode, crop, seen, path: trackPath(seen, undefined, mode, crop, fallback) };
  if(similarity){if(!Array.isArray(report.transforms)||report.transforms.length!==seen.length)return {error:"Invalid similarity report."};return {...track,transforms:report.transforms};}
  if (!split) return track;
  const second = (report.second ?? []).slice(0, 1200);
  if (second.filter(s => s[1] >= 0).length < Math.max(2, second.length * 0.2))
    return { error: "Une seule personne a été trouvée : l’écran partagé a besoin de deux personnes à l’image." };
  return { ...track, split: { seen: second, path: trackPath(second, undefined, mode, crop, fallback) } };
}

export const studioReframeTool: BuiltinTool = {
  spec: {
    name: "video_studio_reframe",
    description: "Keep the person or explicitly selected textured object in frame when a shot is shown in another format (e.g. 16:9 rush in 9:16); analysed on the Linux desktop. Use when asked to reframe or follow the face. Saves one version.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        version: { type: "integer", description: "The version returned by video_studio_read." },
        shot: { type: "integer", minimum: 1, description: "Shot number (1 = first)." },
        mode: { type: "string", enum: [...studioTrackModes], description: "auto (default: glide for small moves, cut for big jumps), glide, or cut." },
        remove: { type: "boolean", description: "Stop following (the shot goes back to its fixed framing)." },
        split: { type: "boolean", description: "Two people: two stacked crops, one per person." },
        similarity:{type:"boolean",description:"Opt in to bounded rotation and uniform scale tracking for an existing mask, fixed shot up to 10 seconds."},
        maskLayer: {type:"string",description:"Optional ID of an existing root shape used as a mask. With roi, bake measured positions into native mask keyframes on a fixed full-bleed shot (explicit focus, no transition/camera/follow). Does not change the camera. Refuses lost, cropped-out or incomplete tracks."},
        roi: {type:"object",additionalProperties:false,properties:{x:{type:"number"},y:{type:"number"},w:{type:"number"},h:{type:"number"}},required:["x","y","w","h"],description:"Object rectangle in normalized first source frame; fixed-size appearance matching, not identity or semantic detection. Not with split."},
      },
      required: ["name", "version", "shot"],
    },
  },
  group: "pages", activity: "filming", label: "Suivre le visage",
  run: async (a, c) => {
    if ((c.origin && c.origin !== "user") || c.bot.userId !== c.user.id)
      return { isError: true, content: "Le suivi doit être demandé par le propriétaire du bot." };
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    if (a.version !== p.head) return { isError: true, content: `The timeline has changed (current version ${p.head}). Read it again with video_studio_read, then retry once.` };
    const index = Number(a.shot) - 1, scene = p.story.scenes[index];
    if (!scene) return { isError: true, content: `There is no shot ${a.shot}.` };
    const mode = studioTrackModes.find(m => m === a.mode) ?? "auto";
    if(a.roi!==undefined&&(!validRegion(a.roi)||a.split===true||a.remove===true))return {isError:true,content:"Invalid object tracking region or conflicting mode."};
    if(a.similarity!==undefined&&typeof a.similarity!=="boolean")return {isError:true,content:"Invalid similarity option."};
    const maskId=a.maskLayer;
    if(a.similarity===true&&maskId===undefined)return {isError:true,content:"Similarity tracking requires an existing mask."};
    const mask=maskId===undefined?undefined:p.story.layers?.find(layer=>layer.id===maskId);
    if(maskId!==undefined){
      const shotStart=p.story.scenes.slice(0,index).reduce((sum,s)=>sum+s.seconds,0);
      if(typeof maskId!=="string"||!mask||!p.story.layers?.some(layer=>layer.mask===maskId&&layer.kind!=="adjust")||
        !validRegion(a.roi)||a.remove===true||a.split===true||!scene.focus||scene.track||scene.camera||scene.technique||
        scene.transition||p.story.scenes[index+1]?.transition||p.story.motion||
        mask.parent||mask.kind!=="shape"||mask.off||Math.abs(mask.start-shotStart)>.001||Math.abs(mask.length-scene.seconds)>.001)
        return {isError:true,content:"Choose an existing active root shape mask covering exactly a fixed full-bleed shot with explicit focus, no camera motion or adjacent transition, and a valid ROI."};
    }
    let track: (StudioTrack & {transforms?:number[][]}) | undefined;
    if (!a.remove) {
      if (!rush.test(scene.media)) return { isError: true, content: `Shot ${a.shot} has no video rush to follow.` };
      const made = await analyseRush(c.bot.id, c.user.id, scene.media, scene.mediaIn ?? 0, scene.seconds, filmRatio(p.story), mode, scene.focus, c.signal, a.split === true, a.roi as TrackingRegion|undefined,a.similarity===true);
      if ("error" in made) return { isError: true, content: made.error };
      track = made;
    }
    c.signal.throwIfAborted();
    const current=load(c,p.name);if("error" in current||current.head!==p.head)return {isError:true,content:"The timeline changed during analysis; nothing was saved."};
    if(mask&&track&&scene.focus){
      let keys;
      try{keys=a.similarity===true?bakeSimilarityMaskTrack(mask,track.transforms??[],track.crop,scene.focus,scene.mediaIn??0):bakeFixedMaskTrack(mask,track.seen,track.crop,scene.focus,scene.mediaIn??0); }
      catch(e){return {isError:true,content:e instanceof Error?e.message:"Mask tracking failed; nothing was saved."};}
      const layers=p.story.layers!.map(layer=>layer.id===mask.id?{...layer,keys}:layer);
      const checked=storyFor(c.bot.id,{...p.story,layers});
      if(!checked)return {isError:true,content:"Mask edit refused; nothing was changed."};
      const out=saveProject(p.name,checked,c);
      if(out.isError)return out;
      const head=pageVersions.list(c.bot.id,"artifacts/"+p.name+".html")[0]?.id;
      return {summary:"Masque animé",content:`Saved as version ${head}. Mask ${mask.id}: ${track.seen.length} measured positions baked into native keyframes. Camera unchanged. ${a.similarity===true?"Bounded similarity tracking.":"Fixed-size appearance tracking only."}`};
    }
    const scenes = p.story.scenes.map((s, i) => {
      if (i !== index) return s;
      const { track: _old, ...rest } = s;
      return track ? { ...rest, track } : rest;
    });
    const checked = storyFor(c.bot.id, { ...p.story, scenes });
    if (!checked) return { isError: true, content: "The result was refused. Nothing was changed." };
    const out = saveProject(p.name, checked, c);
    if (out.isError) return out;
    const head = pageVersions.list(c.bot.id, "artifacts/" + p.name + ".html")[0]?.id;
    if (!track) return { summary: "Suivi retiré", content: `Saved as version ${head}. Shot ${a.shot} keeps a fixed framing.` };
    const found = track.seen.filter(s => s[1] >= 0).length, moves = checked.scenes[index].track?.path.length ?? 1;
    return {
      summary: "Cadre qui suit le sujet",
      content: `Saved as version ${head}. Shot ${a.shot}: subject found on ${found} of ${track.seen.length} analysed frames; ${moves - 1} camera move(s).` +
        (found ? "" : " Nobody was found: the shot keeps its fixed focus point."),
    };
  },
};

export function registerStudioReframe(api: Hono<any>) {
  api.post("/bots/:id/video-studio/reframe", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.json({ error: "Bot introuvable." }, 404);
    const b = await c.req.json().catch(() => null);
    const focus = b?.focus && typeof b.focus.x === "number" && typeof b.focus.y === "number" &&
      b.focus.x >= 0 && b.focus.x <= 1 && b.focus.y >= 0 && b.focus.y <= 1 ? { x: b.focus.x, y: b.focus.y } : undefined;
    if (!b || typeof b.media !== "string" || typeof b.start !== "number" || typeof b.length !== "number" || typeof b.ratio !== "number" ||
      (b.mode !== undefined && !studioTrackModes.includes(b.mode)) || (b.split !== undefined && typeof b.split !== "boolean")) return c.json({ error: "Demande invalide." }, 400);
    if(b.similarity!==undefined&&(typeof b.similarity!=="boolean"||b.similarity===true&&(!b.roi||b.split===true)))return c.json({error:"Option de suivi invalide."},400);
    if(b.roi!==undefined&&(!validRegion(b.roi)||b.split===true))return c.json({error:"Zone de suivi invalide."},400);
    const made = await analyseRush(bot.id, user.id, b.media, b.start, b.length, b.ratio, b.mode ?? "auto", focus, c.req.raw.signal, b.split === true,b.roi,b.similarity===true);
    if ("error" in made) return c.json({ error: made.error }, 400);
    return c.json({ track: made });
  });
}
