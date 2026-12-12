export function hostOf(url: unknown): string | undefined {
  try { return new URL(/^[a-z]+:/i.test(String(url)) ? String(url) : `https://${url}`).hostname.replace(/^www\./, ""); } catch { return undefined; }
}
export { readsKeptOutput } from "./tool-output-path.js";
