import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { closeSync, constants as FS, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, unlinkSync, writeFileSync, type Stats } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { MAX_UPLOAD_BYTES, SINGLE_UPLOAD_BYTES } from "./uploadlimits.js";
import { imagePreview, largeFilePreview } from "./visionpayload.js";
import { layoutExpression } from "./artifact-design.js";
import { linksExpression, type PageLinksAnswer } from "./pagelinks.js";
import { assertPublicUrl } from "./net.js";
import { emit } from "./bus.js";
import { bots, now, settings } from "./store.js";
import { adoptMachines, containerName, ensureBotsNetwork, holdComputer, isSharedMachine, linuxMachines, linuxReady, linuxScreen, linuxShell, makeRoom, onMachinesChanged, setTeamFolderSource, setWorkspaceSource, sweepIdleMachines, teamLabels } from "./linux.js";
import { onSharedChanged, sharedOwners, sharedView } from "./sharedcomputers.js"; import "./accountcomputers.js"; // D-23: each account's share of the computers
import type { Attachment, ComputerState, FileEntry, TeamFolderState } from "./shared.js";
import type { ElementRequest } from "./screen-elements.js";
import type { PageCheckAnswer, PageCheckRequest } from "./pagecheck.js"; import { browserPageCheck } from "./pagecheck-browser.js";

/**
 * Each bot gets a private "desktop": a folder of its own on disk plus a real browser with its own
 * profile (cookies and logins persist per bot). Everything runs on this server; nothing is rented.
 */

// The browser engine is optional. It is loaded lazily so the server still starts without it.
type Engine = { chromium: { launchPersistentContext(dir: string, opts: Record<string, unknown>): Promise<any> } };
let engine: Engine | null | undefined;
function loadEngine(): Engine | null {
  if (engine !== undefined) return engine;
  const require = createRequire(import.meta.url);
  for (const name of ["playwright", "playwright-core"]) {
    try { engine = require(name) as Engine; return engine; } catch { /* try the next package */ }
  }
  return (engine = null);
}

/** Which kind of computer bots get. Decided once at start-up by initComputer(). */
let kind: ComputerState["kind"] = "none";
export const computerKind = () => kind;
/** True when bots have a screen to look at and act on. */
export const browserAvailable = () => kind !== "none";
/** Why no computer can start for now ("": they are set up), for the health check (monitor.ts). */
let trouble = "";
export const computersTrouble = () => trouble;

/**
 * `retryMs` (the server, index.ts): with COMPUTER=linux and Docker not answering, only the computers are missing, so the
 * rest of the server starts all the same — the same state as when Docker stops while it runs: a bot that needs its
 * computer is told so, and the health check and the Sentinelle say Docker does not answer. Docker is asked again every
 * `retryMs` until the computers are set up. Without it (a command line), it is an error.
 */
export async function initComputer(owners: Map<string, string> = new Map(), opts: { retryMs?: number } = {}): Promise<string> {
  const want = config.computer;
  if (want !== "browser") {
    const ready = await linuxReady();
    if (ready.ok || (want === "linux" && opts.retryMs)) {
      kind = "linux";
      onMachinesChanged((userId) => announce(userId));
      onSharedChanged((userId) => announce(userId));
      setWorkspaceSource(workspaceOf);
      const setUp = async () => {
        // H2: the bots' own network (made once); a problem with it is said, never hidden.
        const netProblem = await ensureBotsNetwork();
        if (netProblem) console.error(`[computers] ${netProblem}`);
        const listed = await adoptMachines(new Map([...[...owners].filter(([id]) => bots.byId(id)), ...sharedOwners()]));
        if (!listed && opts.retryMs) throw new Error("Docker did not list the computers");
      };
      trouble = ready.ok ? "" : ready.reason;
      if (!trouble) try { await setUp(); } catch (err) { if (!opts.retryMs) throw err; trouble = (err as Error).message; }
      const what = "Computers: a Linux desktop per bot (containers)";
      if (!trouble) return `${what}${config.botLink === "socket" ? `, on their own network ${config.botsNetwork}, reaching this server through their own socket` : ""}`;
      const later = () => void setTimeout(async () => {
        const again = await linuxReady();
        let why = again.reason;
        if (again.ok) try { await setUp(); trouble = ""; console.log("[computers] Docker answers: the bots' computers are available again."); return; } catch (err) { why = (err as Error).message; }
        if (why !== trouble) console.error(`[computers] none can start for now: ${why}`);
        trouble = why;
        later();
      }, opts.retryMs).unref();
      later();
      return `${what}, but none can start for now: ${trouble}. Everything else works; looking again every ${Math.max(1, Math.round(opts.retryMs! / 1000))} s.`;
    }
    if (want === "linux") throw new Error(`COMPUTER=linux was requested but ${ready.reason}.`);
    kind = loadEngine() ? "browser" : "none";
    return kind === "browser"
      ? `Computers: a browser per bot on this server — for a full Linux computer per bot, ${ready.reason}`
      : `Computers: none — ${ready.reason}; no browser engine either. Bots can still fetch pages, run commands and use connectors.`;
  }
  kind = loadEngine() ? "browser" : "none";
  return kind === "browser" ? "Computers: a browser per bot on this server" : "Computers: none (no browser engine installed)";
}

export const VIEWPORT = { width: 1280, height: 800 };

interface Desktop { botId: string; userId: string; context: any; page: any; lastUsedAt: number; busy: number }
const desktops = new Map<string, Desktop>();
const opening = new Map<string, Promise<Desktop>>();

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "_");
export const workspaceOf = (botId: string) => {
  const dir = path.join(config.workspaceDir, safeId(botId));
  mkdirSync(dir, { recursive: true });
  return dir;
};

