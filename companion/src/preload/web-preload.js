// @ts-check
'use strict';
/**
 * Preload of the Sklubot window (sandboxed, context-isolated: https://www.electronjs.org/docs/latest/tutorial/context-isolation).
 * The web app gets exactly two optional calls, and the main process only accepts them from the main window while it
 * shows the configured server origin:
 *   window.sklubotDesktop.setBadge(n)  — unread count for the tray / Dock / taskbar badge;
 *   window.sklubotDesktop.focus()      — bring the window back (a click on one of the app's notifications).
 *   window.sklubotDesktop.relay        — « Relier cet ordinateur » (main/auto-link.js): status(), link({ auto, relink }),
 *                                        openPanel(). link() resolves with a one-time pairing code only after the
 *                                        person said « Oui » in the app's own dialog; never a token.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sklubotDesktop', {
  isDesktop: true,
  platform: process.platform,
  setBadge: (/** @type {number} */ n) => { if (typeof n === 'number') ipcRenderer.send('desktop:badge', n); },
  focus: () => ipcRenderer.send('desktop:focus'),
  relay: {
    status: () => ipcRenderer.invoke('desktop:relay-status'),
    link: (/** @type {{ auto?: boolean, relink?: boolean } | undefined} */ o) => ipcRenderer.invoke('desktop:relay-link', { auto: !!(o && o.auto === true), relink: !!(o && o.relink === true) }),
    openPanel: () => ipcRenderer.send('desktop:relay-open'),
  },
});
