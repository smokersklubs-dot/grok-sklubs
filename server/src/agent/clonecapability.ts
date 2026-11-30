import type { ToolSpec } from "../llm/types.js";

/**
 * The consent card for a copy of a voice or a face (consent.ts) judged by WHAT THE ACTION DOES, not only by its name
 * (sweep GDOC-DIGITAL-TWIN). An app's action called "generate" or "create" can still clone a voice: its provider says so
 * in the action's own description ("clone any voice from a 10-second sample") or asks for a person's sample in its
 * inputs (`reference_audio`, `voice_sample`, `source_face`, `driving_video`…). Either one brings the card. Like the name
 * check, a heuristic that only ever ADDS the card; a reading action (list, get, status…) is still left alone by consent.ts.
 */
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Words of a description that say the action copies someone's voice or face (French and English, accents folded). */
export const CLONE_WORDS = new RegExp([
  String.raw`\b(?:clone[sd]?|cloning|clonage|cloner)\b.{0,40}\b(?:voices?|voix|faces?|visages?|speakers?|person|personne)\b`,
  String.raw`\b(?:voices?|voix|faces?|visages?)\b.{0,30}\b(?:clone[sd]?|cloning|clonage)\b`,
  String.raw`\bface[ -]?swap|\bswap(?:s|ping)?\b.{0,20}\bfaces?\b|\bechange[rs]? (?:de |les )?visages?\b`,
  String.raw`\blip[ -]?sync|\btalking (?:avatar|head|photo|portrait)s?\b|\bdeep ?fakes?\b`,
  String.raw`\b(?:mimic|imitate|replicate|reproduce|copy|copie[rs]?|imite[rs]?|reprodui\w*)\b.{0,30}\b(?:someone'?s |a person'?s |the |une |la |sa |son )?(?:voices?|voix|faces?|visages?)\b`,
  String.raw`\b(?:from|with|a partir d'?(?:un|une)?|avec)\b.{0,20}\b(?:voice|audio|speech) samples?|\bechantillons? (?:de |d'une )?voix\b`,
].join("|"));

/** Input names that ask for a person's voice or face sample. */
export const SAMPLE_INPUT = /^(?:reference_?(?:audio|voice|speaker|face)|voice_?(?:sample|samples|reference|file|audio|prompt)|speaker_?(?:wav|audio|sample|reference)|audio_?(?:sample|prompt|reference)|source_?face|target_?face|face_?(?:image|photo|reference|source)|swap_?(?:image|face)|driving_?(?:video|audio))$/i;

export function clonesByCapability(spec: Pick<ToolSpec, "description" | "inputSchema">): boolean {
  if (CLONE_WORDS.test(fold(spec.description ?? "").replace(/[’ʼ]/g, "'"))) return true;
  const props = Object.keys((spec.inputSchema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {});
  return props.some((p) => SAMPLE_INPUT.test(p.replace(/-/g, "_")));
}
