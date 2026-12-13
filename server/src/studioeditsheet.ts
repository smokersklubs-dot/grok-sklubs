import { clipLength } from "./studioclips.js";
import type { StudioStory } from "./videostudio.js";

// Seconds on the project timeline. Rush time is shown separately to avoid mistaking it for the cut position.
const stamp = (value: number) => Number(value.toFixed(3)) + " s";
const line = (value: string) => value.replace(/\s+/g, " ").trim();

export function editSheet(story: Pick<StudioStory, "scenes" | "clips">): string {
  let time = 0;
  const shots = story.scenes.map((scene, i) => {
    const start = time;
    time += scene.seconds;
    const source = scene.media ? line(scene.media) + " (source " + stamp(scene.mediaIn ?? 0) + ")" : "composition du Studio";
    return (i + 1) + ". " + stamp(start) + " → " + stamp(time) + " · " + source + (scene.text ? " · " + line(scene.text) : "");
  });
  const tracks = (story.clips ?? []).map(clip => {
    const kind = clip.kind === "audio" ? "Son" : "Image";
    return "- " + kind + " · " + line(clip.name || clip.path) + " · " + stamp(clip.start) + " → " + stamp(clip.start + clipLength(clip))
      + " · source " + stamp(clip.inPoint) + " → " + stamp(clip.outPoint);
  });
  return ["## Feuille de montage", ...shots, ...tracks].join("\n");
}