export function computerState(userId: string): ComputerState {
  if (kind === "linux")
    return {
      kind, browser: true, maxDesktops: config.maxDesktops,
      desktops: linuxMachines(userId).filter((m) => !isSharedMachine(m.key)).sort((a, b) => b.lastUsedAt - a.lastUsedAt).map((m) => ({ botId: m.key, open: m.power === "running", url: null, lastUsedAt: m.lastUsedAt })),
      shared: sharedView(userId), maxShared: config.maxSharedComputers,
    };
  return {
    kind, browser: browserAvailable(),
    maxDesktops: config.maxDesktops,
    desktops: [...desktops.values()].filter((d) => d.userId === userId).sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .map((d) => ({ botId: d.botId, open: true, url: safeUrl(d), lastUsedAt: d.lastUsedAt })),
  };
}
const safeUrl = (d: Desktop): string | null => { try { return d.page.url(); } catch { return null; } };
const announce = (userId: string) => emit(userId, { type: "computer", computer: computerState(userId) });

async function closeDesktop(botId: string) {
  const d = desktops.get(botId);
  if (!d) return;
  desktops.delete(botId);
  try { await d.context.close(); } catch { /* already gone */ }
  announce(d.userId);
}

/** Opens (or reuses) the bot's browser. When the cap is reached the least recently used idle one is closed. */
async function desktop(botId: string, userId: string): Promise<Desktop> {
  const existing = desktops.get(botId);
  if (existing) { existing.lastUsedAt = now(); return existing; }
  const pending = opening.get(botId);
  if (pending) return pending;
  const eng = loadEngine();
  if (!eng) throw new Error("No browser engine is installed on this server. Install one with: npm i playwright && npx playwright install chromium");
  const attempt = (async () => {
    // Never closes a browser in use: waits for one to be idle (makeRoom, linux.ts), else a clear "all busy" error.
    // closeDesktop forgets the browser at once, so the slot it frees is not counted twice.
    await makeRoom({ max: config.maxDesktops, waitMs: config.computerWaitMs, awake: () => [...desktops.values(), ...[...opening.keys()].filter((id) => id !== botId).map((id) => ({ botId: id, busy: 1, lastUsedAt: 0 }))], take: () => {}, pick: () => {}, free: (d) => closeDesktop(d.botId) });
    const profile = path.join(config.profileDir, safeId(botId));
    mkdirSync(profile, { recursive: true });
    const context = await eng.chromium.launchPersistentContext(profile, {
      headless: true, viewport: VIEWPORT, acceptDownloads: true, downloadsPath: workspaceOf(botId),
      args: ["--no-first-run", "--disable-dev-shm-usage"],
    });
    const page = context.pages()[0] ?? (await context.newPage());
    // Links that open a new tab would leave the bot looking at a stale page; follow the newest tab instead.
    context.on("page", (p: any) => { const d = desktops.get(botId); if (d) d.page = p; });
    const d: Desktop = { botId, userId, context, page, lastUsedAt: now(), busy: 0 };
    desktops.set(botId, d);
    announce(userId);
    return d;
  })();
  opening.set(botId, attempt);
  try { return await attempt; } finally { opening.delete(botId); }
}

/** L114 (contactsheet.ts): one page at N moments after it starts loading, at one width, in a temporary tab (Playwright). */
async function sheetAtMoments(d: Desktop, url: string, width: number, moments: number[]): Promise<{ width: number; data: string; at: number }[]> {
  const own = d.page, p = await d.context.newPage(), shots: { width: number; data: string; at: number }[] = [];
  try {
    await p.setViewportSize({ width, height: 900 });
    const start = Date.now();
    await p.goto(url, { waitUntil: "commit", timeout: 40000 });
    for (const at of moments) { const wait = start + at - Date.now(); if (wait > 0) await p.waitForTimeout(wait); shots.push({ width, at, data: (await p.screenshot({ type: "jpeg", quality: 60 })).toString("base64") }); }
  } finally { await p.close().catch(() => {}); d.page = own; }
  return shots;
}
async function withDesktop<T>(botId: string, userId: string, fn: (d: Desktop) => Promise<T>): Promise<T> {
  const d = await desktop(botId, userId);
  d.busy++;
  try { return await fn(d); } finally { d.busy--; d.lastUsedAt = now(); }
}

const settle = (page: any, ms = 600) => page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {}).then(() => page.waitForTimeout(ms));

export interface Shot { data: string; mediaType: "image/jpeg"; url: string; title: string; /** A line for the bot (a dialog the action opened, a new tab…). */ notice?: string }

/** What a click would hit on the page in front: the control's own words (label, text, value), what it is, and its form. */
export interface ClickTarget { label: string; tag: string; role: string; type: string; formAction: string; formMethod: string; url: string; /** S2: the link under the point is a javascript:, data: or vbscript: address. */ unsafeLink?: string }

/**
 * The script that reads the control under a point (document.elementFromPoint, then the closest clickable ancestor).
 * `fromScreen`: the point is on the whole screen (a Linux desktop), so the browser window's position and its toolbars
 * are taken off first (window.screenX/screenY and outer − inner sizes: an approximation, good for a maximised window).
 */
