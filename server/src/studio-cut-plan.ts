/** CS02: build an editable, non-destructive montage from source-time intervals. */
export type RushRange = { start: number; end: number };
export type RushInfo = { duration: number; hasAudio: boolean };
export const MAX_RANGES = 24;
const finite = (n: unknown, min: number, max: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
export const videoPath = /^uploads\/[^/\\\x00-\x1f]{1,180}\.(?:mp4|mov|webm)$/i;

export function buildRushPlan(file: string, info: RushInfo, input: unknown, volume = 1, cutFade = 0) {
  if (!videoPath.test(file) || !finite(info.duration, .5, 86400) || typeof info.hasAudio !== "boolean" || !finite(volume, 0, 1) || !finite(cutFade,0,.25)) throw new TypeError("Invalid source, volume or cut fade");
  if (!Array.isArray(input) || !input.length || input.length > MAX_RANGES) throw new TypeError("Choose 1 to 24 passages");
  let at = 0;
  const scenes: { text: string; media: string; seconds: number; style: "capture" }[] = [];
  const clips: { id: string; kind: "visual" | "audio"; name: string; path: string; start: number; inPoint: number; outPoint: number; scale?: number; fit?: "contain"; volume?: number; fadeIn?:number; fadeOut?:number }[] = [];
  for (const [i, range] of input.entries()) {
    if (!range || !finite(range.start, 0, info.duration) || !finite(range.end, 0, info.duration)) throw new TypeError("Passage outside source");
    const seconds = range.end - range.start;
    if (seconds < .5 || seconds > 60 || at + seconds > 300) throw new TypeError("Passages must be 0.5–60 seconds; montage at most 300 seconds");
    const common = { name: `Passage ${i+1}`, path: file, start: at, inPoint: range.start, outPoint: range.end };
    scenes.push({ text: "", media: "", seconds, style: "capture" });
    clips.push({ ...common, id: `cut-${i+1}-video`, kind: "visual", scale: 1, fit: "contain" });
    if (info.hasAudio) clips.push({ ...common, id: `cut-${i+1}-audio`, kind: "audio", volume, ...(cutFade>0?{fadeIn:cutFade,fadeOut:cutFade}:{}) });
    at += seconds;
  }
  return { scenes, clips, duration: at };
}

/** Multiple files, one chronological timeline. No media is copied or changed. */
export function buildMultiRushPlan(sources: ReadonlyMap<string, RushInfo>, input: unknown, cutFade=0) {
  if (!Array.isArray(input) || !input.length || input.length > MAX_RANGES || sources.size > 8) throw new TypeError("Choose 1 to 24 passages from up to 8 videos");
  const scenes: ReturnType<typeof buildRushPlan>["scenes"] = [];
  const clips: ReturnType<typeof buildRushPlan>["clips"] = [];
  let duration=0;
  for (const [i,r] of input.entries()) {
    if (!r || typeof r.file!=="string" || !videoPath.test(r.file)) throw new TypeError("Invalid media reference");
    const info=sources.get(r.file);
    if (!info) throw new TypeError("Source not inspected");
    const part=buildRushPlan(r.file,info,[{start:r.start,end:r.end}],r.volume===undefined?1:r.volume,cutFade);
    if(duration+part.duration>300)throw new TypeError("Montage at most 300 seconds");
    scenes.push(...part.scenes);
    clips.push(...part.clips.map(c=>({...c,id:"cut-"+(i+1)+"-"+(c.kind==="visual"?"video":"audio"),name:"Passage "+(i+1),start:duration})));
    duration+=part.duration;
  }
  return {scenes,clips,duration};
}
