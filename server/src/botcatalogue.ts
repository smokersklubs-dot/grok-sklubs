/**
 * « Catalogue de bots et compétences » (docs/CATALOGUE.md): ready-made bots for small businesses and creators, each
 * one file in the team-file format (server/catalogue/bots/*.md, read by teamfile.ts parseTeamFile), plus the skills of
 * the library marked `"starter": true` in server/skills-library/catalog.json. server/catalogue/catalogue.json sets the
 * order of the bots and the library skills each one comes with.
 *
 * Installing a bot is one click and goes through the same safe path as a team template (teamfile.ts previewTeamFile →
 * commitTeamFile): a careful bot, its own skills as drafts, its routines paused, its apps only named (no key or sign-in
 * travels). The library skills it comes with are then added to it (skillslibrary.ts addFromLibrary). The reply says
 * what to connect. Everything is free and included: there is no price, plan or paywall here.
 */
import type { Context, Hono } from "hono";
import { readFileSync } from "node:fs";
import { q } from "./db.js";
import { addFromLibrary, libraryEntries } from "./skillslibrary.js";
import { byLocale } from "./lang/index.js";
import type { CatalogueBot, CatalogueInstallReport } from "./cataloguetypes.js";
import { commitTeamFile, parseTeamFile, previewTeamFile, type ParsedTeamFile } from "./teamfile.js";
import { fail } from "./routeinput.js";
import { bots, now, type UserRecord } from "./store.js";
import type { Locale } from "./shared.js";

q.run(`CREATE TABLE IF NOT EXISTS catalogue_installs (bot_id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE, user_id TEXT NOT NULL, item_id TEXT NOT NULL, created_at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS catalogue_installs_user ON catalogue_installs (user_id, item_id)");

const DIR = new URL("../catalogue/", import.meta.url);
const ID = /^[a-z0-9][a-z0-9-]{1,60}$/;
interface Item { id: string; text: string; parsed: ParsedTeamFile; skills: string[] }

let cache: Item[] | null = null;
/** The catalogue's bots, read once: a file that does not parse, or names a skill the library lacks, is left out. */
export function catalogueItems(): Item[] {
  if (cache) return cache;
  const out: Item[] = [];
  let list: { id?: unknown; skills?: unknown }[] = [];
  try { list = JSON.parse(readFileSync(new URL("catalogue.json", DIR), "utf8")).bots ?? []; } catch (err) { console.warn(`[catalogue] catalogue.json: ${(err as Error).message}`); }
  const lib = new Set(libraryEntries().map((e) => e.id));
  for (const e of list) {
    if (typeof e?.id !== "string" || !ID.test(e.id)) continue;
    try {
      const text = readFileSync(new URL(`bots/${e.id}.md`, DIR), "utf8");
      const parsed = parseTeamFile(text, { locale: "fr", timezone: "Europe/Paris" });
      if (parsed.bots.length !== 1) throw new Error("one bot per catalogue file");
      const skills = (Array.isArray(e.skills) ? e.skills : []).filter((s): s is string => typeof s === "string");
      const missing = skills.filter((s) => !lib.has(s));
      if (missing.length) throw new Error(`unknown library skill(s): ${missing.join(", ")}`);
      out.push({ id: e.id, text, parsed, skills });
    } catch (err) { console.warn(`[catalogue] ${e.id}: ${(err as Error).message}`); }
  }
  return (cache = out);
}

const installedCount = (userId: string): Map<string, number> => {
  const rows = q.all<{ item_id: string; n: number }>("SELECT item_id, COUNT(*) AS n FROM catalogue_installs WHERE user_id = ? GROUP BY item_id", userId);
  return new Map(rows.map((r) => [r.item_id, r.n]));
};

/** The catalogue's bots in the account's language (titles of the library skills), with how many it already made. */
export function catalogueFor(userId: string, locale: Locale): CatalogueBot[] {
  const lib = new Map(libraryEntries().map((e) => [e.id, e]));
  const count = installedCount(userId);
  return catalogueItems().map(({ id, parsed: { meta, bots: [b] }, skills }) => ({
    id, title: meta.title, description: meta.description, icon: meta.icon, category: meta.category, tags: meta.tags,
    name: b.name, role: b.role, look: b.look, personality: b.personality, instructions: b.instructions,
    routines: b.routines.map((r) => ({ name: r.name, schedule: r.schedule })), ownSkills: b.skills.map((s) => s.name),
    skills: skills.map((s) => ({ id: s, title: byLocale(locale, lib.get(s)!.title) })), apps: b.apps, installed: count.get(id) ?? 0,
  }));
}

/** One click: creates the bot (careful, draft skills, paused routines), adds its library skills, says what to connect. */
export async function installCatalogueBot(user: UserRecord, id: string): Promise<CatalogueInstallReport> {
  const item = catalogueItems().find((x) => x.id === id);
  if (!item) return fail(404, "That catalogue bot does not exist.");
  const preview = await previewTeamFile(user, {}, { text: item.text, label: item.parsed.meta.title });
  const made = commitTeamFile(user, preview.previewId, [{ index: 0, include: true }]);
  const bot = made.bots[0];
  q.run("INSERT OR REPLACE INTO catalogue_installs (bot_id, user_id, item_id, created_at) VALUES (?, ?, ?, ?)", bot.id, user.id, id, now());
  const added: string[] = [];
  const lib = new Map(libraryEntries().map((e) => [e.id, e]));
  for (const s of item.skills) {
    try { if (addFromLibrary(user.id, s, bot.id, user.locale).added.length) added.push(byLocale(user.locale, lib.get(s)!.title)); }
    catch (err) { console.warn(`[catalogue] ${id}: ${s}: ${(err as Error).message}`); }
  }
  return { bot: { id: bot.id, name: bots.owned(user.id, bot.id)?.name ?? bot.name }, skills: added, drafts: made.skills, routines: made.routines, apps: made.apps };
}

/**
 *   GET  /catalogue                       { bots: CatalogueBot[] } (the starter skills come from GET /skills-library)
 *   POST /catalogue/bots/:id/install      { report: CatalogueInstallReport }
 */
export function registerCatalogueRoutes(api: Hono<any>) {
  const user = (c: Context) => c.get("user") as UserRecord;
  api.get("/catalogue", (c) => c.json({ bots: catalogueFor(user(c).id, user(c).locale) }));
  api.post("/catalogue/bots/:id/install", async (c) => c.json({ report: await installCatalogueBot(user(c), c.req.param("id")) }));
}

/** Tests: forget the cache. */
export const _resetCatalogue = () => { cache = null; };
