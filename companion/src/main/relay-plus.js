// @ts-check
'use strict';
/**
 * Platform item 11 — more safety and comfort for the Relais on the owner's own computer (sweep reports DS-BOT,
 * NIGHTLY-LABS-OPENBOT, TIMON, AGENT-ZERO, NOD: behaviour only, our own code). Pure Node, unit-tested
 * (test/unit/relay-plus.test.js); relay-core.js calls it.
 *
 *  - Read-only apps by default: the owner's web browsers and code editors can be LOOKED at (screenshots, the
 *    accessibility tree, scrolling and plain navigation keys) but not clicked or typed into, unless the owner allowed
 *    that app (Settings → Computers → Safety rules → « Le bot peut agir dans… », sent as `guard.set` writeApps). An
 *    approved password fill (vault.type) is not affected: it has its own checks.
 *  - File managers are refused by default (guard.js DENIED_APPS group "files"); the same per-app allowance lifts it.
 *  - The owner is typing: before a click or a key, the Relais waits until the owner's own mouse and keyboard have been
 *    quiet for QUIET_MS (the system idle time, minus the bot's own last input), at most WAIT_MAX_MS; then it gives up
 *    with « the owner is using the computer », nothing done.
 *  - After a control session: the window that was in front when it started is brought back, and the clipboard the bot
 *    replaced is put back (only if the bot wrote to it, and only if nobody changed it since).
 *  - A screenshot of one window: `screen.capture` with `window: true` crops to the window in front (its bounds).
 */
const { BROWSERS, normApp } = require('./guard');

const EDITORS = Object.freeze(['Visual Studio Code', 'Code', 'code-oss', 'VSCodium', 'Cursor', 'Windsurf', 'Zed', 'Sublime Text', 'sublime_text', 'Atom', 'IntelliJ IDEA', 'idea', 'PyCharm', 'pycharm', 'WebStorm', 'webstorm', 'PhpStorm', 'phpstorm', 'GoLand', 'goland', 'Rider', 'CLion', 'clion', 'RubyMine', 'DataGrip', 'Fleet', 'Xcode', 'Android Studio', 'studio64', 'Eclipse', 'NetBeans', 'Visual Studio', 'devenv', 'Neovide', 'MacVim', 'gvim', 'Emacs', 'BBEdit', 'Nova', 'TextMate', 'Brackets', 'com.microsoft.VSCode', 'com.todesktop.230313mzl4w4u92', 'dev.zed.Zed', 'com.sublimetext.4', 'com.apple.dt.Xcode', 'com.jetbrains.intellij', 'com.google.android.studio']);
const BROWSER_SET = new Set(BROWSERS.map(normApp));
const EDITOR_SET = new Set(EDITORS.map(normApp));

/** @typedef {{ app?: string, bundle?: string, title?: string, bounds?: { x: number, y: number, width: number, height: number } | null }} Win */

/** "browser", "editor" or null for the app in front. @param {Win} a */
function readOnlyGroup(a) {
  const ids = [normApp(a.app), normApp(a.bundle)].filter(Boolean);
  if (ids.some((v) => BROWSER_SET.has(v))) return 'browser';
  if (ids.some((v) => EDITOR_SET.has(v))) return 'editor';
  return null;
}
/** Whether the owner allowed the bot to act in this app (writeApps: names as the owner typed them). @param {Win} a @param {string[]} writeApps */
function ownerAllows(a, writeApps) {
  const ids = [normApp(a.app), normApp(a.bundle)].filter(Boolean);
  return (writeApps || []).some((w) => { const n = normApp(w); return !!n && ids.includes(n); });
}
/** Scrolling and moving around read; everything else acts. @param {string} op @param {Record<string, any>} args @param {Set<string>} navKeys */
const reads = (op, args, navKeys) => op === 'mouse.scroll' || (op === 'keyboard.press' && navKeys.has(args.key) && !(args.modifiers || []).length);

/**
 * The refusal for acting in a read-only app the owner did not open to the bot, else null.
 * @param {Win} a @param {{ writeApps?: string[] }} owner @param {string} op @param {Record<string, any>} args @param {Set<string>} navKeys
 */
function readOnlyVerdict(a, owner, op, args, navKeys) {
  const group = readOnlyGroup(a);
  if (!group || reads(op, args, navKeys) || ownerAllows(a, owner.writeApps || [])) return null;
  return `read_only: ${a.app || group} — the bot may look at your ${group === 'browser' ? 'browser' : 'code editor'} but not click or type in it (the owner can allow it in Sklubot, Settings → Computers → Safety rules)`;
}

const QUIET_MS = 1500, WAIT_MAX_MS = 8000, STEP_MS = 250;
/**
 * Whether the owner touched the mouse or keyboard within QUIET_MS: the system's idle time counts any input, the bot's
 * own too, so input is the owner's only when it came after the bot's last one.
 * @param {number} idleMs @param {number} sinceBotInputMs
 */
const ownerActive = (idleMs, sinceBotInputMs) => idleMs < QUIET_MS && idleMs + 150 < sinceBotInputMs;
/**
 * Waits for the owner to be quiet. Returns true when it is quiet (or idle time cannot be read), false after WAIT_MAX_MS.
 * @param {() => Promise<number|null>|number|null} idleMs @param {() => number} sinceBotInputMs @param {(ms: number) => Promise<void>} sleep
 */
async function waitQuiet(idleMs, sinceBotInputMs, sleep, maxMs = WAIT_MAX_MS) {
  for (let waited = 0; ; waited += STEP_MS) {
    const idle = await idleMs();
    if (typeof idle !== 'number' || !ownerActive(idle, sinceBotInputMs())) return true;
    if (waited >= maxMs) return false;
    await sleep(STEP_MS);
  }
}

/**
 * The part of a screenshot that is the window in front: its bounds in screen points, scaled to the picture, kept inside.
 * @param {{ x: number, y: number, width: number, height: number }} b @param {{ width: number, height: number }} screenSize @param {{ width: number, height: number }} imageSize
 */
function cropRect(b, screenSize, imageSize) {
  const sx = imageSize.width / Math.max(1, screenSize.width), sy = imageSize.height / Math.max(1, screenSize.height);
  const x = Math.max(0, Math.floor(b.x * sx)), y = Math.max(0, Math.floor(b.y * sy));
  const w = Math.min(imageSize.width - x, Math.ceil(b.width * sx)), h = Math.min(imageSize.height - y, Math.ceil(b.height * sy));
  return w > 0 && h > 0 ? { x, y, width: w, height: h } : null;
}

module.exports = { EDITORS, readOnlyGroup, ownerAllows, readOnlyVerdict, ownerActive, waitQuiet, cropRect, QUIET_MS, WAIT_MAX_MS };
