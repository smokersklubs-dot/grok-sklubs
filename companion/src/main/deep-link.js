// @ts-check
'use strict';
/**
 * « Ouvrir l'appli Sklubot » from a web page: the link `sklubot://relier` (web/src/lib/linkMode.ts).
 *
 * The page in a browser cannot link this computer itself: it only asks the system to open this app. The app then
 * does exactly what the menu item « Relier cet ordinateur… » does: it shows its window and, once someone is signed in
 * there, asks its own native question « Laisser tes bots utiliser cet ordinateur ? » (auto-link.js). So:
 *  - TWO actions exist: `sklubot://relier`, and `sklubot://app/<token>` (ART-08: open an installed creation in its own
 *    window, installed-apps.js; the token is the creation's public page token, nothing else). Every other host or
 *    path is ignored entirely (and logged);
 *  - the link never carries anything: a query string or a fragment is dropped without being read (and logged), so a
 *    page can never pass a code, an account or a server. Linking always uses the session signed in in this app's
 *    window and the person's « Oui » on this computer: a malicious page can at most make the app ask its owner;
 *  - a request is remembered for a short while only, so a sign-in finished much later does not pop a question.
 *
 * How links arrive (https://www.electronjs.org/docs/latest/tutorial/launch-app-from-url-in-another-app):
 *  - Windows and Linux: as a command-line argument, of the first launch (process.argv) or of a second launch handed
 *    to the running app (app 'second-instance', https://www.electronjs.org/docs/latest/api/app#event-second-instance:
 *    "argv will not be exactly the same list of arguments", so the whole list is searched);
 *  - macOS: the app 'open-url' event (https://www.electronjs.org/docs/latest/api/app#event-open-url-macos).
 * Registration: package.json build.protocols (electron-builder's `Protocol` option, typed in
 * node_modules/app-builder-lib/out/options/PlatformSpecificBuildOptions.d.ts: the macOS Info.plist, and the Linux
 * .desktop MimeType x-scheme-handler/sklubot in LinuxTargetHelper.js), plus app.setAsDefaultProtocolClient at run time
 * for Windows (main.js registerProtocol). The Android app uses sklubot://relay for itself: ignored here.
 * Pure logic (unit-tested in test/unit/deep-link.test.js); main.js wires Electron.
 */

const SCHEME = 'sklubot';
const APP_TOKEN = /^[A-Za-z0-9_-]{12,64}$/;
const ACTION_LINK = 'relier';
/** How long a « relier » request waits for a signed-in page to take it. */
const REQUEST_TTL_MS = 15 * 60_000;

/** For the log: never a whole address a page made up. @param {unknown} raw */
function shown(raw) {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 120);
}

/**
 * @param {unknown} raw what the system handed over
 * @returns {{ action: 'link', dropped: boolean } | { action: 'app', token: string, dropped: boolean } | { action: null, reason: 'not_ours' | 'unknown' }}
 *   dropped: a query string or fragment was there and was thrown away unread.
 */
function parseDeepLink(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return { action: null, reason: 'not_ours' };
  const s = raw.trim();
  if (!s.toLowerCase().startsWith(`${SCHEME}:`)) return { action: null, reason: 'not_ours' };
  // Everything after the first ? or # is dropped before anything else looks at it.
  const cut = s.search(/[?#]/);
  const bare = cut < 0 ? s : s.slice(0, cut);
  const dropped = cut >= 0;
  // Exactly sklubot://relier (a trailing slash is added by some browsers and systems). No user, port or path.
  if (bare.toLowerCase() === `${SCHEME}://${ACTION_LINK}` || bare.toLowerCase() === `${SCHEME}://${ACTION_LINK}/`) return { action: 'link', dropped };
  // sklubot://app/<token>, exactly (the token is case-sensitive; a trailing slash is tolerated).
  const app = /^sklubot:\/\/app\/([^/]+)\/?$/i.exec(bare);
  if (app && APP_TOKEN.test(app[1])) return { action: 'app', token: app[1], dropped };
  return { action: null, reason: 'unknown' };
}

/** The first `sklubot:` argument of a command line, or null. @param {unknown} argv */
function findDeepLink(argv) {
  if (!Array.isArray(argv)) return null;
  for (const a of argv) if (typeof a === 'string' && a.trim().toLowerCase().startsWith(`${SCHEME}:`)) return a;
  return null;
}

/**
 * One pending « relier » request, taken once by the signed-in page (window.sklubotDesktop.relay.takeLinkRequest()).
 * @param {{ now?: () => number, ttlMs?: number }} [o]
 */
function createLinkRequests(o = {}) {
  const now = o.now || Date.now;
  const ttl = o.ttlMs ?? REQUEST_TTL_MS;
  let at = 0;
  return {
    request() { at = now(); },
    /** True once per request, while it is fresh. */
    take() {
      const fresh = at > 0 && now() - at <= ttl;
      at = 0;
      return fresh;
    },
    get pending() { return at > 0 && now() - at <= ttl; },
  };
}

module.exports = { SCHEME, ACTION_LINK, REQUEST_TTL_MS, parseDeepLink, findDeepLink, createLinkRequests, shown };
