// @ts-check
'use strict';
/**
 * ART-08: preload of an installed application's window (app-window.js openApp). Sandboxed and context-isolated like
 * the main window, and even narrower: the page only learns that it runs as an application of the desktop app. No
 * badge, no relay, no install call, no IPC at all (https://www.electronjs.org/docs/latest/tutorial/context-isolation).
 */
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('sklubotDesktop', {
  isDesktop: true,
  platform: process.platform,
  appWindow: true,
});
