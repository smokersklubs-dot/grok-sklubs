// @ts-check
'use strict';
/**
 * Which build of the Sklubot server this Relais talks to: GET /api/health (public) carries `version`, `commit` and
 * `builtAt` (server/src/buildinfo.ts). Shown next to the Relais's own version, so a report says both (docs/RECETTE.md).
 */

const WORD = /^[\w.:+-]{1,64}$/;

/** « 0.1.0 · 40b4f2a » from a /api/health answer, or null when it does not say. @param {unknown} data */
function serverBuildLabel(data) {
  const d = /** @type {Record<string, unknown> | null} */ (data && typeof data === 'object' ? data : null);
  if (!d || typeof d.version !== 'string' || !WORD.test(d.version)) return null;
  const commit = typeof d.commit === 'string' && /^[0-9a-f]{7,40}$/i.test(d.commit) ? d.commit.slice(0, 7).toLowerCase() : '';
  return commit ? `${d.version} · ${commit}` : d.version;
}

/**
 * @param {string} base the server's origin
 * @param {(url: string, init: Record<string, unknown>) => Promise<{ ok: boolean, json(): Promise<unknown> }>} fetchImpl
 * @returns {Promise<string | null>}
 */
async function fetchServerBuild(base, fetchImpl) {
  if (!base) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetchImpl(`${base}/api/health`, { signal: ctl.signal, cache: 'no-store' });
    return r.ok ? serverBuildLabel(await r.json()) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { serverBuildLabel, fetchServerBuild };
