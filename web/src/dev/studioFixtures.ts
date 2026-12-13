/**
 * The Production studios (Workflow, Social, Design) in the gallery: the answers of the REAL server routes on a sample
 * account, saved by server/scripts/gallery-studio-fixtures.ts into studioFixtures.json (sample data, dev only). Times
 * move with today (the calendar and « il y a » stay current), the sample companion becomes the gallery's Juno and the
 * sample server's address the gallery's own origin.
 */
import data from "./studioFixtures.json";

const STUDIO = /^\/(workflow-|social\/|design\/)/;

function remap(v: unknown, shift: number, botId: string): unknown {
  if (Array.isArray(v)) return v.map((x) => remap(x, shift, botId));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /At$/.test(k) && typeof x === "number" && x > 1e12 ? x + shift : /At$/.test(k) && typeof x === "string" && /^\d{4}-\d\d-\d\dT/.test(x) ? new Date(Date.parse(x) + shift).toISOString() : remap(x, shift, botId)]));
  if (typeof v === "string") return v.split(data.botId).join(botId).split("https://bots.example.test").join(location.origin);
  return v;
}

/** The sample answer of a studio GET (undefined: not a studio path; null: not found). */
export function studioGet(path: string, search: URLSearchParams, botId: string): unknown {
  if (!STUDIO.test(path)) return undefined;
  const key = search.get("workflowId") ? `${path}?workflowId=${search.get("workflowId")}` : path;
  const a = (data.answers as Record<string, unknown>)[key];
  if (a === undefined) return null;
  // Whole days, so a post planned at 9 h stays at 9 h.
  const shift = Math.round((Date.now() - data.generatedAt) / 86_400_000) * 86_400_000;
  return remap(a, shift, botId);
}
