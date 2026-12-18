// The Studio's home: the owner's video projects (one page artifacts/artifact-video-<key>.html per project and bot),
// newest first, with what the home needs to draw a card. Only the owner's own agents, never a shared or hidden bot.
import type { Hono } from "hono";
import { q } from "./db.js";
import { config } from "./config.js";
import { pageVersions } from "./pagefiles.js";
import { bots, pages } from "./store.js";
import { storedStory } from "./videostudio.js";

const projectPath = /^artifacts\/(artifact-video-[a-f0-9-]{36})\.html$/;
const picture = /\.(png|jpe?g|webp|gif)$/i;
const MAX_PROJECTS = 60;

export interface StudioProjectCard {
  token: string;
  /** The project's page name (artifact-video-<key>): what the editor knows it by. */
  name: string;
  title: string;
  botId: string;
  /** The first picture of the film (an uploads/ path of the bot), to show as its thumbnail. */
  thumb?: string;
  seconds: number;
  aspect: string;
  updatedAt: number;
  exported: boolean;
}

/** True once an MP4 of this project has been made (any version). */
const exportedOnce = (botId: string, project: string) =>
  !!q.get("SELECT 1 FROM studio_exports WHERE bot=? AND project=? AND state='ready' LIMIT 1", botId, project);

export function studioProjects(userId: string): StudioProjectCard[] {
  const cards: StudioProjectCard[] = [];
  for (const page of pages.list(userId, config.publicUrl)) {
    const match = projectPath.exec(page.path);
    if (!match) continue;
    const bot = bots.owned(userId, page.botId);
    if (!bot || bot.kind !== "agent" || bot.hidden) continue;
    const story = storedStory(bot.id, page.path);
    if (!story) continue;
    const head = pageVersions.list(bot.id, page.path)[0];
    cards.push({
      token: page.token,
      name: match[1],
      title: story.title || page.title,
      botId: bot.id,
      thumb: story.scenes.find(s => picture.test(s.media))?.media,
      seconds: Math.round(story.scenes.reduce((sum, s) => sum + s.seconds, 0) * 10) / 10,
      aspect: story.aspect,
      updatedAt: head?.createdAt ?? page.createdAt,
      exported: exportedOnce(bot.id, match[1]),
    });
  }
  return cards.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_PROJECTS);
}

export function registerStudioProjects(api: Hono<any>) {
  api.get("/video-studio/projects", c => c.json({ projects: studioProjects(c.get("user").id) }));
}
