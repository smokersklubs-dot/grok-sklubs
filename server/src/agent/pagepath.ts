import { config } from "../config.js";
import type { SharedPage } from "../shared.js";
import { pages } from "../store.js";

/** Where a page of that name is kept in the bot's files. */
export function pathOf(botId: string, name: unknown, creatingArtifact = false): string {
  const slug = String(name ?? "").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 60) || "page";
  const artifactPath = `artifacts/${slug}.html`;
  if (creatingArtifact || (slug.startsWith("artifact-") && pages.forPath(botId, artifactPath, config.publicUrl))) return artifactPath;
  return `pages/${slug}.html`;
}

/** The page of that name this bot already has. */
export const pageNamed = (botId: string, name: unknown): SharedPage | null => pages.forPath(botId, pathOf(botId, name), config.publicUrl);
/** Whether page_publish leaves the page for its owner's eyes only: the call says so, or it is so already and the call says nothing. */
export const staysPrivate = (botId: string, input: Record<string, unknown>): boolean =>
  input.visibility === "private" || (input.visibility !== "link" && pageNamed(botId, input.name)?.visibility === "private");