export function targetScript(x: number, y: number, fromScreen: boolean): string {
  const px = Math.round(Number(x) || 0), py = Math.round(Number(y) || 0);
  return `(() => { let x = ${px}, y = ${py};
${fromScreen ? "const side = Math.max(0, (window.outerWidth - window.innerWidth) / 2); x -= window.screenX + side; y -= window.screenY + Math.max(0, window.outerHeight - window.innerHeight - side);" : ""}
const el = document.elementFromPoint(x, y); if (!el) return null;
const c = el.closest('button, a[href], input, select, textarea, summary, label, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="checkbox"], [role="tab"], [onclick]') || el;
const btn = c.tagName === 'INPUT' && ['button', 'submit', 'reset', 'image'].includes(String(c.type || '').toLowerCase());
const words = (c.getAttribute('aria-label') || (c.tagName === 'INPUT' ? ((btn ? c.value : '') || c.getAttribute('placeholder') || '') : '') || c.innerText || c.getAttribute('title') || c.getAttribute('alt') || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
const form = c.form || c.closest('form');
const a = el.closest('a[href], area[href]'); const scheme = a ? String(a.getAttribute('href') || '').replace(/[\\u0000-\\u0020]/g, '').toLowerCase().split(':')[0] : '';
return { label: words, tag: c.tagName.toLowerCase(), role: c.getAttribute('role') || '', type: (c.getAttribute('type') || '').toLowerCase(), formAction: form ? String(form.action || '') : '', formMethod: form ? String(form.method || 'get') : '', url: location.href, ...(['javascript', 'data', 'vbscript'].includes(scheme) ? { unsafeLink: scheme } : {}) };
})()`;
}
async function capture(d: Desktop): Promise<Shot> {
  const buf: Buffer = await d.page.screenshot({ type: "jpeg", quality: 70 });
  return { data: buf.toString("base64"), mediaType: "image/jpeg", url: d.page.url(), title: await d.page.title().catch(() => "") };
}

const browserScreen = {
  view: (botId: string, userId: string) => withDesktop(botId, userId, capture),
  open: (botId: string, userId: string, url: string) => withDesktop(botId, userId, async (d) => {
    const target = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
    if (!/^https?:/i.test(target)) throw new Error("only http and https addresses can be opened");
    // This browser runs on the server itself: it must not be pointed at the server's own network.
    await assertPublicUrl(target);
    await d.page.goto(target, { waitUntil: "domcontentloaded", timeout: 40000 });
    await settle(d.page, 800);
    announce(userId);
    return capture(d);
  }),
  click: (botId: string, userId: string, x: number, y: number, button: "left" | "right" | "middle" = "left", double = false) =>
    withDesktop(botId, userId, async (d) => {
      await d.page.mouse.click(x, y, { button, clickCount: double ? 2 : 1 });
      await settle(d.page);
      return capture(d);
    }),
  type: (botId: string, userId: string, text: string) => withDesktop(botId, userId, async (d) => {
    await d.page.keyboard.type(text, { delay: 4 });
    await d.page.waitForTimeout(250);
    return capture(d);
  }),
  key: (botId: string, userId: string, combo: string) => withDesktop(botId, userId, async (d) => {
    await d.page.keyboard.press(normaliseKey(combo));
    await settle(d.page, 400);
    return capture(d);
  }),
  scroll: (botId: string, userId: string, x: number, y: number, dy: number) => withDesktop(botId, userId, async (d) => {
    await d.page.mouse.move(x, y);
    await d.page.mouse.wheel(0, dy);
    await d.page.waitForTimeout(350);
    return capture(d);
  }),
  drag: (botId: string, userId: string, x1: number, y1: number, x2: number, y2: number) => withDesktop(botId, userId, async (d) => {
    await d.page.mouse.move(x1, y1);
    await d.page.mouse.down();
    await d.page.mouse.move(x2, y2, { steps: 12 });
    await d.page.mouse.up();
    await d.page.waitForTimeout(300);
    return capture(d);
  }),
  /** The control under a point of the page in front, if a browser is open (never opens one). */
  async targetAt(botId: string, x: number, y: number): Promise<ClickTarget | null> {
    const d = desktops.get(botId);
    if (!d) return null;
    try { return (await d.page.evaluate(targetScript(x, y, false))) as ClickTarget | null; } catch { return null; }
  },
  /** Visible text of the current page — far cheaper than a screenshot when the bot only needs to read. */
  read: (botId: string, userId: string) => withDesktop(botId, userId, async (d) => {
    const text: string = await d.page.evaluate("document.body ? document.body.innerText : ''");
    return { url: d.page.url() as string, title: (await d.page.title().catch(() => "")) as string, text };
  }),
  /** Screenshot for the live viewer. Never opens a browser: returns null when the bot has none. */
  async peek(botId: string): Promise<Buffer | null> {
    const d = desktops.get(botId);
    if (!d) return null;
    try { return await d.page.screenshot({ type: "jpeg", quality: 60 }); } catch { return null; }
  },
  reset: closeDesktop,
  isOpen: (botId: string) => desktops.has(botId),
  async frame(botId: string): Promise<Buffer | null> {
    const d = desktops.get(botId);
    if (!d) return null;
    try { return await d.page.screenshot({ type: "jpeg", quality: 55 }); } catch { return null; }
  },
  /** A read-only expression in the page in front (L40 teachmask.ts); null when no browser is open or it fails. */
  async evalExpr(botId: string, expression: string): Promise<unknown> { const d = desktops.get(botId); if (!d) return null; try { return await d.page.evaluate(expression); } catch { return null; } },
  async where(botId: string): Promise<{ title: string; url: string }> {
    const d = desktops.get(botId);
    if (!d) return { title: "", url: "" };
    return { url: d.page.url() as string, title: (await d.page.title().catch(() => "")) as string };
  },
};

