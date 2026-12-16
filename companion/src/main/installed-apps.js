// @ts-check
'use strict';
/**
 * ART-08 — a Sklubot creation (an artifact) installed as an application on this computer.
 *
 * An installed application is NOT a copy of the creation: it is a window of this same desktop app that opens the
 * creation's « app mode » page on the user's own server (`<server>/?app=<token>`, web/src/components/AppMode.tsx), in the
 * same signed-in partition and under the same navigation and permission rules as the main window (app-window.js). So:
 *  - the code, the versions and the data stay on the server (one source of truth): an update made from the chat or the
 *    Atelier is what the window shows next time, and uninstalling never deletes the creation or its data;
 *  - the link `sklubot://app/<token>` and the shortcut only carry the creation's public page token (the same token as
 *    its address): never a session, a server or a secret. The server still checks the signed-in account;
 *  - a shortcut (Windows: a .lnk on the desktop; Linux: a .desktop entry in the applications menu) is only written after
 *    the person says « Installer » in a native dialog of this app. macOS has no per-application shortcut here (an
 *    .app bundle would be a second application to sign): the app is opened from the Sklubot menu › Applications.
 * Pure logic, unit-tested in test/unit/installed-apps.test.js; app-window.js wires Electron.
 */
const path = require('node:path');

/** A creation's public token (pages.token: url-safe, no dot, no slash). */
const TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;
const MAX_APPS = 100;
const DEFAULT_TITLE = 'Application Sklubot';

/** @param {unknown} t */
const validToken = (t) => typeof t === 'string' && TOKEN_RE.test(t);

/** A title safe to show and to write in a dialog, a menu or a .desktop entry. @param {unknown} raw */
function cleanTitle(raw) {
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return s || DEFAULT_TITLE;
}

/** A file name from a title: letters, digits, spaces, dashes and underscores only (no dot, no slash). @param {string} title */
function fileTitle(title) {
  const s = cleanTitle(title).normalize('NFC').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return s || 'Application Sklubot';
}

/** The page the window shows. @param {string} origin @param {string} token */
function appUrl(origin, token) {
  if (!validToken(token)) throw new Error('invalid token');
  return `${origin}/?app=${token}`;
}

/** @param {string} token */
const appLink = (token) => `sklubot://app/${token}`;

/**
 * @typedef {{ token: string, title: string, server: string, installedAt: number, shortcut: string | null }} InstalledApp
 * @param {unknown} raw entries read back from sklubot.json
 * @returns {InstalledApp[]}
 */
function cleanApps(raw) {
  if (!Array.isArray(raw)) return [];
  /** @type {InstalledApp[]} */ const out = [];
  const seen = new Set();
  for (const a of raw) {
    if (!a || typeof a !== 'object' || !validToken(a.token) || seen.has(a.token)) continue;
    if (typeof a.server !== 'string' || !/^https?:\/\/[^/\s]+$/.test(a.server)) continue;
    seen.add(a.token);
    out.push({
      token: a.token, title: cleanTitle(a.title), server: a.server,
      installedAt: Number.isFinite(a.installedAt) ? Number(a.installedAt) : 0,
      shortcut: typeof a.shortcut === 'string' && path.isAbsolute(a.shortcut) ? a.shortcut : null,
    });
    if (out.length >= MAX_APPS) break;
  }
  return out;
}

/**
 * Where the shortcut goes and what it contains. Nothing is written here.
 * @param {{ platform: string, token: string, title: string, exe: string, desktopDir: string, appsDir: string, icon: string, taken?: (p: string) => boolean }} o
 * @returns {{ kind: 'lnk', path: string, options: { target: string, args: string, description: string, icon: string, iconIndex: number, appUserModelId: string } }
 *   | { kind: 'desktop-entry', path: string, content: string } | { kind: 'none' }}
 */
function shortcutPlan(o) {
  if (!validToken(o.token)) throw new Error('invalid token');
  const title = cleanTitle(o.title);
  if (o.platform === 'win32') {
    let p = path.join(o.desktopDir, `${fileTitle(title)}.lnk`);
    if (o.taken && o.taken(p)) p = path.join(o.desktopDir, `${fileTitle(title)} ${o.token.slice(0, 6)}.lnk`);
    return { kind: 'lnk', path: p, options: { target: o.exe, args: appLink(o.token), description: title, icon: o.icon || o.exe, iconIndex: 0, appUserModelId: appUserModelId(o.token) } };
  }
  if (o.platform === 'linux') {
    return { kind: 'desktop-entry', path: path.join(o.appsDir, `sklubot-app-${o.token}.desktop`), content: desktopEntry(title, o.exe, o.token, o.icon) };
  }
  return { kind: 'none' };
}

/** Windows groups a window with its pinned shortcut by this id. @param {string} token */
const appUserModelId = (token) => `fr.sklubot.app.${token}`;

/**
 * A freedesktop .desktop entry (https://specifications.freedesktop.org/desktop-entry-spec/latest/): the Name is one
 * line; Exec quotes the program (inside quotes, " ` $ \ are escaped) and doubles % (field codes).
 * @param {string} title @param {string} exe @param {string} token @param {string} icon
 */
function desktopEntry(title, exe, token, icon) {
  const line = (s) => String(s).replace(/[\r\n]/g, ' ');
  const quoted = `"${String(exe).replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%')}"`;
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${line(cleanTitle(title))}`,
    'Comment=Sklubot',
    `Exec=${quoted} ${appLink(token)}`,
    ...(icon ? [`Icon=${line(icon)}`] : []),
    'Terminal=false',
    'Categories=Office;',
    `StartupWMClass=sklubot-app-${token}`,
    '',
  ].join('\n');
}

module.exports = { TOKEN_RE, MAX_APPS, validToken, cleanTitle, fileTitle, appUrl, appLink, cleanApps, shortcutPlan, desktopEntry, appUserModelId };
