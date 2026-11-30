// @ts-check
'use strict';
/**
 * The Relais rules for the 1.10 window and clipboard operations (capabilities/windows-extra.js does the OS part).
 * Sklubot's own code. Whatever the server asks:
 *  - a window named by its id must be one window.list reports right now; its title then goes through the same rules
 *    as a title (refused apps, the owner's keep-out list) before it is brought forward or moved;
 *  - closing an app is asked here ("close"), unless the bot opened that app itself in this session; refused apps and
 *    the keep-out list are never closed;
 *  - the clipboard is asked here every time ("clipboard"), reading and writing; what is written is shown (its start).
 */
const { ERR } = require('./protocol');
const G = require('./guard');

/** Error codes after which nothing was done on the computer: trying again (once the cause is fixed) cannot do it twice. */
/** @type {Set<string>} */
const NOTHING_DONE = new Set([
  ERR.INVALID_ARGS, ERR.UNKNOWN_OP, ERR.UNSUPPORTED, ERR.NO_SESSION, ERR.BUSY, ERR.LOCKED, ERR.CONSENT_REFUSED, ERR.CONSENT_EXPIRED,
  ERR.CONSENT_PENDING, ERR.CONSENT_COOLDOWN, ERR.COMMAND_REFUSED, ERR.RATE_LIMITED, ERR.TOO_LARGE, ERR.PERMISSION_MISSING, ERR.FORBIDDEN,
  ERR.READ_ONLY, ERR.NOT_FOUND, ERR.EXISTS, ERR.BINARY, ERR.BLOCKED_APP, ERR.KEEP_OUT, ERR.PASSWORD_FIELD, ERR.WINDOW_CHANGED,
  ERR.FOREGROUND_UNKNOWN, ERR.BLOCKED_SHORTCUT, ERR.SCRIPT_CHANGED, ERR.SCRIPT_UNREADABLE, ERR.TERMINAL_OFF, ERR.HOST_MISMATCH,
  ERR.HOST_UNKNOWN, ERR.APP_MISMATCH, ERR.NOT_PASSWORD_FIELD, ERR.STALE_REF, ERR.BLOCKED_ADDRESS, ERR.ADB_MISSING,
  ERR.PHONE_UNAUTHORIZED, ERR.PHONE_OFFLINE,
]);
/** 1.10: whether a failed request may be sent again safely (nothing happened), for the `retrySafe` field. @param {string} code */
const retrySafe = (code) => NOTHING_DONE.has(code);

const OPS = new Set(['window.move', 'app.close', 'clipboard.read', 'clipboard.write']);

/**
 * @param {any} core the RelayCore
 * @param {string} id @param {{ id: string, name: string }} bot @param {string} op @param {Record<string, any>} args
 * @returns {Promise<void>}
 */
async function handleDeskExtra(core, id, bot, op, args) {
  const caps = core.d.caps;
  const need = (/** @type {string} */ fn) => typeof caps[fn] === 'function';
  /** The rules on a window's title / an app's name. @param {string} name */
  const refusal = (name) => {
    const group = G.deniedName(name);
    if (group) return { code: ERR.BLOCKED_APP, message: `${group}: refused on this computer` };
    if (G.keepOutHit({ app: name, title: name }, core.owner)) return { code: ERR.KEEP_OUT, message: 'the owner keeps this out of reach' };
    return null;
  };
  /** The window an id names, as window.list reports it now (its title for the rules), or the refusal. @param {Record<string, any>} a */
  const windowOf = async (a) => {
    if (!a.id) return { title: String(a.title || '') };
    if (!need('listWindows')) return { error: { code: ERR.UNSUPPORTED, message: 'windows cannot be listed here' } };
    const list = (await caps.listWindows()).windows || [];
    const w = list.find((/** @type {any} */ x) => x.id === a.id);
    if (!w) return { error: { code: ERR.NOT_FOUND, message: 'no open window has this id now: list the windows again' } };
    return { title: String(w.title || '') };
  };
  if (op === 'window.focus' || op === 'window.move') {
    const w = await windowOf(args);
    if (w.error) return core.fail(id, w.error.code, w.error.message);
    const no = refusal(w.title);
    if (no) return core.fail(id, no.code, no.message);
    if (op === 'window.focus') {
      if (!args.id) return core.ok(id, (await caps.focusWindow({ title: args.title })) || {});
      if (!need('focusWindowById')) return core.ok(id, (await caps.focusWindow({ title: w.title || args.title })) || {});
      return core.ok(id, { ...(await caps.focusWindowById({ id: args.id, title: w.title || args.title })), title: w.title });
    }
    if (!need('moveWindow')) return core.fail(id, ERR.UNSUPPORTED, 'moving windows is not available here');
    return core.ok(id, { ...(await caps.moveWindow({ ...args, title: w.title || args.title })), title: w.title });
  }
  if (op === 'app.close') {
    const no = refusal(args.name);
    if (no) return core.fail(id, no.code, no.message);
    if (!need('closeApp')) return core.fail(id, ERR.UNSUPPORTED, 'closing apps is not available here');
    if (!core.opened.has(G.normApp(args.name)) && !core.d.autoConfirm) {
      const answer = await core.askGuard(bot, 'close', args.name);
      if (answer !== 'allow') return core.fail(id, ERR.CONSENT_REFUSED, 'the user did not allow closing this app');
      if (core.locked) return core.fail(id, ERR.LOCKED, 'the user stopped remote control on this computer');
    }
    const r = await caps.closeApp(args);
    core.opened.delete(G.normApp(args.name));
    return core.ok(id, r || {});
  }
  if (op === 'clipboard.read' || op === 'clipboard.write') {
    if (!need(op === 'clipboard.read' ? 'clipboardRead' : 'clipboardWrite')) return core.fail(id, ERR.UNSUPPORTED, 'the clipboard is not available here');
    if (!core.d.autoConfirm) {
      const detail = op === 'clipboard.read' ? 'read' : `write ${args.text.length} ${args.text.length === 1 ? 'character' : 'characters'}: ${args.text.slice(0, 160)}${args.text.length > 160 ? '…' : ''}`;
      const answer = await core.askGuard(bot, 'clipboard', detail);
      if (answer !== 'allow') return core.fail(id, ERR.CONSENT_REFUSED, 'the user did not allow the clipboard');
      if (core.locked) return core.fail(id, ERR.LOCKED, 'the user stopped remote control on this computer');
    }
    if (op === 'clipboard.write' && typeof core.noteClipboardWrite === 'function') core.noteClipboardWrite(args.text); // put back after (relay-plus.js)
    return core.ok(id, op === 'clipboard.read' ? await caps.clipboardRead() : await caps.clipboardWrite(args));
  }
  return core.fail(id, ERR.UNKNOWN_OP, 'unknown operation');
}

module.exports = { handleDeskExtra, retrySafe, NOTHING_DONE, DESK_EXTRA_OPS: OPS };
