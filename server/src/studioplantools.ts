/**
 * F18 and F11: the bot's tools for « brief or document → first draft » and the owner's route for the storyboard board.
 *
 *  - video_studio_plan: the bot passes the plan it wrote from the brief or the document; the plan is checked and
 *    completed (studioplan.ts), and a first draft is built at once with free steps only (the user's media, drawn
 *    templates, word captions, transitions, ducking, presenter layout). Paid shots stay placeholders.
 *  - video_studio_plan_status: approval, the owner's notes on each card, the missing list.
 *  - video_studio_plan_revise: one card changes (or an earlier option comes back), only its part of the timeline.
 *  - POST /bots/:id/video-studio/plan (owner only): approve the plan, review a card, bring back an option.
 *
 * Nothing here calls a paid service. After approval the bot may make the paid pictures with image_generate, which shows
 * its own price card before each one, and place them with video_studio_edit.
 */
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import type { BuiltinTool } from "./agent/tools.js";
import { bots, pages } from "./store.js";
import { pageVersions } from "./pagefiles.js";
import { config } from "./config.js";
import { saveProject, storedStory, storyFor, type StudioStory } from "./videostudio.js";
import { load } from "./studiobottools.js";
import { imageCost } from "./mediacost.js";
import { makePlan, missingShots, planCost, planPresenters, planReviewStates, planSources, reviseShot, storyFromPlan, WORDS_PER_SECOND, type PlanInput, type StudioPlan } from "./studioplan.js";
import { platformSpecs, type StudioPlatform } from "./studioplatforms.js";

const money = (usd: number) => usd.toFixed(2) + " $";

/** The plan in words for the bot (it tells the user in plain words; the board shows the same in the studio). */
function planText(plan: StudioPlan, story: StudioStory): string {
  const cost = planCost(plan), missing = missingShots(plan, story.scenes);
  const lines = plan.shots.map((s, i) => `${i + 1}. ${s.seconds} s · ${s.source}${s.preset ? " (" + s.preset + ")" : ""}${s.usd !== undefined ? " · " + (s.ceiling ? "up to " : "") + money(s.usd) : " · free"} · “${s.narration}” — ${s.visual}${s.check?.length ? ` [numbers to check: ${s.check.join(", ")}]` : ""}${s.review ? ` [owner: ${s.review.state}${s.review.note ? " — " + s.review.note : ""}]` : ""}`);
  return [
    `Plan (${plan.status === "approved" ? "approved by the owner" : "waiting for the owner's approval"}): hook “${plan.hook}”, ${plan.shots.length} shots, ${Math.round(plan.shots.reduce((n, s) => n + s.seconds, 0))} s for a target of ${plan.target} s.`,
    ...lines,
    cost.free ? "Cost: free (everything is drawn or supplied)." : `Cost: ${cost.paidShots ? `${cost.paidShots} generated picture(s), ${cost.ceiling ? "at most " : ""}${money(cost.usd)}` : "no generated picture"}${cost.voice ? "; synthetic voice: price shown by the voice service" : ""}.`,
    missing.length ? `Missing: ${missing.map(m => `shot ${m.n} (${m.why === "upload" ? "the user's footage" : m.why === "stock" ? "a stock video (the user's own stock key)" : "a paid picture, after approval"}: ${m.visual})`).join("; ")}.` : "Missing: nothing.",
    plan.assumptions?.length ? `Assumed: ${plan.assumptions.join("; ")}.` : "",
    plan.left ? `Left out of the document: ${plan.left}` : "",
  ].filter(Boolean).join("\n");
}

const shotSchema = {
  type: "object",
  properties: {
    narration: { type: "string", description: `The spoken line (or caption) of this shot. About ${WORDS_PER_SECOND} words per second; longer lines are split into several shots.` },
    visual: { type: "string", description: "What is seen, in plain words (200 characters at most)." },
    source: { type: "string", enum: [...planSources], description: "user: the user's own picture or video (media); stock: a stock video (placeholder for now); graphic: a drawn animated template (preset, free); ai: a generated picture (paid, made only after approval)." },
    media: { type: "string", description: "With source user: an existing uploads/ picture or video." },
    preset: { type: "string", description: "With source graphic: a template id from video_studio_catalog (titles, lists, data, quotes…)." },
    values: { type: "object", description: "The template's inputs (texts, colours, numbers, lists)." },
    quote: { type: "string", description: "The passage of the document this line comes from (400 characters at most)." },
    seconds: { type: "number", description: "Optional wished length; never shorter than the line needs." },
  },
  required: ["narration", "visual", "source"],
};

