// @ts-check
'use strict';
/**
 * « Laisser tes bots utiliser cet ordinateur ? » — linking this computer from the Ollobu window, without typing a
 * server address or a code.
 *
 * The web app, signed in inside the app window, asks (window.sklubotDesktop.relay.link()). This module then:
 *   1. asks the person sitting at the computer, in a NATIVE dialog of this app (never in the web page, which cannot
 *      click it): Oui / Plus tard. Nothing happens without that « Oui »;
 *   2. points the relay at the server shown in the window and starts the usual pairing (docs/RELAIS-PROTOCOLE.md §4):
 *      the server gives the relay a one-time code, valid 10 minutes;
 *   3. hands that code to the signed-in page, which confirms it through the existing authenticated route
 *      POST /api/relay/pairings, in the request body. So the computer is linked to the account signed in in this
 *      window, and to no other; the device token itself never leaves the relay connection.
 *
 * Pure logic with its dependencies passed in (unit-tested in test/unit/auto-link.test.js); main.js wires Electron.
 */

const PAIR_CODE_RE = /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/;
/** After « Plus tard » on the automatic offer, it is not shown again for a week (the button on the page still works). */
const LATER_MS = 7 * 24 * 3600_000;
/** A « Oui » covers the code of that pairing only, for as long as a code lives on the server. */
const CONSENT_MS = 10 * 60_000;
/** How long to wait for the server's code before saying the server cannot be reached. */
const CODE_WAIT_MS = 20_000;
/** A page asking again and again cannot pile up dialogs: one at a time, and a pause after a « Plus tard ». */
const AFTER_NO_MS = 5_000;

/** @param {string | null | undefined} url */
function originOf(url) {
  try { const o = new URL(String(url || '')).origin; return o === 'null' ? null : o; } catch { return null; }
}

/**
 * What the page may know: whether this computer is linked to the server shown in the window, and the relay's state.
 * Never the token, never the code.
 * @param {{ appOrigin: string|null, relayServer: string|null, hasAuth: boolean, deviceId: string|null, status: string, version: string }} s
 */
function linkStatus(s) {
  const sameServer = !!s.appOrigin && originOf(s.relayServer) === s.appOrigin;
  const linked = sameServer && s.hasAuth && s.status !== 'unauthorized';
  return {
    linked,
    sameServer,
    // Linked somewhere else (another server, or a pairing this account cannot see): the page offers « relier ici ».
    elsewhere: !!s.relayServer && s.hasAuth && !sameServer,
    deviceId: linked ? s.deviceId : null,
    status: sameServer ? s.status : 'idle',
    version: s.version,
  };
}

/**
 * @param {{
 *   appOrigin: () => string | null,
 *   relay: {
 *     server: () => string | null,
 *     hasAuth: () => boolean,
 *     deviceId: () => string | null,
 *     status: () => string,
 *     pendingCode: () => string | null,
 *     pairWith: (origin: string) => void,
 *     waitForCode: (ms: number) => Promise<{ code: string } | { error: 'outdated' | 'unreachable' }>,
 *   },
 *   confirm: (o: { auto: boolean, relink: boolean, host: string }) => Promise<boolean>,
 *   controlled: () => boolean,
 *   prefs: { laterAt: () => number, setLaterAt: (t: number) => void },
 *   version: string,
 *   log: (e: Record<string, any>) => void,
 *   now?: () => number,
 * }} d
 */