/** The page address each bot's computer last reported (shown on saved-login cards; it is the computer's word, not proof). */
const reportedUrl = new Map<string, string>();
export const lastKnownUrl = (botId: string) => reportedUrl.get(botId) ?? "";
const noteUrl = <T extends { url: string }>(botId: string, r: T): T => { if (r.url) reportedUrl.set(botId, r.url); return r; };
/** L65: an address the bot's browser reported outside screen.open/read (a page opened and read back in words). */
export const noteReportedUrl = (botId: string, url: string) => { if (url) reportedUrl.set(botId, url); };

/** The bot's screen, whichever kind of computer it has. */
export const screen = {
  async layout(botId: string, userId: string, reference: string) {
    const expr = layoutExpression(reference);
    await assertPublicUrl(reference);
    return kind === "linux" ? linuxScreen.layout(botId, userId, workspaceOf(botId), expr)
      : withDesktop(botId, userId, async (d) => {
        const session = await d.context.newCDPSession(d.page);
        try {
          const { frameTree } = await session.send("Page.getFrameTree");
          const { executionContextId } = await session.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "sklubot-layout" });
          const { result } = await session.send("Runtime.evaluate", { expression: expr, contextId: executionContextId, returnByValue: true, timeout: 5000 });
          return result.value ?? { error: "The layout could not be measured." };
        } finally { await session.detach(); }
      });
  },
  /**
   * The links of the page in front, read from its own document (pagelinks.ts) when that page is `url`. Read-only, through
   * the same isolated-world evaluation as `layout` (Playwright on a plain server, the CDP helper on a Linux computer).
   */
  async pageLinks(botId: string, userId: string, url: string): Promise<PageLinksAnswer> {
    const expr = linksExpression(url);
    await assertPublicUrl(url);
    if (kind === "linux") return (await linuxScreen.layout(botId, userId, workspaceOf(botId), expr)) as PageLinksAnswer;
    return withDesktop(botId, userId, async (d) => {
      const session = await d.context.newCDPSession(d.page);
      try {
        const { frameTree } = await session.send("Page.getFrameTree");
        const { executionContextId } = await session.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "sklubot-links" });
        const { result } = await session.send("Runtime.evaluate", { expression: expr, contextId: executionContextId, returnByValue: true, timeout: 5000 });
        return (result.value ?? { error: "The links could not be read." }) as PageLinksAnswer;
      } finally { await session.detach(); }
    });
  },
  /** L56 (pagecheck.ts): a page the bot just published, rendered from its own files in a temporary tab at each size; the bot's own tab is left as it was. */
  pageCheck: (botId: string, userId: string, req: PageCheckRequest): Promise<PageCheckAnswer> => kind === "linux" ? linuxScreen.browserOp<PageCheckAnswer>(botId, userId, workspaceOf(botId), { op: "pagecheck", ...req }, 110_000)
    : (async () => { const was = desktops.has(botId); try { return await withDesktop(botId, userId, async (d) => { const own = d.page; try { return await browserPageCheck(d.context, req); } finally { d.page = own; } }); } finally { if (!was) await closeDesktop(botId).catch(() => {}); } })(), // a browser opened only for the check is closed again
  /** L114 (contactsheet.ts): the first screen of `url` at each width, in a temporary tab; the bot's own tab is left as it was. */
  sheet: async (botId: string, userId: string, url: string, widths: number[], moments: number[] = []): Promise<{ width: number; data: string; scrollWidth?: number; at?: number }[]> => {
    await assertPublicUrl(url);
    if (kind === "linux") return linuxScreen.sheet(botId, userId, workspaceOf(botId), url, widths, moments);
    if (moments.length) return withDesktop(botId, userId, (d) => sheetAtMoments(d, url, widths[0], moments)); // L114: one page at N moments (contactsheet.ts)
    return withDesktop(botId, userId, async (d) => {
      const own = d.page, p = await d.context.newPage(), shots: { width: number; data: string; scrollWidth?: number }[] = [];
      try {
        for (const width of widths) { await p.setViewportSize({ width, height: 900 }); await p.goto(url, { waitUntil: "domcontentloaded", timeout: 40000 }); await settle(p, 800); shots.push({ width, data: (await p.screenshot({ type: "jpeg", quality: 60 })).toString("base64"), scrollWidth: await p.evaluate("document.documentElement.scrollWidth").catch(() => 0) }); }
      } finally { await p.close().catch(() => {}); d.page = own; } // the "page" listener moved to the temporary tab: back to the bot's own
      return shots;
    });
  },
  view: (botId: string, userId: string) => (kind === "linux" ? linuxScreen.view(botId, userId, workspaceOf(botId)) : browserScreen.view(botId, userId)),
  open: (botId: string, userId: string, url: string, newTab = false) => (kind === "linux" ? linuxScreen.open(botId, userId, workspaceOf(botId), url, newTab) : browserScreen.open(botId, userId, url)).then((r): Shot => { reportedUrl.set(botId, r.url || url); return r; }),
  click: (botId: string, userId: string, x: number, y: number, button: "left" | "right" | "middle" = "left", double = false) =>
    kind === "linux" ? linuxScreen.click(botId, userId, workspaceOf(botId), x, y, button, double) : browserScreen.click(botId, userId, x, y, button, double),
  type: (botId: string, userId: string, text: string) => (kind === "linux" ? linuxScreen.type(botId, userId, workspaceOf(botId), text) : browserScreen.type(botId, userId, text)),
  key: (botId: string, userId: string, combo: string) => (kind === "linux" ? linuxScreen.key(botId, userId, workspaceOf(botId), combo) : browserScreen.key(botId, userId, combo)),
  scroll: (botId: string, userId: string, x: number, y: number, dy: number) =>
    kind === "linux" ? linuxScreen.scroll(botId, userId, workspaceOf(botId), x, y, dy) : browserScreen.scroll(botId, userId, x, y, dy),
  drag: (botId: string, userId: string, x1: number, y1: number, x2: number, y2: number) =>
    kind === "linux" ? linuxScreen.drag(botId, userId, workspaceOf(botId), x1, y1, x2, y2) : browserScreen.drag(botId, userId, x1, y1, x2, y2),
  read: (botId: string, userId: string) => (kind === "linux" ? linuxScreen.read(botId, userId, workspaceOf(botId)) : browserScreen.read(botId, userId)).then((r): { url: string; title: string; text: string; notice?: string } => noteUrl(botId, r)),
  /**
   * What a click at (x, y) would hit, read in the page itself through the existing page-text helper (Linux) or the
   * browser (browser mode). null when it cannot be told (computer off, no page, not a browser window in front). Never
   * wakes the computer.
   */
  targetAt: async (botId: string, x: number, y: number): Promise<ClickTarget | null> => {
    if (kind === "linux") { const r = await linuxScreen.targetAt(botId, targetScript(x, y, true)).catch(() => null); return r?.target ? { ...r.target, url: r.target.url || r.url } : null; }
    if (kind === "browser") return browserScreen.targetAt(botId, x, y);
    return null;
  },
  /** Element references (Linux computers only: they go through the desktop browser's debugging port). */
  elements: (botId: string, userId: string, limit = 150) => (kind === "linux" ? linuxScreen.elements(botId, userId, workspaceOf(botId), limit) : Promise.reject(new Error("element references need a Linux computer"))),
  elementAct: (botId: string, userId: string, req: ElementRequest) => (kind === "linux" ? linuxScreen.elementAct(botId, userId, workspaceOf(botId), req) : Promise.reject(new Error("element references need a Linux computer"))),
  elementInfo: (botId: string, req: ElementRequest) => (kind === "linux" ? linuxScreen.elementInfo(botId, req) : Promise.resolve(null)),
  peek: (botId: string) => (kind === "linux" ? linuxScreen.peek(botId) : browserScreen.peek(botId)),
  isOpen: (botId: string) => (kind === "linux" ? linuxScreen.isOpen(botId) : browserScreen.isOpen(botId)),
  /** A picture for a demonstration recording, only if the computer is already on (never wakes it). */
  frame: (botId: string) => (kind === "linux" ? linuxScreen.frame(botId) : kind === "browser" ? browserScreen.frame(botId) : Promise.resolve(null)),
  /** L40: the boxes of secrets on the page in front, in the frame's coordinates (screen on Linux, page in browser mode); [] when unknown. Never wakes the computer. */
  secretBoxes: async (botId: string, script: (fromScreen: boolean) => string): Promise<unknown> => (kind === "linux" ? (await linuxScreen.targetAt(botId, script(true)).catch(() => null))?.target ?? null : kind === "browser" ? browserScreen.evalExpr(botId, script(false)) : null),
  /** Window title and page address in front, only if the computer is already on. */
  where: (botId: string) => (kind === "linux" ? linuxScreen.where(botId) : kind === "browser" ? browserScreen.where(botId) : Promise.resolve({ title: "", url: "" })),
  /** Switches the computer on without doing anything on it (Linux computers only; a browser opens on first use). */
  wake: async (botId: string, userId: string) => { if (kind === "linux") await linuxScreen.wake(botId, userId, workspaceOf(botId)); },
  /** Linux: close every window, keep logins, reopen the browser on the home page. Browser: close the browser. */
  tidy: (botId: string, userId: string) => (kind === "linux" ? linuxScreen.tidy(botId, userId, workspaceOf(botId)) : browserScreen.reset(botId)),
  /** Re-applies a bot's look to its computer after a rename or a new colour. */
  redress: (botId: string) => (kind === "linux" ? linuxScreen.redress(botId) : Promise.resolve()),
  /** Before a turn that uses the computer (B-2): on, dressed, browser answering. Nothing to do without a Linux computer. */
  ready: (botId: string, userId: string) => (kind === "linux" ? linuxScreen.ready(botId, userId, workspaceOf(botId)) : Promise.resolve()),
  /** Whether the bot's browser answers right now (Linux computers; never wakes one). */
  browserAnswers: (botId: string) => (kind === "linux" ? linuxScreen.browserAnswers(botId) : Promise.resolve(false)),
  /** Marks the computer busy for work run in it directly (a background job): never put to sleep meanwhile. Returns the release. */
  hold: (botId: string): (() => void) => (kind === "linux" ? linuxScreen.hold(botId) : () => {}),
  /**
   * For a whole subscription turn: wakes the computer, keeps it busy, and keeps a shared computer for this bot alone until
   * the release (Part B: one subscription tool at a time per computer). Waits while another bot drives a shared one.
   */
  holdTurn: (botId: string, userId: string): Promise<() => void> => (kind === "linux" ? holdComputer(botId, userId, workspaceOf(botId)) : Promise.resolve(() => {})),
  /** Linux: put the computer to sleep, keeping everything on it. Browser: close it. */
  sleep: (botId: string) => (kind === "linux" ? linuxScreen.sleep(botId) : browserScreen.reset(botId)),
  /** Part B: a shared computer by its id — put to sleep, or wiped (container and home volume; made again on next use). */
  sleepShared: (key: string) => (kind === "linux" ? linuxScreen.sleepKey(key) : Promise.resolve()),
  resetShared: (key: string) => (kind === "linux" ? linuxScreen.destroyKey(key) : Promise.resolve()),
  /** Linux: wipe the computer and start fresh next time. Browser: close it (logins are kept). */
  reset: (botId: string) => (kind === "linux" ? linuxScreen.destroy(botId) : browserScreen.reset(botId)),
};

