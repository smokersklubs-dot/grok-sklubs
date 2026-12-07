/**
 * The hero network's little characters: our own team characters, drawn once by the character system (sprites.tsx) and
 * then recoloured into Palette H (electric blue, mint, cyan, icy blue, graphite) so the whole field stays in palette
 * whatever body colour a character has. Each look gets two small images: a sharp one for the near layer and a slightly
 * blurred, smaller one for the far layer (the depth-of-field feel), plus a bigger one for the lead character.
 */
import { lookKey, demoTeam, type DemoBot } from "../../lib/constellationDemo";
import { loadSprites, spriteOf, type Sprite } from "../constellation/sprites";

/** Palette H hues the characters are tinted with (no orange, no violet, no pink; yellow is kept for the pépite). */
export const HERO_TINTS = {
  blue: "#1d5bff",
  mint: "#2ee6a6",
  cyan: "#22d3ee",
  icy: "#a8c8ff",
  graphite: "#7d8794",
} as const;

/** Body colour of a character → the Palette H hue it is shown in on the hero. */
const TINT_OF: Record<string, string> = {
  sky: HERO_TINTS.blue, ink: HERO_TINTS.blue, teal: HERO_TINTS.cyan, moss: HERO_TINTS.mint,
  slate: HERO_TINTS.graphite, rose: HERO_TINTS.icy, clay: HERO_TINTS.mint,
};

export interface HeroLook { near: HTMLCanvasElement; far: HTMLCanvasElement; tint: string }
export interface HeroLooks { looks: HeroLook[]; lead: HeroLook | null; pad: number }

const SIZE = 40; // the character size the sprites are drawn at (the hero shows them at 9–22 px)
const LEAD_SIZE = 84;

function canvas(n: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = Math.max(2, Math.ceil(n));
  return c;
}

/** The sprite at `px` CSS pixels of character (plus its padding), recoloured in `tint`, optionally a little blurred. */
function tinted(src: Sprite, px: number, dpr: number, tint: string, blur = 0): HTMLCanvasElement {
  const n = px * (1 + 2 * src.pad) * dpr;
  const c = canvas(n);
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  if (blur > 0) g.filter = `blur(${blur * dpr}px)`;
  g.drawImage(src.canvas, 0, 0, c.width, c.height);
  g.filter = "none";
  // Keep the light and shade, take the palette hue: the "color" blend, then the character's own outline as the mask.
  g.globalCompositeOperation = "color";
  g.fillStyle = tint;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "destination-in";
  if (blur > 0) g.filter = `blur(${blur * dpr}px)`;
  g.drawImage(src.canvas, 0, 0, c.width, c.height);
  g.filter = "none";
  g.globalCompositeOperation = "source-over";
  return c;
}

/** A made-up cast for the hero (no real data): `n` looks, and the lead (the cheffe d'équipe's design). */
export function heroCast(n: number): { cast: DemoBot[]; lead: DemoBot } {
  const team = demoTeam(n + 1, "en", 11);
  return { cast: team.bots.slice(1), lead: team.bots[0] };
}

/** Draws the cast's looks (a few at a time) and hands back the tinted images once ready. */
export async function loadHeroLooks(n: number, dpr: number, signal: { stop: boolean }): Promise<HeroLooks> {
  const { cast, lead } = heroCast(n);
  const req = (b: DemoBot, size: number) => ({ key: lookKey(b, size), size, bot: { shape: b.shape, color: b.color, name: b.name, character: b.character } });
  await loadSprites([req(lead, LEAD_SIZE), ...cast.map((b) => req(b, SIZE))], () => undefined, signal);
  const looks: HeroLook[] = [];
  let pad = 0.32;
  for (const b of cast) {
    const s = spriteOf(lookKey(b, SIZE));
    if (!s) continue;
    pad = s.pad;
    const tint = TINT_OF[b.color] ?? HERO_TINTS.icy;
    looks.push({ near: tinted(s, 24, dpr, tint), far: tinted(s, 14, dpr, tint, 0.6), tint });
  }
  const ls = spriteOf(lookKey(lead, LEAD_SIZE));
  const leadLook = ls ? { near: tinted(ls, 46, dpr, HERO_TINTS.blue), far: tinted(ls, 46, dpr, HERO_TINTS.blue), tint: HERO_TINTS.blue } : null;
  return { looks, lead: leadLook, pad };
}