function createAutoLink(d) {
  const now = d.now || Date.now;
  let asking = false;
  let consentUntil = 0;
  let consentFor = '';
  let noAt = 0;
  let autoAskedThisRun = false;

  function status() {
    return linkStatus({
      appOrigin: d.appOrigin(),
      relayServer: d.relay.server(),
      hasAuth: d.relay.hasAuth(),
      deviceId: d.relay.deviceId(),
      status: d.relay.status(),
      version: d.version,
    });
  }

  /**
   * @param {{ auto?: boolean, relink?: boolean }} [opts] auto: the page's own offer after sign-in (shown at most once a
   *   run, and not for a week after « Plus tard »); otherwise the person pressed « Relier cet ordinateur ». relink: the
   *   page says this computer's device is not in its account (linked to another account of the same server): the
   *   dialog then says it will be linked here instead.
   * @returns {Promise<{ ok: true, code: string } | { ok: false, reason: 'already'|'later'|'busy'|'no_server'|'outdated'|'unreachable' }>}
   */
  async function link(opts = {}) {
    const auto = opts.auto === true;
    const relink = !auto && opts.relink === true;
    const origin = d.appOrigin();
    if (!origin) return { ok: false, reason: 'no_server' };
    const st = status();
    if (st.linked && !relink) return { ok: false, reason: 'already' };
    // A bot holding this computer could click the dialog itself: no linking while one does (as for every widening).
    if (asking || d.controlled()) return { ok: false, reason: 'busy' };
    if (auto && (autoAskedThisRun || now() - d.prefs.laterAt() < LATER_MS)) return { ok: false, reason: 'later' };
    if (!auto && now() - noAt < AFTER_NO_MS) return { ok: false, reason: 'busy' };
    // The same pairing asked again (the page's confirmation failed and it retries): its « Oui » still holds.
    const pending = d.relay.pendingCode();
    if (pending && consentFor === origin && now() < consentUntil && originOf(d.relay.server()) === origin) return { ok: true, code: pending };
    asking = true;
    if (auto) autoAskedThisRun = true;
    try {
      let yes = false;
      try {
        yes = await d.confirm({ auto, relink: relink || st.elsewhere || d.relay.hasAuth(), host: new URL(origin).host });
      } catch {
        yes = false;
      }
      if (!yes) {
        noAt = now();
        if (auto) d.prefs.setLaterAt(now());
        d.log({ kind: 'autolink.later', auto });
        return { ok: false, reason: 'later' };
      }
      // The window or local control state may have changed while native consent was pending.
      // Never use consent for a different server, or widen access while another bot holds the computer.
      consentUntil = 0;
      if (d.appOrigin() !== origin) return { ok: false, reason: 'no_server' };
      if (d.controlled()) return { ok: false, reason: 'busy' };
      consentFor = origin;
      consentUntil = now() + CONSENT_MS;
      d.log({ kind: 'autolink.yes', auto });
      d.relay.pairWith(origin);
      const r = await d.relay.waitForCode(CODE_WAIT_MS);
      if (d.appOrigin() !== origin || originOf(d.relay.server()) !== origin) { consentUntil = 0; return { ok: false, reason: 'no_server' }; }
      if (d.controlled()) { consentUntil = 0; return { ok: false, reason: 'busy' }; }
      if ('error' in r) { consentUntil = 0; return { ok: false, reason: r.error }; }
      if (!PAIR_CODE_RE.test(r.code)) { consentUntil = 0; return { ok: false, reason: 'unreachable' }; }
      return { ok: true, code: r.code };
    } finally {
      // Serialize the entire pairing handshake, not merely the native dialog.
      asking = false;
    }
  }

  return { status, link };
}

/**
 * Waits for the next pairing code of a RelayConnection-like emitter ('pairing', 'status'), or the reason none came.
 * @param {() => (import('node:events').EventEmitter & { status: string, pairing: { code: string } | null }) | null} getConn
 * @param {number} ms
 * @returns {Promise<{ code: string } | { error: 'outdated' | 'unreachable' }>}
 */
function waitForCode(getConn, ms) {
  return new Promise((resolve) => {
    const conn = getConn();
    if (!conn) return resolve({ error: 'unreachable' });
    if (conn.pairing && conn.status === 'pairing') return resolve({ code: conn.pairing.code });
    /** @param {{ code: string }} p */
    const onPair = (p) => done({ code: p.code });
    /** @param {string} s */
    const onStatus = (s) => { if (s === 'outdated') done({ error: 'outdated' }); };
    const timer = setTimeout(() => done({ error: 'unreachable' }), ms);
    /** @param {{ code: string } | { error: 'outdated' | 'unreachable' }} v */
    function done(v) {
      clearTimeout(timer);
      conn.off('pairing', onPair);
      conn.off('status', onStatus);
      resolve(v);
    }
    conn.on('pairing', onPair);
    conn.on('status', onStatus);
  });
}

module.exports = { createAutoLink, linkStatus, waitForCode, originOf, LATER_MS, CONSENT_MS, CODE_WAIT_MS };