const KEY_ALIASES: Record<string, string> = {
  ctrl: "Control", control: "Control", cmd: "Meta", command: "Meta", meta: "Meta", alt: "Alt", option: "Alt", shift: "Shift",
  enter: "Enter", return: "Enter", esc: "Escape", escape: "Escape", tab: "Tab", space: "Space", backspace: "Backspace", delete: "Delete",
  up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", pageup: "PageUp", pagedown: "PageDown", home: "Home", end: "End",
};
function normaliseKey(combo: string): string {
  return combo.split("+").map((part) => {
    const k = part.trim();
    return KEY_ALIASES[k.toLowerCase().replace(/[_\s]/g, "")] ?? (k.length === 1 ? k : k.charAt(0).toUpperCase() + k.slice(1));
  }).join("+");
}

/** Close browsers nobody has touched for a while so they do not hold memory forever. */
export function sweepIdleDesktops() {
  if (kind === "linux") return sweepIdleMachines();
  const cutoff = now() - config.desktopIdleMin * 60000;
  for (const d of desktops.values()) if (d.busy === 0 && d.lastUsedAt < cutoff) void closeDesktop(d.botId);
}

export async function closeAllDesktops() {
  await Promise.all([...desktops.keys()].map(closeDesktop));
}

// ── Files ────────────────────────────────────────────────────────────────────
// The library is also mounted, read-write, in the bot's own computer, where the bot is root. Whatever is in
// it may have been made by the bot (or by a page that steered it): links, pipes, devices. So a path is
// never trusted for what it says: no part of it may be a link, and every file is opened without following
// links, checked to be a plain file, and checked again — by where the opened file really is — to sit
// inside the library. Otherwise a link to the database or to the server's own code would be served or
// overwritten.

