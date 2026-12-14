/** Stored per shot. An absent technique preserves the original Studio rendering. */
export const studioTechniques = [
  "retro-collage",
  "drawn-stroke",
  "math-geometry",
  "procedural-illustration",
  "motion-timing",
  "canvas-animation",
  "expressive-character",
  "moving-paint",
  "doodle-timelapse",
  "amethyst",
] as const;

export type StudioTechnique = (typeof studioTechniques)[number];

export function isStudioTechnique(value: unknown): value is StudioTechnique {
  return studioTechniques.some((technique) => technique === value);
}

/** The offline demo only selects an animation when the creation request names it. */
const demoNames: Record<StudioTechnique, RegExp> = {
  amethyst: /\bamethyste?\b/,
  "retro-collage": /collage|papier decoupe|paper cutout/,
  "drawn-stroke": /trait par trait|stroke by stroke|handdraw/,
  "math-geometry": /geometr|manim|pythagor/,
  "procedural-illustration": /procedur/,
  "motion-timing": /motion design|motion timing/,
  "canvas-animation": /canvas|canevas|javascript/,
  "expressive-character": /personnage expressif|expressive character/,
  "moving-paint": /peinture animee|tableau anime|moving paint|huashu/,
  "doodle-timelapse": /doodle|croquis accelere|timelapse/,
};
export function demoVideoTechnique(subject: string): StudioTechnique | undefined {
  const normalized = subject.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return studioTechniques.find(id => normalized.includes(id) || demoNames[id].test(normalized));
}

/** Explicit copy only. Keep the whole script, or refuse a draft which would lose some of it. */
export function amethystDraft(script: string) {
  const parts = script.split(/[|\r\n]+/u).map(part => part.trim()).filter(Boolean);
  const lines = parts.flatMap(part => part.match(/\S+(?:[ \t]+\S+){0,5}/gu) ?? []);
  if (!lines.length || lines.length > 60 || lines.some(line => line.length > 300)) return;
  return { title: parts[0].slice(0, 110), aspect: "vertical",
    scenes: lines.map(text => ({ text, seconds: Math.max(1.6, text.split(/\s+/).length * .42), style: "editorial", technique: "amethyst" })) };
}