export const studioPlanTool: BuiltinTool = {
  spec: {
    name: "video_studio_plan",
    description: "Turn a brief or a document into a video: first ask at most 3 questions only if they matter (who presents, what is shown behind the voice, the call to action) and assume sensible defaults otherwise. Then pass the plan here: a hook, shots with their narration line, visual idea and source. It builds at once a first draft in the studio with free steps only (the user's media, drawn templates, word captions, transitions, music lowered under speech, presenter layout) and shows the owner storyboard cards with the cost. Shots needing footage or a paid picture stay placeholders. NEVER generate a paid picture before video_studio_plan_status says the plan is approved; then pass studio_project (the artifact-video-… name) to image_generate or video_generate: they refuse while the plan waits. For a document, pass its text as source_text (numbers not found in it are flagged) and the quote of each line.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        aspect: { type: "string", enum: ["vertical", "square", "wide"] },
        platform: { type: "string", enum: Object.keys(platformSpecs), description: "Optional export preset (must match the aspect)." },
        target_seconds: { type: "number", minimum: 15, maximum: 300 },
        hook: { type: "string", description: "The first line that makes people stay (200 characters at most)." },
        presenter: { type: "string", enum: [...planPresenters], description: "own: the user's own video (presenter_media); voice: a synthetic voice; none: captions only." },
        presenter_media: { type: "string", description: "With presenter own: the uploads/ video of the user talking (its sound is the narration)." },
        music: { type: "boolean" },
        music_file: { type: "string", description: "Optional soundtrack from uploads/ or audio/." },
        cta: { type: "string" },
        tone: { type: "string" },
        assumptions: { type: "array", items: { type: "string" }, description: "Choices you made because the brief did not say (shown to the owner)." },
        left: { type: "string", description: "For a long document: what you left out." },
        source_text: { type: "string", description: "The document's text (60 000 characters at most), to check the numbers." },
        shots: { type: "array", minItems: 1, maxItems: 40, items: shotSchema },
      },
      required: ["title", "aspect", "target_seconds", "hook", "presenter", "music", "shots"],
    },
  },
  group: "pages", activity: "filming", label: "Plan de la vidéo",
  run: async (a, c) => {
    if (c.origin && c.origin !== "user" || c.bot.userId !== c.user.id) return { isError: true, content: "A video plan is made at the owner's request only." };
    if (typeof a.title !== "string" || !a.title.trim() || a.title.length > 120 || !["vertical", "square", "wide"].includes(String(a.aspect)))
      return { isError: true, content: "Give a title (120 characters at most) and an aspect (vertical, square or wide)." };
    if (a.source_text !== undefined && (typeof a.source_text !== "string" || a.source_text.length > 60000))
      return { isError: true, content: "source_text is 60 000 characters at most: summarise the document first and say what you left out." };
    const plan = makePlan({ hook: a.hook, target: a.target_seconds, presenter: a.presenter, music: a.music, cta: a.cta, tone: a.tone,
      assumptions: a.assumptions, left: a.left, shots: a.shots } as PlanInput, { picture: imageCost() }, a.source_text ?? "");
    if ("error" in plan) return { isError: true, content: plan.error };
    if (a.presenter === "own" && (typeof a.presenter_media !== "string" || !/^uploads\/[^/\\]{1,180}\.(?:mp4|webm|mov)$/i.test(a.presenter_media)))
      return { isError: true, content: "With presenter own, pass presenter_media: the uploads/ video of the user talking." };
    const draft = storyFromPlan(plan, { title: a.title.trim(), aspect: a.aspect as StudioStory["aspect"], platform: a.platform as StudioPlatform | undefined,
      music: typeof a.music_file === "string" ? a.music_file : undefined, presenterMedia: a.presenter === "own" ? a.presenter_media : undefined });
    const story = storyFor(c.bot.id, draft);
    if (!story) return { isError: true, content: "The draft was refused: check the media paths (uploads/ files of this bot) and the music file." };
    const name = "artifact-video-" + randomUUID();
    const out = saveProject(name, story, c);
    if (out.isError) return out;
    return { summary: `${story.title} · ${plan.shots.length} plans`, content: `Draft ${name} built (version ${pageVersions.list(c.bot.id, "artifacts/" + name + ".html")[0]?.id}).\n${planText(plan, story)}\nTell the owner in plain words: the plan, what is free and what would cost money, what is missing, and that they approve it with « Valider le scénario » in the studio (Scénario tab). ${out.content}` };
  },
};

