/**
 * Design Studio (DS01/DS02): the design systems a design can follow.
 *  - "brand": the account's own brand kit (brandkit.ts), when the owner wrote one;
 *  - "sklubot": the house look (bleu nuit, lavender, the companions' pastels: web/src/styles/tokens.css);
 *  - "od-<id>": the Open Design systems cleared by the DS01 audit (docs/architecture/DS01-OPEN-DESIGN-AUDIT.md),
 *    imported by scripts/design/import-open-design.mjs into server/templates/design-systems/open-design/ with their
 *    Apache-2.0 LICENSE and NOTICE. Each one carries its attribution, shown in the studio's library.
 * Read once from disk (shipped file, no path from a request).
 */
import { readFileSync } from "node:fs";
import { privateSystems } from "./design-private-systems.js";
import { brandKit } from "./brandkit.js";
import type { SystemTokens } from "./design-ops.js";

export interface DesignSystemView { id: string; name: string; category: string; description: string; tokens: SystemTokens; source: "brand" | "sklubot" | "open-design" | "private-import"; attribution: string | null }
interface Catalog { source: string; commit: string; license: string; systems: { id: string; name: string; category: string; description: string; tokens: SystemTokens; design: string; source: string; commit?: string }[] }

const dir = new URL("../templates/design-systems/open-design/", import.meta.url);
let catalog: Catalog | null = null;
const load = (): Catalog => (catalog ??= JSON.parse(readFileSync(new URL("catalog.json", dir), "utf8")) as Catalog);
export const openDesignLicense = () => readFileSync(new URL("LICENSE", dir), "utf8");
export const openDesignNotice = () => readFileSync(new URL("NOTICE", dir), "utf8");

export const SKLUBOT_TOKENS: SystemTokens = { bg: "#f7f6fc", surface: "#ffffff", fg: "#1b2f5c", accent: "#8f7ae6", muted: "#5d6687", fontDisplay: "Inter, system-ui, sans-serif", fontBody: "Inter, system-ui, sans-serif" };

const attribution = (c: Catalog, s: Catalog["systems"][number]) => `Open Design (${c.source}), ${c.license}, commit ${s.commit ?? c.commit.slice(0, 8)} — ${s.source}`;

export function designSystems(userId: string, sectionId: string | null = null): DesignSystemView[] {
  const c = load();
  const out: DesignSystemView[] = [];
  const kit = brandKit(userId, sectionId);
  if (kit) out.push({ id: "brand", name: kit.name || "Brand kit", category: "brand", description: kit.tone, source: "brand", attribution: null, tokens: { bg: kit.colors.background, surface: kit.colors.background, fg: kit.colors.text, accent: kit.colors.accent, muted: kit.colors.primary, fontDisplay: kit.fonts.heading || "Inter, system-ui, sans-serif", fontBody: kit.fonts.body || "Inter, system-ui, sans-serif" } });
  out.push(...privateSystems.list(userId,sectionId));
  out.push({ id: "sklubot", name: "Ollobu Premium Light", category: "house", description: "Bleu nuit, lavender and the companions' pastels.", source: "sklubot", attribution: null, tokens: SKLUBOT_TOKENS });
  for (const s of c.systems) out.push({ id: `od-${s.id}`, name: s.name, category: s.category, description: s.description, tokens: s.tokens, source: "open-design", attribution: attribution(c, s) });
  return out;
}

export function designSystem(userId: string, id: string, sectionId: string | null = null): (DesignSystemView & { design: string | null }) | null {
  if(id.startsWith("dsimp_"))return privateSystems.get(userId,sectionId,id);
  const found = designSystems(userId, sectionId).find((s) => s.id === id);
  if (!found) return null;
  const od = id.startsWith("od-") ? load().systems.find((s) => `od-${s.id}` === id) : null;
  return { ...found, design: od?.design ?? null };
}
