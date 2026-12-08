/**
 * « Compagnons » (owner decision, 7 December 2026): the official character collection for bots — 18 plush companion
 * shapes, each in the colours that exist for it (177 pictures) (owner-provided art, docs/COMPAGNONS.md). Plain data shared by the
 * server (defaults, validation, mapping of old looks) and the web app (picker, avatars); the pictures themselves are
 * static files: /companions/<px>/<id>.webp, with <id> = "<shape>-<colour>" (web/public/companions, built by
 * scripts/companions/build-companions.mjs).
 *
 * Old looks are never rewritten in the database: a bot whose character has no companion yet shows the companion that
 * its old shape and colour map to (companionFor), until its owner picks one.
 */

export const COMPANION_SHAPES = [
  "boule", "poire", "cube", "nuage", "capsule", "haricot", "coeur", "etoile", "lune",
  "triangle", "trefle", "galet", "champignon", "eclair", "anneau", "losange", "fantome", "flamme",
] as const;
export type CompanionShape = (typeof COMPANION_SHAPES)[number];

/**
 * The colours, in the picker's order, by family: the pastels (the four every shape has, then the extra ones a few shapes
 * also have), then the vivid ones, then the contrasts (owner-provided sheets of 8 December 2026, docs/COMPAGNONS.md).
 */
export const COMPANION_COLORS = [
  "violet", "menthe", "bleu-ciel", "rose", "jaune", "peche", "corail", "lilas",
  "cerise", "orange", "soleil", "emeraude",
  "turquoise", "nuit", "perle", "charbon",
] as const;
export type CompanionColor = (typeof COMPANION_COLORS)[number];
const BASE_COLORS: readonly CompanionColor[] = ["violet", "menthe", "bleu-ciel", "rose"];
/** The colour families, as the picker groups them. */
export const COMPANION_COLOR_FAMILIES: Readonly<Record<"pastel" | "vive" | "contraste", readonly CompanionColor[]>> = {
  pastel: ["violet", "menthe", "bleu-ciel", "rose", "jaune", "peche", "corail", "lilas"],
  vive: ["cerise", "orange", "soleil", "emeraude"],
  contraste: ["turquoise", "nuit", "perle", "charbon"],
};

const VIVES: CompanionColor[] = ["cerise", "orange", "soleil", "emeraude"];
const CONTRASTES: CompanionColor[] = ["turquoise", "nuit", "perle", "charbon"];
/** The pastel extras of the first set (81 pictures), then the vivid set (shapes 01–06 and 13–18) and the contrast set (01–12). */
const EXTRA: Partial<Record<CompanionShape, CompanionColor[]>> = {
  boule: [...VIVES, ...CONTRASTES], poire: [...VIVES, ...CONTRASTES], cube: ["peche", ...VIVES, ...CONTRASTES],
  nuage: [...VIVES, ...CONTRASTES], capsule: ["jaune", ...VIVES, ...CONTRASTES], haricot: [...VIVES, ...CONTRASTES],
  coeur: ["corail", ...CONTRASTES], etoile: ["jaune", ...CONTRASTES], lune: CONTRASTES, triangle: CONTRASTES,
  trefle: CONTRASTES, galet: ["peche", ...CONTRASTES],
  champignon: ["lilas", ...VIVES], eclair: ["jaune", ...VIVES], anneau: VIVES, losange: VIVES,
  fantome: ["lilas", ...VIVES], flamme: ["corail", ...VIVES],
};

/** The colours of one shape, in the picker's order. */
export function companionColorsOf(shape: CompanionShape): CompanionColor[] {
  const extra = EXTRA[shape] ?? [];
  return COMPANION_COLORS.filter((c) => BASE_COLORS.includes(c) || extra.includes(c));
}

/** Every companion id ("boule-violet"…), shape by shape. */
export const COMPANION_IDS: readonly string[] = COMPANION_SHAPES.flatMap((s) => companionColorsOf(s).map((c) => `${s}-${c}`));
const ID_SET = new Set(COMPANION_IDS);

export const isCompanionId = (v: unknown): v is string => typeof v === "string" && ID_SET.has(v);