/** The library's real location (a data folder reached through a link is fine; links inside the library are not). */
const realRootOf = (botId: string) => realpathSync(workspaceOf(botId));
const isInside = (root: string, p: string) => p === root || p.startsWith(root + path.sep);

// ── The team folder (wave 8) ─────────────────────────────────────────────────
/**
 * One folder per account, on this server's disk next to the libraries, mounted at /root/team in the computers of that
 * account's own agent bots once the account switches it on (settings.team). Never another account's: the folder is keyed
 * by the account, and only a bot of that account gets it (setTeamFolderSource below). Like the library, whatever is in
 * it was written by bots (as root on their own computers): the same link-proof reading applies.
 */
export const teamDirOf = (userId: string) => {
  const dir = path.join(config.dataDir, "team", safeId(userId));
  mkdirSync(dir, { recursive: true });
  return dir;
};
setTeamFolderSource((botId, userId) => {
  const b = bots.byId(botId);
  if (!b || b.kind !== "agent" || b.userId !== userId || !settings.team(userId).enabled) return null;
  return teamDirOf(userId);
});
/** The account is deleted: its team folder goes with it. */
export const removeTeamFolder = (userId: string) => rmSync(path.join(config.dataDir, "team", safeId(userId)), { recursive: true, force: true });
/** Whether this bot's computer gets the team folder (its owner switched it on). */
export const teamEnabledFor = (bot: { userId: string }) => kind === "linux" && settings.team(bot.userId).enabled;

/** The team folder as the library view shows it, with the bots whose computer has not picked up the setting yet. */
export async function teamFolderState(userId: string): Promise<TeamFolderState> {
  const t = settings.team(userId);
  const base = { available: kind === "linux", enabled: t.enabled, since: t.since, path: "~/team", waiting: [] as string[] };
  if (kind !== "linux") return base;
  const labels = await teamLabels().catch(() => new Map<string, string>());
  const waiting = bots.list(userId, true).filter((b) => b.kind === "agent").filter((b) => {
    const label = labels.get(containerName(b.id));
    return label !== undefined && (label === "1") !== t.enabled;
  }).map((b) => b.name);
  return { ...base, waiting };
}
const realTeamRoot = (userId: string) => realpathSync(teamDirOf(userId));
export function listTeamFiles(userId: string, rel = ""): FileEntry[] { return listUnder(realTeamRoot(userId), rel); }
export function openTeamFile(userId: string, rel: string): { fd: number; full: string; size: number } {
  const root = realTeamRoot(userId);
  const full = resolveUnder(root, rel);
  const fd = openSync(full, FS.O_RDONLY | NOFOLLOW | NONBLOCK);
  try { return { fd, full, size: verifyOpenedUnder(root, fd, full).size }; } catch (err) { closeSync(fd); throw err; }
}
export const resolveInTeam = (userId: string, rel: string) => resolveUnder(realTeamRoot(userId), rel);

/**
 * A shell command that may read the team folder, where other bots write (wave 8): its output is outside content for the
 * caution system. Told from the command's words — it names the folder ("team"), or it walks the whole home folder
 * (find, grep -r, tar… on ~, /root, $HOME or ".", where the shell starts) — so it errs on the careful side.
 */
export function readsTeamFolder(command: string): boolean {
  if (/\bteam\b/i.test(command)) return true;
  return /\b(find|grep|egrep|rg|ag|ack|tar|zip|rsync|cp|du|ls|tree|xargs|cat|head|tail|less|more|sed|awk|python3?|node)\b[^\n|;&]*(?:\s|=)(?:~|\/root|\$HOME|\$\{HOME\}|\.)\/?(?:\*|\s|$|[|;&)])/.test(command);
}
const NOFOLLOW = FS.O_NOFOLLOW ?? 0;
// Opening a pipe would otherwise wait for a writer forever and freeze the server.
const NONBLOCK = FS.O_NONBLOCK ?? 0;
const lstatOrNull = (p: string): Stats | null => { try { return lstatSync(p); } catch { return null; } };

