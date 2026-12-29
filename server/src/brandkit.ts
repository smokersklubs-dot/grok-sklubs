import { createHash } from "node:crypto";
import { brandTable, type BrandSection } from "./brand-scope.js";
import { contrast } from "./botthemes.js";
import { q } from "./db.js";
import { now } from "./store.js";

/**
 * « Charte de marque »: the brand kit for a project or for unassigned bots — its name, four colours, two fonts, a logo from a bot's library, the tone
 * of voice and what to never do. Written once by the owner (Settings → Pages), it is given to every bot in this scope in
 * its instructions (agent/prompt.ts) so that pages, React artifacts, documents, pictures and videos look like the brand
 * instead of a generic AI template; `artifact_create` with theme "brand" also gets it as CSS variables (brand.css).
 * Nothing is applied that the owner did not write. The text colour must stay readable on the background (WCAG AA, 4.5:1).
 * One row per scope (created at load, house pattern).
 */
export interface BrandColors { primary: string; accent: string; background: string; text: string }
export interface CreativeBrief { audience: string; objective: string; identity: string; scene: string }
export interface BrandKit { creativeBrief?: CreativeBrief; briefRevision?: string; briefApproved?: boolean; name: string; colors: BrandColors; fonts: { heading: string; body: string }; logo: string; tone: string; avoid: string; updatedAt: number }

