/**
 * F9: the bot proposes the shot list of stock cutaways from the transcript (video_studio_cutaways). Each entry is a
 * moment that is actually said (checked against the word timings: the words shown with it come from the transcript,
 * not from the bot) and a visual description to search with. The owner then picks the footage in the studio (Film →
 * « Images d'illustration »): only the chosen clip is downloaded, with its credits. Saved as one version.
 */
import type { BuiltinTool } from "./agent/tools.js";
import { pageVersions } from "./pagefiles.js";
import { saveProject, storyFor } from "./videostudio.js";
import { load } from "./studiobottools.js";
import { clipLength } from "./studioclips.js";
import { CUTAWAY_DEFAULT, MAX_CUTAWAYS, saidBetween, shotList } from "./studiocutaways.js";

export const studioCutawaysTool: BuiltinTool = {
  spec: {
    name: "video_studio_cutaways",
    description: "Propose stock cutaways over speech: per moment actually said, its start (s), length 1.5–5 s and a VISUAL search description (what to show, not the words; no stock as the creator's own). The owner picks footage in the studio.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        version: { type: "integer" },
        shots: {
          type: "array", maxItems: MAX_CUTAWAYS,
          items: { type: "object", properties: { at: { type: "number" }, seconds: { type: "number" }, visual: { type: "string" } }, required: ["at", "visual"] },
        },
      },
      required: ["name", "version", "shots"],
    },
  },
  group: "pages", activity: "filming", label: "Plans de coupe",
  run: async (a, c) => {
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    if (a.version !== p.head) return { isError: true, content: `The project has changed (current version ${p.head}). Read it again with video_studio_read, then retry once.` };
    const words = p.story.words;
    if (!words?.length) return { isError: true, content: "This project has no word timings of the speech: read the rush first (video_studio_from_rush), or let the owner make word captions. Nothing was changed." };
    const duration = Math.max(p.story.scenes.reduce((n, s) => n + s.seconds, 0), ...(p.story.clips ?? []).map(x => x.start + clipLength(x)));
    const asked = Array.isArray(a.shots) ? a.shots as { at: unknown; seconds?: unknown; visual: unknown }[] : [];
    const refused: string[] = [];
    const proposed = asked.flatMap((s, i) => {
      if (typeof s?.at !== "number" || typeof s.visual !== "string" || !s.visual.trim()) { refused.push(`${i + 1}: needs at and visual`); return []; }
      const seconds = typeof s.seconds === "number" ? s.seconds : CUTAWAY_DEFAULT;
      const said = saidBetween(words, s.at, s.at + seconds);
      if (!said) { refused.push(`${i + 1}: nothing is said at ${s.at} s`); return []; }
      return [{ at: s.at, seconds, visual: s.visual.slice(0, 160), said }];
    });
    const list = shotList(proposed, duration, p.story.cutaways);
    const fresh = list.filter(x => !x.clip).length;
    if (!fresh) return { isError: true, content: `No usable moment${refused.length ? " (" + refused.join("; ") + ")" : ""}. Nothing was changed.` };
    const checked = storyFor(c.bot.id, { ...p.story, cutaways: list });
    if (!checked) return { isError: true, content: "The shot list was refused. Nothing was changed." };
    const out = saveProject(p.name, checked, c);
    if (out.isError) return out;
    const head = pageVersions.list(c.bot.id, "artifacts/" + p.name + ".html")[0]?.id;
    return {
      summary: `${fresh} plan(s) de coupe proposés`,
      content: `Saved as version ${head}: ${fresh} cutaway(s) waiting for footage${refused.length ? `; left out: ${refused.join("; ")}` : ""}. ` +
        "Tell the owner in plain words to open the Film tab, « Images d'illustration », and pick a clip for each moment (their own videos come first; stock libraries need their own free key there). The credits are recorded for them.",
    };
  },
};