/** "boule-bleu-ciel" → { shape: "boule", color: "bleu-ciel" } (null when it is not a companion of the set). */
export function splitCompanion(id: unknown): { shape: CompanionShape; color: CompanionColor } | null {
  if (!isCompanionId(id)) return null;
  const i = id.indexOf("-");
  return { shape: id.slice(0, i) as CompanionShape, color: id.slice(i + 1) as CompanionColor };
}

/** The companion of `shape` closest to `color`: the colour itself when it exists, else the nearest one that does. */
export function companionOf(shape: CompanionShape, color: CompanionColor): string {
  const has = companionColorsOf(shape);
  const near: Record<CompanionColor, CompanionColor[]> = {
    violet: [], menthe: [], "bleu-ciel": [], rose: [],
    jaune: ["peche", "corail", "rose"], peche: ["corail", "rose"], corail: ["peche", "rose"], lilas: ["violet"],
    cerise: ["corail", "rose"], orange: ["peche", "corail"], soleil: ["jaune", "peche"], emeraude: ["menthe"],
    turquoise: ["menthe", "bleu-ciel"], nuit: ["bleu-ciel", "violet"], perle: ["lilas", "bleu-ciel"], charbon: ["violet"],
  };
  const pick = [color, ...near[color]].find((c) => has.includes(c)) ?? "violet";
  return `${shape}-${pick}`;
}

/** Old silhouettes (AVATAR_SHAPES) → the closest companion shape. */
const FROM_SHAPE: Record<string, CompanionShape> = {
  pebble: "boule", egg: "poire", mochi: "galet", bean: "haricot", cloud: "nuage", cat: "coeur", bear: "champignon",
  ghost: "fantome", circle: "anneau", squircle: "cube", hexagon: "lune", diamond: "losange", shield: "eclair",
  drop: "flamme", arch: "capsule", star: "etoile", clover: "trefle", pill: "capsule", triangle: "triangle", octagon: "boule",
};
/** Old named colours (AVATAR_COLORS) → the closest companion colour. */
const FROM_COLOR: Record<string, CompanionColor> = {
  ink: "violet", clay: "peche", ember: "corail", amber: "jaune", moss: "menthe", teal: "menthe",
  sky: "bleu-ciel", indigo: "violet", plum: "lilas", rose: "rose", slate: "bleu-ciel",
};

/** The companion a bot shows: the one it picked, else the one its old shape and colour map to. */
export function companionFor(look: { shape?: string | null; color?: string | null; character?: { companion?: unknown } | null }): string {
  const own = look.character?.companion;
  if (isCompanionId(own)) return own;
  return companionOf(FROM_SHAPE[look.shape ?? ""] ?? "boule", FROM_COLOR[look.color ?? ""] ?? "violet");
}

/**
 * A pleasant default for a new bot: a shape none of the account's bots has yet, in a colour that rotates, so a team
 * reads as distinct faces. `taken` are the companions the account's bots already show; `seed` breaks ties.
 */
export function pickCompanion(taken: readonly string[], seed = 0): string {
  const shapes = new Set(taken.map((id) => splitCompanion(id)?.shape).filter(Boolean));
  const used = new Set(taken);
  const colorCount = new Map<string, number>();
  for (const id of taken) { const c = splitCompanion(id)?.color; if (c) colorCount.set(c, (colorCount.get(c) ?? 0) + 1); }
  const n = COMPANION_SHAPES.length;
  const start = Math.abs(Math.trunc(seed)) % n;
  const order = COMPANION_SHAPES.map((_, i) => COMPANION_SHAPES[(start + i * 5) % n]); // 5 and 18 are coprime: every shape once
  const leastColor = (shape: CompanionShape) =>
    [...companionColorsOf(shape)].sort((a, b) => (colorCount.get(a) ?? 0) - (colorCount.get(b) ?? 0))[0]; // ties: the picker's order
  const fresh = order.find((s) => !shapes.has(s));
  if (fresh) return `${fresh}-${leastColor(fresh)}`;
  for (const s of order) {
    const c = leastColor(s);
    if (!used.has(`${s}-${c}`)) return `${s}-${c}`;
    const other = companionColorsOf(s).find((col) => !used.has(`${s}-${col}`));
    if (other) return `${s}-${other}`;
  }
  return COMPANION_IDS[start % COMPANION_IDS.length];
}