/** Resolves a user- or model-supplied relative path inside the bot's folder, refusing anything that escapes it or goes through a link. */
export function resolveInWorkspace(botId: string, rel: string): string {
  return resolveUnder(realRootOf(botId), rel);
}
function resolveUnder(root: string, rel: string): string {
  if (/[\0-\x1f]/.test(rel)) throw new Error("invalid path");
  const full = path.resolve(root, rel.replace(/^[/\\]+/, ""));
  if (!isInside(root, full)) throw new Error("that path is outside this bot's folder");
  let cur = root;
  for (const seg of path.relative(root, full).split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    const st = lstatOrNull(cur);
    if (!st) break; // the rest does not exist yet
    if (st.isSymbolicLink()) throw new Error("that path goes through a link, which is not allowed in the library");
  }
  return full;
}

/** After opening: a plain file, really inside the library (catches a link swapped in after the path was checked). */
function verifyOpened(botId: string, fd: number, full: string): Stats {
  return verifyOpenedUnder(realRootOf(botId), fd, full);
}
function verifyOpenedUnder(root: string, fd: number, full: string): Stats {
  const st = fstatSync(fd);
  if (!st.isFile()) throw new Error("that is not a regular file");
  let actual: string;
  try { actual = readlinkSync(`/proc/self/fd/${fd}`); } catch { actual = realpathSync(full); }
  if (!isInside(root, actual)) throw new Error("that path is outside this bot's folder");
  return st;
}

/** Opens a library file for reading. The caller closes the descriptor (a read stream given `fd` does it). */
export function openLibraryFile(botId: string, rel: string): { fd: number; full: string; size: number } {
  const full = resolveInWorkspace(botId, rel);
  const fd = openSync(full, FS.O_RDONLY | NOFOLLOW | NONBLOCK);
  try { return { fd, full, size: verifyOpened(botId, fd, full).size }; } catch (err) { closeSync(fd); throw err; }
}

export function readLibraryFile(botId: string, rel: string): Buffer {
  const { fd } = openLibraryFile(botId, rel);
  try { return readFileSync(fd); } finally { closeSync(fd); }
}

/** Writes a library file. `exclusive`: fail if anything already has that name. Returns the full path. */
/** Hosted mode (hosted.ts): the account's plan may limit its storage. Throws before anything is written when it is full. */
let libraryWriteGuard: (botId: string, bytes: number, checkOnly?: boolean) => void = () => {};
export const setLibraryWriteGuard = (fn: typeof libraryWriteGuard) => { libraryWriteGuard = fn; };
export const checkLibraryUpload = (botId: string, bytes: number, checkOnly = false) => libraryWriteGuard(botId, bytes, checkOnly);

function writeLibraryFile(botId: string, rel: string, data: string | Buffer, exclusive = false): string {
  libraryWriteGuard(botId, typeof data === "string" ? Buffer.byteLength(data) : data.length);
  const full = resolveInWorkspace(botId, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  resolveInWorkspace(botId, rel); // a link may have appeared while the folders were made
  const fd = openSync(full, FS.O_WRONLY | FS.O_CREAT | NOFOLLOW | NONBLOCK | (exclusive ? FS.O_EXCL : 0), 0o644);
  try {
    try { verifyOpened(botId, fd, full); } catch (err) {
      // Lost a race against a swapped-in link: nothing was written. A file this call just created is removed again.
      if (exclusive) { try { unlinkSync(readlinkSync(`/proc/self/fd/${fd}`)); } catch { /* best effort */ } }
      throw err;
    }
    ftruncateSync(fd, 0);
    writeFileSync(fd, data);
  } finally { closeSync(fd); }
  return full;
}

export function listFiles(botId: string, rel = ""): FileEntry[] {
  return listUnder(realRootOf(botId), rel);
}
function listUnder(root: string, rel: string): FileEntry[] {
  const dir = resolveUnder(root, rel);
  if (!lstatOrNull(dir)?.isDirectory()) return [];
  // Only plain files and folders are listed; links and other special files are left out.
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => !e.name.startsWith(".") && (e.isFile() || e.isDirectory()))
    .flatMap((e) => {
      const st = lstatOrNull(path.join(dir, e.name));
      return st && (st.isFile() || st.isDirectory()) ? [{ name: e.name, size: st.size, modifiedAt: st.mtimeMs, dir: st.isDirectory() }] : [];
    })
    .sort((a, b) => Number(b.dir) - Number(a.dir) || b.modifiedAt - a.modifiedAt);
}

export function saveFile(botId: string, name: string, content: string): string {
  const clean = name.split(/[/\\]/).map((seg) => seg.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 120)).filter((s) => s && s !== "." && s !== "..").join("/") || "untitled.txt";
  writeLibraryFile(botId, clean, content);
  return clean;
}

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", pdf: "application/pdf", heic: "image/heic", heif: "image/heif", rar: "application/vnd.rar", "7z": "application/x-7z-compressed",
  txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json", html: "text/html", zip: "application/zip",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  glb: "model/gltf-binary", mp3: "audio/mpeg", wav: "audio/wav", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
};
export const mimeOf = (name: string) => MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
/** Picture formats that are safe to show inline and that models can look at. */
export const isInlineImage = (mime: string) => ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(mime);
/** Video formats a browser can play in the chat's player. */
export const isInlineVideo = (mime: string) => ["video/mp4", "video/webm", "video/quicktime"].includes(mime);
/** L154: audio the chat's player plays (a bot's voice note); never a page, never a script. */
export const isInlineAudio = (mime: string) => ["audio/wav", "audio/mpeg", "audio/ogg"].includes(mime);