export class BrandKitError extends Error {}
export const MIN_TEXT_CONTRAST = 4.5;
const COLOR_KEYS = ["primary", "accent", "background", "text"] as const;
const BRIEF_KEYS = ["audience", "objective", "identity", "scene"] as const;
type StoredKit = Omit<BrandKit, "updatedAt" | "briefRevision" | "briefApproved"> & { approvedBriefRevision?: string };
const revisionFor = (userId: string, sectionId: BrandSection, kit: StoredKit) => {
  const { approvedBriefRevision: _approval, ...data } = kit;
  return createHash("sha256").update(JSON.stringify([userId, sectionId, data])).digest("hex");
};
const complete = (brief?: CreativeBrief) => !!brief?.audience && !!brief?.objective && !!brief?.identity;
function expose(userId: string, sectionId: BrandSection, kit: StoredKit, updatedAt: number): BrandKit {
  const { approvedBriefRevision, ...data } = kit;
  const briefRevision = revisionFor(userId, sectionId, kit);
  return { ...data, updatedAt, ...(kit.creativeBrief ? { briefRevision, briefApproved: complete(kit.creativeBrief) && approvedBriefRevision === briefRevision } : {}) };
}
const HEX = /^#[0-9a-f]{6}$/i;
const FONT = /^[\p{L}\p{N} '\-]{0,60}$/u;

q.run("CREATE TABLE IF NOT EXISTS user_brand (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, updated_at INTEGER NOT NULL)");

/** One line of plain text: control characters and line breaks become spaces, then clipped. */
const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function brandKit(userId: string, sectionId: BrandSection = null): BrandKit | null {
  const b = brandTable("user_brand", userId, sectionId);
  const row = q.get<{ data: string; updated_at: number }>(`SELECT data, updated_at FROM ${b.table} WHERE ${b.where}`, ...b.args);
  if (!row) return null;
  try { return expose(userId, sectionId, JSON.parse(row.data) as StoredKit, row.updated_at); } catch { return null; }
}

/** Checks and keeps the kit. Throws BrandKitError (an English text the routes translate) when something is wrong. */
export function saveBrandKit(userId: string, input: Record<string, unknown>, sectionId: BrandSection = null): BrandKit {
  const rawColors = (input.colors ?? {}) as Record<string, unknown>;
  const colors = {} as BrandColors;
  for (const k of COLOR_KEYS) {
    const v = String(rawColors[k] ?? "").trim().toLowerCase();
    if (!HEX.test(v)) throw new BrandKitError("Give each colour as #rrggbb.");
    colors[k] = v;
  }
  if (contrast(colors.text, colors.background) < MIN_TEXT_CONTRAST) throw new BrandKitError("The text colour is not readable enough on the background (contrast under 4.5:1). Choose a darker or lighter one.");
  const rawFonts = (input.fonts ?? {}) as Record<string, unknown>;
  const fonts = { heading: line(rawFonts.heading, 60), body: line(rawFonts.body, 60) };
  if (!FONT.test(fonts.heading) || !FONT.test(fonts.body)) throw new BrandKitError("A font name has letters, digits, spaces and dashes only.");
  const logo = line(input.logo, 200).replace(/^(~|\/root)\/files\//, "").replace(/^\.?\/+/, "");
  if (logo && (logo.split("/").includes("..") || /[<>"`]/.test(logo))) throw new BrandKitError("The logo must be a file of the library, such as brand/logo.svg.");
  const kit: StoredKit = { name: line(input.name, 60), colors, fonts, logo, tone: line(input.tone, 400), avoid: line(input.avoid, 300) };
  const previous = brandKit(userId, sectionId);
  if (input.creativeBrief !== undefined && input.creativeBrief !== null) {
    if (typeof input.creativeBrief !== "object" || Array.isArray(input.creativeBrief)) throw new BrandKitError("Invalid creative brief.");
    const raw = input.creativeBrief as Record<string, unknown>;
    if (BRIEF_KEYS.some((key) => raw[key] !== undefined && (typeof raw[key] !== "string" || (raw[key] as string).length > 500))) throw new BrandKitError("Invalid creative brief.");
    const brief = Object.fromEntries(BRIEF_KEYS.map((key) => [key, line(raw[key], 500)])) as unknown as CreativeBrief;
    if (BRIEF_KEYS.some((key) => !!brief[key])) kit.creativeBrief = brief;
  } else if (input.creativeBrief === undefined && previous?.creativeBrief) kit.creativeBrief = previous.creativeBrief;
  const revision = revisionFor(userId, sectionId, kit);
  if (input.approveBrief !== undefined) {
    if (!complete(kit.creativeBrief) || input.approveBrief !== revision || previous?.briefRevision !== revision)
      throw new BrandKitError("Save the complete creative brief before approving it.");
    kit.approvedBriefRevision = revision;
  } else if (input.revokeBrief !== undefined) {
    if (input.revokeBrief !== revision || previous?.briefRevision !== revision) throw new BrandKitError("Save the complete creative brief before approving it.");
  } else if (previous?.briefApproved && previous.briefRevision === revision) kit.approvedBriefRevision = revision;
  const at = now();
  const b = brandTable("user_brand", userId, sectionId);
  q.run(`INSERT INTO ${b.table} (${b.columns}, data, updated_at) VALUES (${b.marks}, ?, ?) ON CONFLICT (${b.columns}) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, ...b.args, JSON.stringify(kit), at);
  return expose(userId, sectionId, kit, at);
}

export function clearBrandKit(userId: string, sectionId: BrandSection = null) {
  const b = brandTable("user_brand", userId, sectionId);
  return q.run(`DELETE FROM ${b.table} WHERE ${b.where}`, ...b.args).changes > 0;
}

/** The block in every bot's instructions, or null when the account has no kit. */
export function brandBlock(userId: string, sectionId: BrandSection = null): string | null {
  const k = brandKit(userId, sectionId);
  if (!k) return null;
  const c = k.colors;
  const parts = [
    `## Brand kit${k.name ? ` — ${k.name}` : ""} (written by the owner)`,
    "Everything visual you make for this project or workspace — pages, artifacts (artifact_create with theme \"brand\" gives you these as CSS variables), React artifacts, documents, slides, pictures and videos — uses this kit unless the owner asks for something else. Do not fall back on a generic template look (default purple gradients, pastel cards, stock fonts).",
    `Colours: primary ${c.primary}, accent ${c.accent}, background ${c.background}, text ${c.text}. Keep text readable (contrast 4.5:1 or more); use the accent sparingly.`,
  ];
  if (k.fonts.heading || k.fonts.body) parts.push(`Fonts: ${k.fonts.heading ? `headings in ${k.fonts.heading}` : ""}${k.fonts.heading && k.fonts.body ? ", " : ""}${k.fonts.body ? `body text in ${k.fonts.body}` : ""}. Where a font cannot be loaded, use the closest system font, never a different style.`);
  if (k.logo) parts.push(`Logo: ~/files/${k.logo} in your library, when you have it there (do not redraw it).`);
  if (k.tone) parts.push(`Tone of voice for texts on these creations: ${k.tone}`);
  if (k.avoid) parts.push(`Never: ${k.avoid}`);
  if (k.briefApproved && k.creativeBrief) {
    const brief = k.creativeBrief;
    parts.push("Approved creative direction (owner-reviewed; does not authorize external calls or spending). Preserve the kit identity; scene references inform composition only, not somebody else's identity.",
      `Audience: ${brief.audience}`, `Objective: ${brief.objective}`, `Identity to preserve: ${brief.identity}`);
    if (brief.scene) parts.push(`Scene/composition guidance: ${brief.scene}`);
  }
  parts.push("Write the words of each creation in the language of the person it is for.");
  return parts.join("\n");
}

const cssFont = (f: string, fallback: string) => (f ? `"${f.replace(/["\\]/g, "")}", ${fallback}` : fallback);
/** brand.css for artifact_create (theme "brand"). Values were checked on save, so they are safe inside CSS. */
export function brandCss(userId: string, sectionId: BrandSection = null): string | null {
  const k = brandKit(userId, sectionId);
  if (!k) return null;
  const c = k.colors;
  return `:root{--brand-primary:${c.primary};--brand-accent:${c.accent};--brand-bg:${c.background};--brand-text:${c.text};`
    + `--brand-font-heading:${cssFont(k.fonts.heading, "system-ui, sans-serif")};--brand-font-body:${cssFont(k.fonts.body, "system-ui, sans-serif")}}\n`
    + "body{background:var(--brand-bg);color:var(--brand-text);font-family:var(--brand-font-body)}\n"
    + "h1,h2,h3,h4{font-family:var(--brand-font-heading)}\na{color:var(--brand-primary)}\n";
}
