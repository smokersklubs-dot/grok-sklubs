import type { TeamFileLook, TemplateCategory, TemplateIcon } from "./shared.js";

/**
 * « Catalogue de bots et compétences » (botcatalogue.ts, docs/CATALOGUE.md): wire types shared with the web app
 * (type-only on the web side). Everything in the catalogue is free and included: no price, no plan, no paywall.
 */
export interface CatalogueBot {
  id: string;
  title: string; description: string; icon: TemplateIcon; category: TemplateCategory | null; tags: string[];
  /** The bot it creates: suggested name, role, character (look), personality and instructions. */
  name: string; role: string; look: TeamFileLook; personality: string; instructions: string;
  /** Starter routines (created paused) and the bot's own draft skills. */
  routines: { name: string; schedule: string }[]; ownSkills: string[];
  /** Skills of the library added with it (active), by id and title. */
  skills: { id: string; title: string }[];
  /** Apps it works best with: connected by the owner afterwards, never imported. */
  apps: string[];
  /** How many of the account's bots were made from it and still exist. */
  installed: number;
}
export interface CatalogueInstallReport {
  bot: { id: string; name: string };
  /** Library skills added (titles), own draft skills, paused routines. */
  skills: string[]; drafts: number; routines: number;
  apps: string[];
}
