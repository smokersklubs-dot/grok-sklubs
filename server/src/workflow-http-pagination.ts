/** Read-only cursor pagination. A response can supply an opaque cursor, never a URL, method,
 * header, credential, or path. Output is all-or-error; no partial successes. */
import { boundedJson, evaluateWorkflowData, type Json } from "./workflow-data.js";
export interface HttpPagination { cursorParam: string; nextCursorPath: string; itemsPath: string; maxPages: number }
const bad = (message: string): never => { throw Error(`Pagination : ${message}`); };
function path(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 500 || !raw.startsWith("/") || /~(?![01])/.test(raw) || raw.split("/").length > 25 || raw.split("/").some(s => ["__proto__", "prototype", "constructor"].includes(s))) return bad("chemin JSON invalide.");
  return raw;
}
export function parseHttpPagination(raw: unknown): HttpPagination {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad("réglages invalides.");
  const p = raw as Record<string, unknown>;
  if (Object.keys(p).some(k => !["cursorParam", "nextCursorPath", "itemsPath", "maxPages"].includes(k))) return bad("réglages inconnus.");
  if (typeof p.cursorParam !== "string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,59}$/.test(p.cursorParam) || /^(authorization|api[_-]?key|access[_-]?token|password|secret|signature|__proto__|prototype|constructor)$/i.test(p.cursorParam)) return bad("nom du paramètre de curseur invalide.");
  const maxPages = p.maxPages ?? 10;
  if (typeof maxPages !== "number" || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 20) return bad("1 à 20 pages maximum.");
  return { cursorParam: p.cursorParam, nextCursorPath: path(p.nextCursorPath), itemsPath: path(p.itemsPath), maxPages };
}
export interface PaginationResponse { output: Json; failed: string | null; uncertain: boolean }
/** Stops on missing cursor (rather than treating malformed API data as completion), loop, cap, cancellation,
 * non-JSON, credentials collision, or oversized aggregate. Caller supplies the existing guarded transport. */
export async function collectHttpPages(url: string, pagination: HttpPagination, send: (url: string, page: number) => Promise<PaginationResponse>, signal?: AbortSignal): Promise<Json> {
  const first = new URL(url);
  if (first.username || first.password || first.hash || first.searchParams.getAll(pagination.cursorParam).length > 1) return bad("adresse initiale invalide.");
  const seen = new Set<string>();
  const start = first.searchParams.get(pagination.cursorParam);
  if (start !== null) seen.add(start);
  const items: Json[] = [];
  let current = first.toString();
  for (let page = 1; page <= pagination.maxPages; page++) {
    if (signal?.aborted) return bad("arrêt demandé.");
    const response = await send(current, page);
    if (signal?.aborted) return bad("arrêt demandé.");
    if (response.failed || response.uncertain || !response.output || typeof response.output !== "object" || Array.isArray(response.output) || response.output.ok !== true || typeof response.output.contentType !== "string" || !/\bjson\b/i.test(response.output.contentType)) return bad(`échec de lecture page ${page}.`);
    let next: Json, batch: Json;
    try {
      batch = evaluateWorkflowData(response.output.body, { kind: "select", path: pagination.itemsPath });
      next = evaluateWorkflowData(response.output.body, { kind: "select", path: pagination.nextCursorPath });
    } catch { return bad(`réponse incomplète page ${page}.`); }
    if (!Array.isArray(batch)) return bad(`la page ${page} ne contient pas une liste.`);
    if (items.length + batch.length > 1000) return bad("plus de 1000 éléments.");
    items.push(...batch);
    // Verify the exact data limit of the existing workflow engine after each page.
    try { boundedJson(items); } catch { return bad("la liste dépasse la taille permise."); }
    if (next === null || next === "") return boundedJson({ status: response.output.status, ok: true, contentType: "application/json", body: { items, pages: page } });
    if (typeof next !== "string" || next.length > 1000 || /[\u0000-\u001f\u007f]/.test(next)) return bad(`curseur invalide page ${page}.`);
    if (seen.has(next)) return bad("boucle de curseurs détectée.");
    if (page === pagination.maxPages) return bad("limite de pages atteinte avant la fin.");
    seen.add(next);
    const target = new URL(first); // origin, path and other query values are immutable
    target.searchParams.set(pagination.cursorParam, next);
    if (target.toString().length > 4000) return bad("adresse suivante trop longue.");
    current = target.toString();
  }
  return bad("limite de pages atteinte.");
}