export const studioPlanStatusTool: BuiltinTool = {
  spec: {
    name: "video_studio_plan_status",
    description: "Read a video plan: whether the owner approved it, their notes on each storyboard card (accepted, revise with a note, new idea), and what is still missing. To apply the notes, call video_studio_plan_revise once per card that has one.",
    inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  group: "pages", activity: "filming", label: "Lire le plan", parallel: true,
  run: async (a, c) => {
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    if (!p.story.plan) return { isError: true, content: "This project has no plan (it was not made with video_studio_plan)." };
    return { summary: p.story.plan.status === "approved" ? "plan validé" : "plan en attente", content: `Version ${p.head}.\n${planText(p.story.plan, p.story)}` };
  },
};

export const studioPlanReviseTool: BuiltinTool = {
  spec: {
    name: "video_studio_plan_revise",
    description: "Change ONE storyboard card of a video plan (a note from the owner, or a request like « change shot 4 to a chart »): its narration, visual idea, source, media or template. Only that shot's part of the timeline changes; the card keeps its earlier option in its history. « New idea » means a really different concept, not a restyle. Pass the version from video_studio_plan_status.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" }, version: { type: "integer" }, shot: { type: "integer", minimum: 1 },
        narration: { type: "string" }, visual: { type: "string" }, source: { type: "string", enum: [...planSources] },
        media: { type: "string" }, preset: { type: "string" }, values: { type: "object" },
      },
      required: ["name", "version", "shot"],
    },
  },
  group: "pages", activity: "filming", label: "Revoir un plan",
  run: async (a, c) => {
    const p = load(c, a.name);
    if ("error" in p) return { isError: true, content: p.error };
    if (a.version !== p.head) return { isError: true, content: `The project has changed (current version ${p.head}). Read it again with video_studio_plan_status, then retry.` };
    const next = reviseShot(p.story, Number(a.shot) - 1, { narration: a.narration, visual: a.visual, source: a.source, media: a.media, preset: a.preset, values: a.values });
    if ("error" in next) return { isError: true, content: next.error + " Nothing was changed." };
    const checked = storyFor(c.bot.id, next);
    if (!checked) return { isError: true, content: "The result was refused (check the media path). Nothing was changed." };
    const out = saveProject(p.name, checked, c);
    if (out.isError) return out;
    const head = pageVersions.list(c.bot.id, "artifacts/" + p.name + ".html")[0]?.id;
    return { summary: `plan ${a.shot} revu`, content: `Saved as version ${head}: shot ${a.shot} changed, the others are as they were.` };
  },
};

export const studioPlanTools = [studioPlanTool, studioPlanStatusTool, studioPlanReviseTool];

/** The owner's storyboard actions: approve the plan, review a card, bring back an earlier option. One version each. */
export function registerStudioPlan(api: Hono<any>) {
  api.post("/bots/:id/video-studio/plan", async c => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id") ?? "");
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.json({ error: "Bot introuvable." }, 404);
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b.key !== "string" || !/^[a-f0-9-]{36}$/.test(b.key) || !Number.isSafeInteger(b.version) ||
      !["approve", "review", "restore"].includes(b.action)) return c.json({ error: "Demande invalide." }, 400);
    const name = "artifact-video-" + b.key, path = "artifacts/" + name + ".html";
    const page = pages.forPath(bot.id, path, config.publicUrl);
    const head = pageVersions.list(bot.id, path)[0];
    if (!page || page.userId !== user.id || !head) return c.json({ error: "Projet introuvable." }, 404);
    if (head.id !== b.version) return c.json({ error: "Une autre version a été enregistrée. Rouvre le montage." }, 409);
    const story = storedStory(bot.id, path);
    if (!story?.plan) return c.json({ error: "Ce montage n’a pas de plan." }, 400);
    const plan = story.plan;
    let next: StudioStory | { error: string };
    const shot = Number(b.shot) - 1;
    if (b.action === "approve") next = { ...story, plan: { ...plan, status: "approved", approvedAt: Date.now() } };
    else if (b.action === "restore") next = reviseShot(story, shot, { restore: Number(b.option) });
    else {
      const state = b.state === null ? null : planReviewStates.find(s => s === b.state);
      const note = typeof b.note === "string" ? b.note.trim().slice(0, 500) : "";
      if (!Number.isInteger(shot) || !plan.shots[shot] || state === undefined || (state === "revise" && !note))
        return c.json({ error: "Choisis une carte et une réponse (une note pour « À revoir »)." }, 400);
      next = { ...story, plan: { ...plan, shots: plan.shots.map((s, i) => {
        if (i !== shot) return s;
        const { review: _old, ...rest } = s;
        return state ? { ...rest, review: { state, ...(note ? { note } : {}) } } : rest;
      }) } };
    }
    if ("error" in next) return c.json({ error: next.error }, 400);
    const checked = storyFor(bot.id, next);
    if (!checked) return c.json({ error: "Ce changement ne rentre pas dans le montage." }, 400);
    const published = saveProject(name, checked, { bot, user });
    if (published.isError) return c.json({ error: published.content }, 400);
    const version = pageVersions.list(bot.id, path)[0];
    if (version) pageVersions.label(bot.id, path, version.id, b.action === "approve" ? "plan validé" : "storyboard", "owner");
    return c.json({ version: version?.id, story: checked });
  });
}
