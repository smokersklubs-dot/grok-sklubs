// @ts-check
'use strict';
// Local owner-only ConPTY. Not a Relay capability, not a web or bot endpoint.
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const MAX_INPUT = 16 * 1024;
const MAX_LIFETIME = 2 * 60 * 60 * 1000;
/** @param {number} cols @param {number} rows */
const validSize = (cols, rows) => Number.isInteger(cols) && Number.isInteger(rows) && cols >= 20 && cols <= 300 && rows >= 5 && rows <= 120;

/** @param {'cmd'|'powershell'} kind @param {NodeJS.ProcessEnv} env */
function shellOf(kind, env) {
  const root = env.SystemRoot || env.WINDIR;
  if (!root || !/^[A-Za-z]:\\/.test(root)) throw new Error('Windows system directory unavailable');
  if (kind === 'cmd') return { file: path.win32.join(root, 'System32', 'cmd.exe'), args: ['/d', '/q'] };
  if (kind === 'powershell') return { file: path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), args: ['-NoLogo', '-NoProfile'] };
  throw new Error('Unsupported shell');
}

/** Keep app-internal environment out of the user's shell; never persist input/output. */
/** @param {NodeJS.ProcessEnv} env */
function shellEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([k,v]) => typeof v === 'string' && !/^(?:SKLUBOT_|OLLOBU_|ELECTRON_|NODE_OPTIONS$)/i.test(k)));
}

/** @typedef {{ spawn: typeof import('node-pty').spawn }} PtyModule */
/** One PTY per local terminal window. Dependencies injectable for deterministic lifecycle tests. */
class LocalWindowsPty {
  /** @param {{platform?:string, env?:NodeJS.ProcessEnv, home?:string, load?:()=>PtyModule, exists?:(p:string)=>boolean, lifetime?:number}} [opts] */
  constructor(opts = {}) {
    this.platform = opts.platform || process.platform;
    this.env = opts.env || process.env;
    this.home = opts.home || os.homedir();
    this.load = opts.load || (() => require('node-pty'));
    this.exists = opts.exists || fs.existsSync;
    this.lifetime = Math.min(opts.lifetime || MAX_LIFETIME, MAX_LIFETIME);
    /** @type {import('node-pty').IPty|null} */ this.pty = null;
    /** @type {NodeJS.Timeout|null} */ this.timer = null;
    this.epoch = 0;
  }
  /** @param {{kind:'cmd'|'powershell',cols:number,rows:number,onData:(data:string)=>void,onEnd:(reason:string,code?:number)=>void}} o */
  start(o) {
    if (this.platform !== 'win32') throw new Error('ConPTY is available on Windows only');
    if (this.pty) throw new Error('Close the current terminal first');
    if (!validSize(o.cols,o.rows)) throw new Error('Invalid terminal size');
    const spec = shellOf(o.kind,this.env);
    if (!this.exists(spec.file)) throw new Error('Windows shell is unavailable');
    const generation = ++this.epoch;
    const p = this.load().spawn(spec.file,spec.args,{
      name:'xterm-256color',cwd:this.home,env:shellEnv(this.env),cols:o.cols,rows:o.rows,useConpty:true
    });
    this.pty = p;
    const finish = (/** @type {string} */ reason, /** @type {number|undefined} */ code) => {
      if (this.epoch !== generation || this.pty !== p) return;
      this.pty = null;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      // Use the native ConPTY cleanup for expiry/close; never start another process.
      if(reason !== 'exited') { try { p.kill(); } catch { /* already gone */ } }
      o.onEnd(reason,code);
    };
    this.endCurrent = finish;
    p.onData(data => { if(this.pty === p && this.epoch===generation) o.onData(data); });
    p.onExit(event => finish('exited',event.exitCode));
    this.timer = setTimeout(()=>finish('expired',undefined),this.lifetime);
    this.timer.unref?.();
    return {pid:p.pid};
  }
  /** @param {string} data */
  write(data) {
    if(!this.pty || typeof data !== 'string' || !data || Buffer.byteLength(data,'utf8')>MAX_INPUT || data.includes('\0')) return false;
    this.pty.write(data);
    return true;
  }
  /** @param {number} cols @param {number} rows */
  resize(cols,rows) {
    if(!this.pty || !validSize(cols,rows)) return false;
    this.pty.resize(cols,rows);
    return true;
  }
  close(reason='closed') { this.endCurrent?.(reason,undefined); }
}
module.exports = {LocalWindowsPty, shellOf, shellEnv, validSize, MAX_INPUT};
