// @ts-check
'use strict';
/**
 * Sklubot desktop app — the main window that shows the user's Sklubot web app, the first-launch server screen,
 * the application menu, the unread badge and the "update available" check.
 *
 * Security (https://www.electronjs.org/docs/latest/tutorial/security):
 *  - contextIsolation on, nodeIntegration off, sandbox on, a minimal preload (src/preload/web-preload.js);
 *  - the web app runs in its own persistent partition ("persist:sklubot"): its cookies survive restarts, and the
 *    relay's local windows (default session, every permission denied) are not affected by anything below;
 *  - only the configured server origin loads in the window (will-navigate / will-redirect); other links open in the
 *    system browser through shell.openExternal after validation (http, https, mailto only);
 *  - permission requests (microphone, notifications, clipboard, full screen) are granted to the server origin only
 *    (session.setPermissionRequestHandler / setPermissionCheckHandler); everything else is denied.
 */
const path = require('node:path');
const { app, BrowserWindow, Menu, shell, session, ipcMain, screen, nativeImage, dialog, net } = require('electron');
const core = require('./desktop-core');
const { createLinkRequests } = require('./deep-link');
const fs = require('node:fs');
const apps = require('./installed-apps');
const {openOwnerTerminal} = require('./owner-terminal-window');

const PARTITION = 'persist:sklubot';
const OAUTH_FRAME = 'sklubot-oauth'; // the name web/src/lib/oauth.ts gives its sign-in popup
const RELEASES_API = 'https://api.github.com/repos/smokersklubs-dot/grok-sklubs/releases?per_page=30';
const RELEASES_PAGE = 'https://github.com/smokersklubs-dot/grok-sklubs/releases';
const DEFAULT_SERVER = 'https://sklubot.sklubs.fr';

/**
 * @param {{
 *   settings: import('./app-settings').AppSettings,
 *   tr: (key: string, vars?: Record<string, string|number>) => string,
 *   dict: () => Record<string, string>,
 *   lang: () => string,
 *   assets: string,
 *   renderer: string,
 *   preloadDir: string,
 *   keepInBackground: () => boolean,
 *   openRelay: () => void,
 *   quit: () => void,
 *   isQuitting: () => boolean,
 *   getAutostart: () => boolean,
 *   setAutostart: (on: boolean) => void,
 *   onBadge: (n: number) => void,
 *   initialServer?: () => string | null,
 *   autoLink?: ReturnType<typeof import('./auto-link').createAutoLink>,
 *   openRelayPanel?: () => void,
 *   log: (e: Record<string, any>) => void,
 * }} o
 */
