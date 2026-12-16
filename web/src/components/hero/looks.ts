/**
 * The hero network's little characters: our own « Compagnons » (server/src/companions.ts), drawn once by the character
 * system (sprites.tsx) and shown in their own colours, never recoloured (owner decision: the colour restriction of
 * Palette H is lifted for the characters). Each look gets two small images: a sharp one for the near layer and a
 * slightly blurred, smaller one for the far layer (the depth-of-field feel), plus a bigger one for the lead character.
 */
import { lookKey, demoTeam, type DemoBot } from "../../lib/constellationDemo";
import { loadSprites, spriteOf, type Sprite } from "../constellation/sprites";

export interface HeroLook { near: HTMLCanvasElement; far: HTMLCanvasElement }
export interface HeroLooks { looks: HeroLook[]; lead: HeroLook | null; pad: number }

const SIZE = 40; // the character size the sprites are drawn at (the hero shows them at 9–22 px)
const LEAD_SIZE = 84;

function canvas(n: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = Math.max(2, Math.ceil(n));
  return c;
}

/** The sprite at `px` CSS pixels of character (plus its padding), in its own colours, optionally a little blurred. */
function scaled(src: Sprite, px: number, dpr: number, blur = 0): HTMLCanvasElement {
  const n = px * (1 + 2 * src.pad) * dpr;
  const c = canvas(n);
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  if (blur > 0) g.filter = `blur(${blur * dpr}px)`;
  g.drawImage(src.canvas, 0, 0, c.width, c.height);
  g.filter = "none";
  return c;
}

/** A made-up cast for the hero (no real data): `n` looks, and the lead (the cheffe d'équipe's design). */
export function heroCast(n: number): { cast: DemoBot[]; lead: DemoBot } {
  const team = demoTeam(n + 1, "en", 11);
  return { cast: team.bots.slice(1), lead: team.bots[0] };
}

/** Draws the cast's looks (a few at a time) and hands back their images once ready. */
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
    looks.push({ near: scaled(s, 24, dpr), far: scaled(s, 14, dpr, 0.6) });
  }
  const ls = spriteOf(lookKey(lead, LEAD_SIZE));
  const leadLook = ls ? { near: scaled(ls, 46, dpr), far: scaled(ls, 46, dpr) } : null;
  return { looks, lead: leadLook, pad };
}
