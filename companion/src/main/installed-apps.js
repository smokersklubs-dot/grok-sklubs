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
const fs = require('node:fs');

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
  // Windows reserves these names even when a file extension is appended.
  return /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])$/i.test(s) ? `Application ${s}` : s || DEFAULT_TITLE;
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
    const base = fileTitle(title);
    const candidates = [base, `${base} ${o.token.slice(0, 6)}`, ...Array.from({ length: MAX_APPS }, (_, i) => `${base} ${o.token.slice(0, 6)}-${i + 2}`)];
    const name = candidates.find((candidate) => !o.taken?.(path.join(o.desktopDir, `${candidate}.lnk`)));
    if (!name) throw new Error('shortcut names occupied');
    const p = path.join(o.desktopDir, `${name}.lnk`);
    return { kind: 'lnk', path: p, options: { target: o.exe, args: appLink(o.token), description: title, icon: o.icon || o.exe, iconIndex: 0, appUserModelId: appUserModelId(o.token) } };
  }
  if (o.platform === 'linux') {
    const p = path.join(o.appsDir, `sklubot-app-${o.token}.desktop`);
    if (o.taken?.(p)) throw new Error('shortcut already exists');
    return { kind: 'desktop-entry', path: p, content: desktopEntry(title, o.exe, o.token, o.icon) };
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

/** Write a new shortcut without replacing an existing file, including dangling symlinks.
 * @param {ReturnType<typeof shortcutPlan>} plan
 * @param {(p: string, options: {target:string,args:string,description:string,icon:string,iconIndex:number,appUserModelId:string}) => boolean} createLink
 * @returns {string | null}
 */
function writeShortcutExclusive(plan, createLink) {
  if (plan.kind === 'none') return null;
  if (plan.kind === 'desktop-entry') {
    fs.mkdirSync(path.dirname(plan.path), { recursive: true });
    fs.writeFileSync(plan.path, plan.content, { mode: 0o644, flag: 'wx' });
  } else {
    // Electron's `create` may replace a .lnk. Stage in a private directory, then copy exclusively.
    const staging = fs.mkdtempSync(path.join(path.dirname(plan.path), '.sklubot-shortcut-'));
    try {
      const tmp = path.join(staging, 'app.lnk');
      if (!createLink(tmp, plan.options)) throw new Error('shortcut');
      fs.copyFileSync(tmp, plan.path, fs.constants.COPYFILE_EXCL);
    } finally { try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* do not undo a successful exclusive copy */ } }
  }
  return plan.path;
}

/** A stored path is not proof of ownership: verify the location, regular file and app identity before removal.
 * @param {{ platform: string, token: string, shortcut: string | null, desktopDir: string, appsDir: string, exe: string, readLink: (p: string) => {args?:string,target?:string,appUserModelId?:string} }} o
 */
function ownsShortcut(o) {
  if (!o.shortcut || !validToken(o.token)) return false;
  try {
    const p = path.resolve(o.shortcut);
    const stat = fs.lstatSync(p);
    if (!stat.isFile() || stat.size > 64 * 1024) return false;
    if (o.platform === 'linux') {
      if (p !== path.resolve(o.appsDir, `sklubot-app-${o.token}.desktop`)) return false;
      const body = fs.readFileSync(p, 'utf8');
      const lines = body.split(/\r?\n/);
      const execs = lines.filter((line) => line.startsWith('Exec='));
      return lines[0] === '[Desktop Entry]' && lines.includes(`StartupWMClass=sklubot-app-${o.token}`) &&
        execs.length === 1 && execs[0].endsWith(` ${appLink(o.token)}`);
    }
    if (o.platform === 'win32') {
      if (path.dirname(p).toLowerCase() !== path.resolve(o.desktopDir).toLowerCase() || path.extname(p).toLowerCase() !== '.lnk') return false;
      const details = o.readLink(p);
      return details.args === appLink(o.token) && (details.appUserModelId === appUserModelId(o.token) ||
        (!!details.target && path.resolve(details.target).toLowerCase() === path.resolve(o.exe).toLowerCase()));
    }
  } catch { /* missing, foreign, or unreadable: never delete */ }
  return false;
}

module.exports = { writeShortcutExclusive, ownsShortcut, TOKEN_RE, MAX_APPS, validToken, cleanTitle, fileTitle, appUrl, appLink, cleanApps, shortcutPlan, desktopEntry, appUserModelId };