/** Describes a file in the bot's library for showing it in the chat, or null if it is not a plain file there. */
export function attachmentAt(botId: string, rel: string): Attachment | null {
  let full: string;
  try { full = resolveInWorkspace(botId, rel); } catch { return null; }
  const st = lstatOrNull(full);
  if (!st?.isFile()) return null;
  const clean = path.relative(realRootOf(botId), full).split(path.sep).join("/");
  return { name: path.basename(full), path: clean, mime: mimeOf(full), size: st.size };
}

/** Stores an uploaded or generated file in the library without ever overwriting an existing one. */
export function storeLibraryFile(botId: string, folder: string, name: string, write: (target: string) => void, isReplay?: (full: string) => boolean): Attachment {
  const base = name.replace(/[^a-zA-Z0-9._ -]/g, "_").replace(/^\.+/, "").slice(-100) || "file";
  const dir = resolveInWorkspace(botId, folder);
  const rel = path.relative(realRootOf(botId), dir).split(path.sep).join("/");
  for (let i = 1; i < 10_000; i++) {
    const dot = base.lastIndexOf(".");
    const candidate = i === 1 ? base : dot > 0 ? `${base.slice(0, dot)}-${i}${base.slice(dot)}` : `${base}-${i}`;
    const target = rel ? `${rel}/${candidate}` : candidate;
    const existing = path.join(dir, candidate);
    if (lstatOrNull(existing)) {
      if (isReplay?.(existing)) return attachmentAt(botId, target)!;
      continue;
    }
    try { write(target); } catch (err) { if ((err as NodeJS.ErrnoException).code === "EEXIST") continue; throw err; }
    return attachmentAt(botId, target)!;
  }
  throw new Error("could not find a free file name");
}

export function storeBytes(botId: string, folder: string, name: string, bytes: Buffer): Attachment {
  return storeLibraryFile(botId, folder, name, target => { writeLibraryFile(botId, target, bytes, true); });
}

/** Trusted host delivery: preserve the exact artifact identity, never choose a new collision suffix.
 * The existing exclusive library writer enforces storage quota and safe paths.
 */
export function storeExactBytes(botId: string, rel: string, bytes: Buffer): Attachment {
  writeLibraryFile(botId, rel, bytes, true);
  const stored = attachmentAt(botId, rel);
  if (!stored || stored.path !== rel) throw new Error("Exact artifact not available");
  return stored;
}

/** Where a library file sits from the bot's own point of view. */
export const botPathOf = (rel: string) => (kind === "linux" ? `~/files/${rel}` : rel);

/** Read the verified file and prepare only the bytes that will enter the model context. */
export async function imageForModel(botId: string, a: Attachment, budget: number): Promise<{ mediaType: string; data: string } | null> {
  if (!isInlineImage(a.mime)) return null;
  try {
    const { fd, size, full } = openLibraryFile(botId, a.path);
    let bytes: Buffer;
    try {
      if (size > MAX_UPLOAD_BYTES || !size) return null;
      if (size > SINGLE_UPLOAD_BYTES) {
        const preview = await largeFilePreview(fd, full, budget);
        return { mediaType: "image/jpeg", data: preview.toString("base64") };
      }
      bytes = readFileSync(fd);
    } finally { closeSync(fd); }
    if (bytes.length <= budget) return { mediaType: a.mime, data: bytes.toString("base64") };
    const preview = await imagePreview(bytes, budget);
    return { mediaType: "image/jpeg", data: preview.toString("base64") };
  } catch { return null; }
}

export function removeWorkspace(botId: string) {
  for (const base of [config.workspaceDir, config.profileDir]) rmSync(path.join(base, safeId(botId)), { recursive: true, force: true });
}

// ── Shell ────────────────────────────────────────────────────────────────────
const OUTPUT_TAIL = 20_000;

/** Runs a command for a bot. Without a Linux computer it runs on this server, in the bot's folder, with a scrubbed environment so no server secret reaches it. */
/** Whether bots can run commands: in their own Linux computer, or — only when explicitly switched on — on this server. */
export const shellAvailable = () => (kind === "linux" ? config.shellEnabled : config.hostShell);
/** Commands run on this server itself (no container runtime): every one asks the user first. */
export const shellOnHost = () => kind !== "linux";

export function runShell(botId: string, userId: string, command: string, timeoutSec: number, signal?: AbortSignal): Promise<{ code: number | null; output: string; timedOut: boolean }> {
  if (!shellAvailable()) return Promise.reject(new Error(kind === "linux" ? "shell access is switched off on this server" : "shell access needs a Linux computer per bot (Docker) on this server; it is not offered on the server itself unless SHELL_ENABLED=1 is set"));
  // On a Linux computer the command runs inside the bot's own machine, never on this server.
  if (kind === "linux") return linuxShell(botId, userId, workspaceOf(botId), command, timeoutSec, signal);
  const cwd = workspaceOf(botId);
  const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: cwd, LANG: process.env.LANG ?? "C.UTF-8", TERM: "dumb" };
  return new Promise((resolve) => {
    const child = spawn("bash", ["-lc", command], { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let timedOut = false;
    const add = (chunk: Buffer) => { output = (output + chunk.toString("utf8")).slice(-OUTPUT_TAIL * 2); };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    const kill = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { /* already exited */ } };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutSec * 1000);
    signal?.addEventListener("abort", kill, { once: true });
    child.on("error", (err) => { clearTimeout(timer); resolve({ code: null, output: String(err.message), timedOut }); });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", kill);
      resolve({ code, output: output.slice(-OUTPUT_TAIL), timedOut });
    });
  });
}