function createAppShell(o) {
  /** @type {Electron.BrowserWindow | null} */ let webWin = null;
  /** @type {Electron.BrowserWindow | null} */ let setupWin = null;
  /** @type {string | null} */ let setupError = null;
  /** @type {string} */ let lastRejected = '';
  /** @type {{ version: string, url: string } | null} */ let update = null;
  let badge = 0;
  let saveTimer = /** @type {NodeJS.Timeout | null} */ (null);
  /** « Relier cet ordinateur » asked from outside the page (menu, tray, sklubot://relier): taken by the signed-in page. */
  const linkRequests = createLinkRequests();
  /** ART-08: one window per installed application, by creation token (installed-apps.js). @type {Map<string, Electron.BrowserWindow>} */
  const appWins = new Map();
  let appOperation = false;

  const tr = o.tr;
  const origin = () => o.settings.server;
  const webSession = () => session.fromPartition(PARTITION);
  const icon = () => path.join(o.assets, 'icon.png');

  // ───────────── permissions: only the server origin, only what the web app uses ─────────────
  function setupSession() {
    const ses = webSession();
    ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
      const ok = core.permissionAllowed(permission, details && details.requestingUrl, origin(), /** @type {any} */ (details));
      if (!ok) o.log({ kind: 'desktop.permission.denied', permission, from: core.originOf((details && details.requestingUrl) || '') });
      callback(ok);
    });
    ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) =>
      core.permissionAllowed(permission, (details && details.requestingUrl) || requestingOrigin, origin(), /** @type {any} */ (details)));
    // Screen sharing is not offered by the web app: no display-media handler is installed, so such requests fail.
  }

  /** @param {string} url */
  function openExternal(url) {
    if (!core.externalAllowed(url)) { o.log({ kind: 'desktop.external.refused', url: String(url).slice(0, 200) }); return false; }
    shell.openExternal(url).catch(() => undefined);
    return true;
  }

  /**
   * Navigation rules for a window that shows the server's pages: the server origin stays, anything else goes to
   * the system browser.
   * @param {Electron.WebContents} wc
   */
  function lockToOrigin(wc) {
    wc.on('will-navigate', (e, url) => {
      if (core.sameOrigin(url, origin())) return;
      e.preventDefault();
      openExternal(url);
    });
    wc.on('will-redirect', (e, url) => {
      if (!e.isMainFrame || core.sameOrigin(url, origin())) return;
      e.preventDefault();
      openExternal(url);
    });
    wc.setWindowOpenHandler(({ url, frameName }) => {
      // The connectors' sign-in popup (web/src/lib/oauth.ts): opened blank, then sent to the provider's page.
      // It gets no preload powers and every permission is refused (wrong origin), but it shares the cookies so the
      // server's callback page can finish the sign-in.
      if (frameName === OAUTH_FRAME && (url === 'about:blank' || url === '')) {
        return { action: 'allow', overrideBrowserWindowOptions: popupOptions(520, 720) };
      }
      if (core.sameOrigin(url, origin())) return { action: 'allow', overrideBrowserWindowOptions: popupOptions(1000, 760) };
      openExternal(url);
      return { action: 'deny' };
    });
    wc.on('did-create-window', (child, details) => {
      child.removeMenu();
      if (details.frameName === OAUTH_FRAME) lockPopup(child.webContents);
      else lockToOrigin(child.webContents);
    });
    wc.on('context-menu', (_e, p) => contextMenu(wc, p));
  }

  /** The sign-in popup may browse the provider's https pages; it cannot open further windows. @param {Electron.WebContents} wc */
  function lockPopup(wc) {
    wc.on('will-navigate', (e, url) => { if (!/^https?:/i.test(url)) e.preventDefault(); });
    wc.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  }

  /** @param {number} width @param {number} height @returns {Electron.BrowserWindowConstructorOptions} */
  function popupOptions(width, height) {
    return {
      width, height, autoHideMenuBar: true, icon: icon(),
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, partition: PARTITION },
    };
  }

  /** Right-click menu: Electron shows none by default. @param {Electron.WebContents} wc @param {Electron.ContextMenuParams} p */
  function contextMenu(wc, p) {
    /** @type {Electron.MenuItemConstructorOptions[]} */
    const items = [];
    for (const s of (p.dictionarySuggestions || []).slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
    if (items.length) items.push({ type: 'separator' });
    if (p.linkURL && /^https?:|^mailto:/i.test(p.linkURL)) {
      items.push({ label: tr('desk.ctx.openLink'), click: () => openExternal(p.linkURL) });
      items.push({ label: tr('desk.ctx.copyLink'), click: () => require('electron').clipboard.writeText(p.linkURL) });
      items.push({ type: 'separator' });
    }
    if (p.isEditable) items.push({ role: 'cut', label: tr('desk.edit.cut'), enabled: p.editFlags.canCut });
    if (p.selectionText || p.isEditable) items.push({ role: 'copy', label: tr('desk.edit.copy'), enabled: p.editFlags.canCopy });
    if (p.isEditable) items.push({ role: 'paste', label: tr('desk.edit.paste'), enabled: p.editFlags.canPaste });
    if (p.isEditable) items.push({ role: 'selectAll', label: tr('desk.edit.selectAll') });
    while (items.length && items[items.length - 1].type === 'separator') items.pop();
    if (items.length) Menu.buildFromTemplate(items).popup();
  }

  // ───────────── main window ─────────────
  function show() {
    // A normal client is never asked for an address: the first launch opens Sklubot's own server (or the server an
    // older Relais of this computer was already using). « Changer de serveur » in the menu stays for self-hosting.
    if (!origin()) {
      let first = DEFAULT_SERVER;
      try { const prev = o.initialServer && o.initialServer(); if (prev) first = core.normalizeAppServer(prev).origin; } catch { /* keep the default */ }
      try { o.settings.setServer(first); } catch { return showSetup(); }
      o.log({ kind: 'desktop.server.default', server: first });
      buildMenu();
    }
    showWeb();
  }

  function showWeb() {
    const server = origin();
    if (!server) return showSetup();
    if (webWin && !webWin.isDestroyed()) {
      if (webWin.isMinimized()) webWin.restore();
      webWin.show();
      webWin.focus();
      return;
    }
    const saved = core.visibleBounds(o.settings.s.bounds, screen.getAllDisplays().map((d) => d.workArea));
    webWin = new BrowserWindow({
      width: saved ? saved.width : 1280,
      height: saved ? saved.height : 820,
      ...(saved ? { x: saved.x, y: saved.y } : {}),
      minWidth: 420, minHeight: 480,
      title: 'Sklubot',
      icon: icon(),
      backgroundColor: '#121212',
      show: false,
      webPreferences: {
        preload: path.join(o.preloadDir, 'web-preload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        partition: PARTITION,
        spellcheck: true,
      },
    });
    if (o.settings.s.maximized) webWin.maximize();
    const wc = webWin.webContents;
    lockToOrigin(wc);
    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      // -3 is ERR_ABORTED (a navigation replaced by another one): not an error worth a page.
      if (!isMainFrame || code === -3 || !webWin) return;
      webWin.loadFile(path.join(o.renderer, 'offline.html'), { query: { server: origin() || '', error: desc || String(code), lang: o.lang() } }).catch(() => undefined);
      void url;
    });
    wc.on('render-process-gone', (_e, d) => o.log({ kind: 'desktop.renderer.gone', reason: d.reason }));
    webWin.loadURL(`${server}/`).catch(() => undefined);
    webWin.once('ready-to-show', () => webWin && webWin.show());
    const remember = () => {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(saveBounds, 600);
    };
    webWin.on('resize', remember);
    webWin.on('move', remember);
    webWin.on('close', (e) => {
      saveBounds();
      if (o.isQuitting()) return;
      // With the relay on (or on macOS, where closing a window never quits an app), the app stays in the tray / Dock.
      if (o.keepInBackground() || process.platform === 'darwin') {
        e.preventDefault();
        if (webWin && webWin.isFullScreen()) webWin.setFullScreen(false);
        webWin && webWin.hide();
        return;
      }
      e.preventDefault();
      o.quit();
    });
    webWin.on('closed', () => { webWin = null; });
    applyBadge();
  }

  function saveBounds() {
    if (!webWin || webWin.isDestroyed()) return;
    const maximized = webWin.isMaximized();
    const b = maximized || webWin.isFullScreen() ? (o.settings.s.bounds || webWin.getNormalBounds()) : webWin.getBounds();
    try { o.settings.setBounds(b, maximized); } catch { /* disk full: not important */ }
  }

  // ───────────── first launch / "Changer de serveur" ─────────────
  function showSetup() {
    if (setupWin && !setupWin.isDestroyed()) { setupWin.show(); setupWin.focus(); return; }
    setupError = null;
    lastRejected = '';
    setupWin = new BrowserWindow({
      width: 560, height: 560, minWidth: 420, minHeight: 480,
      title: 'Sklubot',
      icon: icon(),
      backgroundColor: '#121212',
      show: false,
      webPreferences: { preload: path.join(o.preloadDir, 'setup-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
    });
    const wc = setupWin.webContents;
    wc.on('will-navigate', (e) => e.preventDefault());
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    setupWin.removeMenu();
    setupWin.loadFile(path.join(o.renderer, 'server.html'));
    setupWin.once('ready-to-show', () => setupWin && setupWin.show());
    setupWin.on('closed', () => {
      setupWin = null;
      // Closing the very first screen without an address: nothing else to show, unless the relay runs.
      if (!origin() && !o.isQuitting() && !o.keepInBackground() && process.platform !== 'darwin') o.quit();
    });
  }

  /** @param {Electron.IpcMainInvokeEvent} ev */
  const fromSetup = (ev) => !!setupWin && !setupWin.isDestroyed() && ev.sender.id === setupWin.webContents.id;
  /** @param {Electron.IpcMainEvent | Electron.IpcMainInvokeEvent} ev */
  const fromWeb = (ev) => !!webWin && !webWin.isDestroyed() && ev.sender.id === webWin.webContents.id && !!ev.senderFrame && ev.senderFrame === ev.sender.mainFrame && core.sameOrigin(ev.senderFrame.url, origin());

  /** Is a Sklubot server answering at this origin? (GET /api/health, public). @param {string} base */
  async function reachable(base) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const r = await net.fetch(`${base}/api/health`, { signal: ctl.signal, cache: 'no-store' });
      clearTimeout(t);
      return r.ok;
    } catch {
      return false;
    }
  }

  // ───────────── ART-08: creations installed as applications ─────────────
  /**
   * Opens a creation in its own window: the server's « app mode » page in the same signed-in partition, locked to the
   * server origin like the main window. Its preload exposes nothing but « this is an application window ».
   * @param {string} token
   */
  function openApp(token) {
    const server = origin();
    if (!server || !apps.validToken(token)) { show(); return false; }
    const entry = o.settings.apps.find((a) => a.token === token);
    if (entry && entry.server !== server) return false;
    const open = appWins.get(token);
    if (open && !open.isDestroyed()) {
      if (open.isMinimized()) open.restore();
      open.show(); open.focus();
      return true;
    }
    const win = new BrowserWindow({
      width: 1100, height: 760, minWidth: 360, minHeight: 420,
      title: entry ? entry.title : 'Sklubot',
      icon: icon(), backgroundColor: '#121212', show: false, autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(o.preloadDir, 'app-preload.js'),
        contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, partition: PARTITION, spellcheck: true,
      },
    });
    // Windows groups this window with its own desktop shortcut (same AppUserModelID), not with the Sklubot window.
    if (process.platform === 'win32') { try { win.setAppDetails({ appId: apps.appUserModelId(token), appIconPath: icon(), relaunchCommand: `"${process.execPath}" ${apps.appLink(token)}`, relaunchDisplayName: entry ? entry.title : 'Sklubot' }); } catch { /* older Windows */ } }
    const wc = win.webContents;
    lockToOrigin(wc);
    wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3 || win.isDestroyed()) return;
      win.loadFile(path.join(o.renderer, 'offline.html'), { query: { server: origin() || '', error: desc || String(code), lang: o.lang() } }).catch(() => undefined);
    });
    win.loadURL(apps.appUrl(server, token)).catch(() => undefined);
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });
    win.on('closed', () => { appWins.delete(token); });
    appWins.set(token, win);
    o.log({ kind: 'desktop.app.open', token });
    return true;
  }

  /**
   * The window a question is attached to, so that it opens in front of it. A page can ask while its window is still
   * hidden (just loaded): wait for it to show (at most 5 s), otherwise the question would open behind it.
   * @returns {Promise<Electron.BrowserWindow | undefined>}
   */
  async function questionParent() {
    const w = webWin;
    if (!w || w.isDestroyed()) return undefined;
    if (!w.isVisible()) await new Promise((resolve) => { const t = setTimeout(resolve, 5000); w.once('show', () => { clearTimeout(t); resolve(undefined); }); });
    return !w.isDestroyed() && w.isVisible() ? w : undefined;
  }

  const shortcutDirs = () => ({ desktopDir: app.getPath('desktop'), appsDir: path.join(app.getPath('home'), '.local', 'share', 'applications') });
  const shortcutExe = () => process.env.APPIMAGE || process.execPath;
  /** @param {import('./installed-apps').InstalledApp} entry */
  function ownsShortcut(entry) {
    return apps.ownsShortcut({ platform: process.platform, token: entry.token, shortcut: entry.shortcut, ...shortcutDirs(), exe: shortcutExe(), readLink: (p) => shell.readShortcutLink(p) });
  }
  /** @param {import('./installed-apps').InstalledApp} entry */
  function removeShortcut(entry) {
    if (entry.shortcut && ownsShortcut(entry)) { try { fs.rmSync(entry.shortcut, { force: true }); } catch { /* gone or locked */ } }
  }
  /** @param {string} token @param {string} title */
  function writeShortcut(token, title) {
    const plan = apps.shortcutPlan({ platform: process.platform, token, title, exe: shortcutExe(), ...shortcutDirs(), icon: icon(), taken: (p) => fs.existsSync(p) });
    return apps.writeShortcutExclusive(plan, (p, opts) => shell.writeShortcutLink(p, 'create', opts));
  }
  /** Serialize native app dialogs and file/settings transactions. @param {() => Promise<{ok:boolean,reason?:string,shortcut?:boolean}>} action */
  async function appMutation(action) {
    if (appOperation) return { ok: false, reason: 'busy' };
    appOperation = true;
    try { return await action(); } finally { appOperation = false; }
  }

  /**
   * « Installer comme application »: asked by the signed-in page of the main window, decided by the person in a
   * native dialog of this app. @param {unknown} token @param {unknown} rawTitle
   */
  async function installApp(token, rawTitle) {
    const server = origin();
    if (!server || !apps.validToken(token)) return { ok: false, reason: 'invalid' };
    const title = apps.cleanTitle(rawTitle);
    const platform = ['win32', 'linux', 'darwin'].includes(process.platform) ? process.platform : 'darwin';
    const parent = await questionParent();
    const box = { type: /** @type {'question'} */ ('question'), buttons: [tr('desk.apps.install.ok'), tr('desk.apps.cancel')], defaultId: 0, cancelId: 1,
      title: 'Sklubot', message: tr('desk.apps.install.title', { title }), detail: tr(`desk.apps.install.detail.${platform}`), noLink: true };
    const answer = parent ? await dialog.showMessageBox(parent, box) : await dialog.showMessageBox(box);
    if (answer.response !== 0) { o.log({ kind: 'desktop.app.install.declined', token }); return { ok: false, reason: 'declined' }; }
    if (origin() !== server) return { ok: false, reason: 'invalid' };
    const previous = o.settings.apps.find((a) => a.token === token);
    if (previous && previous.server !== server) return { ok: false, reason: 'invalid' };
    if (!previous && o.settings.apps.length >= apps.MAX_APPS) return { ok: false, reason: 'full' };
    const entry = { token: /** @type {string} */ (token), title, server, installedAt: Date.now(), shortcut: /** @type {string|null} */ (null) };
    let created = false;
    try {
      // Do not remove the previous shortcut until the settings change succeeds. Keep a verified shortcut on reinstall.
      if (previous && ownsShortcut(previous)) entry.shortcut = previous.shortcut;
      else { entry.shortcut = writeShortcut(entry.token, title); created = !!entry.shortcut; }
      if (!o.settings.putApp(entry)) throw new Error('full');
    } catch (e) {
      if (created) removeShortcut(entry);
      o.log({ kind: 'desktop.app.install.failed', token, error: String(/** @type {any} */ (e).message || e).slice(0, 200) });
      return { ok: false, reason: 'shortcut' };
    }
    o.log({ kind: 'desktop.app.installed', token, shortcut: !!entry.shortcut });
    buildMenu();
    openApp(/** @type {string} */ (token));
    return { ok: true, shortcut: !!entry.shortcut };
  }

  /** Removes the shortcut and the entry; never the creation or its data on the server. @param {unknown} token */
  async function uninstallApp(token) {
    if (!apps.validToken(token)) return { ok: false, reason: 'invalid' };
    const entry = o.settings.apps.find((a) => a.token === token);
    if (!entry || entry.server !== origin()) return { ok: false, reason: 'missing' };
    const parent = await questionParent();
    const box = { type: /** @type {'question'} */ ('question'), buttons: [tr('desk.apps.uninstall.ok'), tr('desk.apps.cancel')], defaultId: 1, cancelId: 1,
      title: 'Sklubot', message: tr('desk.apps.uninstall.title', { title: entry.title }), detail: tr('desk.apps.uninstall.detail'), noLink: true };
    const answer = parent ? await dialog.showMessageBox(parent, box) : await dialog.showMessageBox(box);
    if (answer.response !== 0) return { ok: false, reason: 'declined' };
    if (entry.server !== origin()) return { ok: false, reason: 'invalid' };
    try { o.settings.removeApp(entry.token); } catch { return { ok: false, reason: 'shortcut' }; }
    removeShortcut(entry);
    const win = appWins.get(entry.token);
    if (win && !win.isDestroyed()) win.close();
    o.log({ kind: 'desktop.app.uninstalled', token: entry.token });
    buildMenu();
    return { ok: true };
  }

  /** What the page may know: the apps installed for the server it is on (id = the creation's page identifier). */
  const listApps = () => o.settings.apps.filter((a) => a.server === origin()).map((a) => ({ id: a.token, title: a.title, installedAt: a.installedAt, shortcut: !!a.shortcut }));

  function registerIpc() {
    ipcMain.handle('setup:get', (ev) => {
      if (!fromSetup(ev)) return null;
      return { lang: o.lang(), dict: o.dict(), server: origin() || DEFAULT_SERVER, canCancel: !!origin(), error: setupError };
    });
    ipcMain.handle('setup:submit', async (ev, input) => {
      if (!fromSetup(ev)) return { ok: false };
      let parsed;
      try {
        parsed = core.normalizeAppServer(String(input || ''));
      } catch (e) {
        return { ok: false, error: tr(/** @type {any} */ (e).code === 'insecure' ? 'desk.setup.err.insecure' : 'desk.setup.err.invalid') };
      }
      // A second "Continuer" with the same address uses it even if it did not answer (server starting, captive portal…).
      if (lastRejected !== parsed.origin && !(await reachable(parsed.origin))) {
        lastRejected = parsed.origin;
        return { ok: false, error: tr('desk.setup.err.unreachable') };
      }
      const changed = parsed.origin !== origin();
      o.settings.setServer(parsed.origin);
      if (changed) for (const win of appWins.values()) if (!win.isDestroyed()) win.destroy();
      o.log({ kind: 'desktop.server', server: parsed.origin });
      buildMenu();
      if (changed && webWin && !webWin.isDestroyed()) webWin.loadURL(`${parsed.origin}/`).catch(() => undefined);
      // Open the main window first: closing the last window first would end the app ("window-all-closed").
      showWeb();
      const done = setupWin;
      setupWin = null;
      if (done && !done.isDestroyed()) done.destroy();
      return { ok: true };
    });
    ipcMain.handle('setup:cancel', (ev) => {
      if (!fromSetup(ev) || !origin()) return false;
      if (setupWin && !setupWin.isDestroyed()) setupWin.close();
      return true;
    });
    // Unread count from the web app (window.sklubotDesktop.setBadge). Only from the main window showing the server origin.
    ipcMain.on('desktop:badge', (ev, n) => {
      const v = core.badgeCount(n);
      if (v === null || !fromWeb(ev)) return;
      badge = v;
      applyBadge();
    });
    // A click on one of the web app's notifications brings the window back (it may be hidden in the tray).
    ipcMain.on('desktop:focus', (ev) => { if (fromWeb(ev)) showWeb(); });
    // « Laisser tes bots utiliser cet ordinateur ? » (auto-link.js): only the signed-in page of the server shown here
    // may ask; the consent itself is a native dialog of this app, and the page only ever receives the one-time code.
    ipcMain.handle('desktop:relay-status', (ev) => (fromWeb(ev) && o.autoLink ? o.autoLink.status() : null));
    ipcMain.handle('desktop:relay-link', async (ev, opts) => {
      if (!fromWeb(ev) || !o.autoLink) return { ok: false, reason: 'busy' };
      const ok = opts && typeof opts === 'object';
      return o.autoLink.link({ auto: !!(ok && opts.auto === true), relink: !!(ok && opts.relink === true) });
    });
    // « Relier cet ordinateur… » (menu, tray, sklubot://relier): the page takes the request once it is signed in, then
    // asks through desktop:relay-link like its own button. Nothing travels with it: no code, no account.
    ipcMain.handle('desktop:link-take', (ev) => (fromWeb(ev) ? linkRequests.take() : false));
    // Pause, resume and unlock stay on the computer: the page can only open the relay window, never press its buttons.
    ipcMain.on('desktop:relay-open', (ev) => { if (fromWeb(ev) && o.openRelayPanel) o.openRelayPanel(); });
    // ART-08: installed applications. Only the signed-in page of the main window may ask; installing and uninstalling
    // are decided in this app's own dialogs. The page gets a list of tokens and titles, never a path.
    ipcMain.handle('desktop:apps-list', (ev) => (fromWeb(ev) ? listApps() : []));
    ipcMain.handle('desktop:apps-install', (ev, token, title) => (fromWeb(ev) ? appMutation(() => installApp(token, title)) : { ok: false, reason: 'invalid' }));
    ipcMain.handle('desktop:apps-uninstall', (ev, token) => (fromWeb(ev) ? appMutation(() => uninstallApp(token)) : { ok: false, reason: 'invalid' }));
    ipcMain.handle('desktop:apps-open', (ev, token) => (fromWeb(ev) && typeof token === 'string' ? openApp(token) : false));
  }

  function applyBadge() {
    try {
      // macOS Dock and Linux Unity launchers (https://www.electronjs.org/docs/latest/api/app#appsetbadgecountcount-linux-macos).
      if (process.platform !== 'win32') app.setBadgeCount(badge);
      // Windows taskbar overlay (https://www.electronjs.org/docs/latest/api/browser-window#winsetoverlayiconoverlay-description-windows).
      if (process.platform === 'win32' && webWin && !webWin.isDestroyed()) {
        webWin.setOverlayIcon(badge > 0 ? nativeImage.createFromPath(path.join(o.assets, 'badge.png')) : null, badge > 0 ? tr('desk.badge', { n: badge }) : '');
      }
    } catch { /* not supported on this desktop */ }
    o.onBadge(badge);
  }

  // ───────────── menu ─────────────
  function buildMenu() {
    const server = origin();
    const mac = process.platform === 'darwin';
    /** @type {Electron.MenuItemConstructorOptions[]} */
    const appItems = [
      { label: tr('desk.menu.reload'), accelerator: 'CmdOrCtrl+R', enabled: !!server, click: () => reload() },
      { label: tr('desk.menu.server'), click: () => showSetup() },
      { label: tr('desk.menu.browser'), enabled: !!server, click: () => { const u = currentUrl(); if (u) openExternal(u); } },
      { type: 'separator' },
      { label: tr('desk.menu.link'), enabled: !!server, click: () => requestLink('menu') },
      { label: tr('desk.menu.relay'), click: () => o.openRelay() },
      ...(process.platform==='win32' ? [{label:'Terminal Windows',click:()=>{openOwnerTerminal();}}] : []),
      {
        label: tr('desk.apps.menu'),
        submenu: (() => {
          const mine = o.settings.apps.filter((a) => a.server === server);
          return mine.length
            ? mine.map((a) => ({ label: a.title.replace(/&/g, '&&'), click: () => { openApp(a.token); } }))
            : [{ label: tr('desk.apps.none'), enabled: false }];
        })(),
      },
      { label: tr('desk.menu.autostart'), type: 'checkbox', checked: o.getAutostart(), click: (item) => { o.setAutostart(item.checked); buildMenu(); } },
      update
        ? { label: tr('desk.update.menu', { version: update.version }), click: () => openDownloadPage() }
        : { label: tr('desk.menu.update'), click: () => { void checkForUpdate(true); } },
      { type: 'separator' },
      ...(mac ? /** @type {Electron.MenuItemConstructorOptions[]} */ ([{ role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }]) : []),
      { label: tr('desk.menu.quit'), accelerator: 'CmdOrCtrl+Q', click: () => o.quit() },
    ];
    /** @type {Electron.MenuItemConstructorOptions[]} */
    const template = [
      { label: 'Sklubot', submenu: appItems },
      {
        label: tr('desk.menu.edit'),
        submenu: [
          { role: 'undo', label: tr('desk.edit.undo') }, { role: 'redo', label: tr('desk.edit.redo') }, { type: 'separator' },
          { role: 'cut', label: tr('desk.edit.cut') }, { role: 'copy', label: tr('desk.edit.copy') }, { role: 'paste', label: tr('desk.edit.paste') },
          { role: 'selectAll', label: tr('desk.edit.selectAll') },
        ],
      },
      {
        label: tr('desk.menu.view'),
        submenu: [
          { role: 'resetZoom', label: tr('desk.view.resetZoom') }, { role: 'zoomIn', label: tr('desk.view.zoomIn') }, { role: 'zoomOut', label: tr('desk.view.zoomOut') },
          { type: 'separator' },
          { role: 'togglefullscreen', label: tr('desk.view.fullscreen') },
          ...(app.isPackaged ? [] : /** @type {Electron.MenuItemConstructorOptions[]} */ ([{ role: 'toggleDevTools' }])),
        ],
      },
      { label: tr('desk.menu.window'), submenu: [{ role: 'minimize', label: tr('desk.window.minimize') }, { role: 'close', label: tr('desk.window.close') }] },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  /**
   * « Relier cet ordinateur… »: brings the window back and tells the page. A signed-in page asks the app's native
   * question at once (desktop:relay-link); on the sign-in screen, the request waits and is asked right after sign-in.
   * @param {'menu' | 'tray' | 'deeplink'} via
   */
  function requestLink(via) {
    linkRequests.request();
    o.log({ kind: 'desktop.link.request', via });
    show();
    const wc = webWin && !webWin.isDestroyed() ? webWin.webContents : null;
    // Only to the server's own page (the request carries nothing, but the offline page has no use for it).
    if (wc && core.sameOrigin(wc.getURL(), origin())) wc.send('desktop:link-request');
  }

  function reload() {
    const server = origin();
    if (!webWin || webWin.isDestroyed() || !server) return showWeb();
    // From the offline page, go back to the server; otherwise reload the page.
    if (core.sameOrigin(webWin.webContents.getURL(), server)) webWin.webContents.reload();
    else webWin.loadURL(`${server}/`).catch(() => undefined);
  }

  function currentUrl() {
    const server = origin();
    if (!server) return null;
    const u = webWin && !webWin.isDestroyed() ? webWin.webContents.getURL() : '';
    return core.sameOrigin(u, server) ? u : `${server}/`;
  }

  function openDownloadPage() {
    const server = origin();
    openExternal(server ? `${server}/telecharger` : (update && update.url) || RELEASES_PAGE);
  }

  // ───────────── "update available" (no automatic install: see LISEZMOI.md) ─────────────
  /** @param {boolean} interactive */
  async function checkForUpdate(interactive) {
    let latest = null;
    try {
      const r = await net.fetch(RELEASES_API, { headers: { accept: 'application/vnd.github+json', 'user-agent': `Sklubot-Desktop/${app.getVersion()}` } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      latest = core.latestDesktopRelease(await r.json());
    } catch (e) {
      o.log({ kind: 'desktop.update.check_failed', message: /** @type {Error} */ (e).message });
      if (interactive) void dialog.showMessageBox({ type: 'info', message: tr('desk.update.failed') });
      return null;
    }
    const current = app.getVersion();
    if (latest && core.compareVersions(latest.version, current) > 0) {
      update = latest;
      buildMenu();
      if (interactive || o.settings.s.updateNotified !== latest.version) {
        o.settings.setUpdateNotified(latest.version);
        const parent = webWin && !webWin.isDestroyed() && webWin.isVisible() ? webWin : null;
        const opts = { type: /** @type {'info'} */ ('info'), buttons: [tr('desk.update.download'), tr('desk.update.later')], defaultId: 0, cancelId: 1, message: tr('desk.update.available', { version: latest.version, current }) };
        const res = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
        if (res.response === 0) openDownloadPage();
      }
    } else if (interactive) {
      void dialog.showMessageBox({ type: 'info', message: tr('desk.update.none', { current }) });
    }
    return latest;
  }

  setupSession();
  registerIpc();
  buildMenu();

  return {
    show,
    showWeb,
    showSetup,
    buildMenu,
    checkForUpdate,
    requestLink,
    openApp,
    get window() { return webWin; },
    get setupWindow() { return setupWin; },
    get badge() { return badge; },
    PARTITION,
  };
}

module.exports = { createAppShell, PARTITION, DEFAULT_SERVER };
