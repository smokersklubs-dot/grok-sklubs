/** Paths of the library a message names as ~/files/<path>, in any language, with their extension. */
export function mentionedPaths(text: string): { path: string; ext: string }[] {
  const found = text.matchAll(/~\/files\/([\p{L}\p{M}\p{N}_./°’-]+?\.([a-z0-9]{2,5}))(?=[.!?]?(?:[\s)`"',;:»”。，、；：！？）]|$))/giu);
  return [...found].map((m) => ({ path: m[1], ext: m[2].toLowerCase() }));
}
