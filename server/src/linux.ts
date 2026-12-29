import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { resourcePrefix, botsBridgeName } from "./computer-isolation.js";
import { now } from "./store.js";
import { noteSignal } from "./sentinel/signals.js";
import type { ClickTarget } from "./computer.js";
import type { ElementAnswer, ElementRequest, ElementSnapshot } from "./screen-elements.js";
import type { HeldDownload } from "./browser-downloads.js";
import { BROWSER_PY, browserTrouble, dialogWords, tabNote, type BrowserAnswer, type GuardedClick } from "./browser-cdp.js";
import { refreshImageSandbox, sandboxRunArgs, sandboxSpec } from "./browsersandbox.js";
import { assertDiskRoomForComputer, assertDiskRoomToWake } from "./computerguard.js";
import { INSTALL_LABEL, installId, OWNER_COLUMNS, ownerOf } from "./installowner.js";

/**
 * A real Linux computer per bot: one container each, with a graphical desktop, a browser, a terminal
 * and a root shell. The bot's home folder lives in a volume, so installed tools, browser logins and
 * files survive sleep and restarts. Idle computers are stopped ("asleep") and started again on demand.
 */

export interface Exec { code: number | null; stdout: Buffer; stderr: string; timedOut: boolean }

/** Whether a failed docker call's error is about Docker itself: refused by Ollobu's proxy, or Docker unreachable. */
export function dockerTrouble(stderr: string): "proxy_refused" | "daemon_unreachable" | null {
  if (/Refused by Ollobu's Docker proxy/.test(stderr)) return "proxy_refused";
  if (/Cannot connect to the Docker daemon|error during connect|spawn docker ENOENT/.test(stderr)) return "daemon_unreachable";
  return null;
}

/** Runs the docker CLI without a shell, so no argument is ever interpreted. */
type OutputSink = (chunk: Buffer) => Promise<void>;
export function docker(args: string[], opts: { timeoutMs?: number; signal?: AbortSignal; maxBytes?: number; input?: string; output?: OutputSink } = {}): Promise<Exec> {
  return new Promise((resolve) => {
    const child = spawn("docker", args, { stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    // A command that exits before reading its input raises EPIPE on it; that is not worth crashing over.
    if (opts.input !== undefined) { child.stdin!.on("error", () => {}); child.stdin!.end(opts.input); }
    const chunks: Buffer[] = [];
    let size = 0, stderr = "", timedOut = false;
    const max = opts.maxBytes ?? 20_000_000;
    let writeError = "";
    const sink = opts.output;
    const writing = sink ? (async () => {
      try {
        for await (const chunk of child.stdout!) {
          size += chunk.length;
          if (size > max) throw Error("VIDEO_TOO_LARGE");
          await sink(chunk);
        }
      } catch (err) { writeError = String(err); child.kill("SIGKILL"); }
    })() : undefined;
    if (!sink) child.stdout!.on("data", (c: Buffer) => { size += c.length; chunks.push(c); while (size > max && chunks.length > 1) size -= chunks.shift()!.length; });
    child.stderr!.on("data", (c: Buffer) => { stderr = (stderr + c.toString("utf8")).slice(-8000); });
    const kill = () => child.kill("SIGKILL");
    const timer = setTimeout(() => { timedOut = true; kill(); }, opts.timeoutMs ?? 30_000);
    opts.signal?.addEventListener("abort", kill, { once: true });
    const done = (code: number | null) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", kill);
      // The Sentinelle counts Docker calls refused by Ollobu's proxy or that cannot reach Docker at all (not a command's own failure).
      if (code !== 0) { const cls = dockerTrouble(stderr); if (cls) noteSignal("docker_error", cls); }
      resolve({ code, stdout: Buffer.concat(chunks), stderr, timedOut });
    };
    child.on("error", (err) => { stderr = String(err.message); done(null); });
    child.on("close", async code => {
      await writing;
      if (writeError) { stderr = writeError; done(1); }
      else done(code);
    });
  });
}

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "_");
/**
 * A computer is known by its key: a bot's own computer by the bot's id, a shared computer (Part B) by its own id
 * (sharedcomputers.ts). Container and home volume are named after the key.
 */
export const computerPrefix = resourcePrefix(config.computerNamespace);
const nameOf = (key: string) => `${computerPrefix}-${safeId(key)}`;
export const volumeOf = (key: string) => `${computerPrefix}-home-${safeId(key)}`;

// ── Which computer a bot uses (Part B: shared computers) ─────────────────────
export interface ComputerAllocator {
  /** The computer a bot works on right now, or last worked on (never waits): for views that never wake a computer. */
  current(botId: string): string;
  /**
   * Takes the computer for one call (or a whole subscription turn, see holdComputer): the bot's own one at once; a shared
   * one when it is free (another bot driving it makes this wait). Re-entrant for the same bot. Call `release` once.
   */
  acquire(botId: string, userId: string): Promise<{ key: string; release: () => void }>;
  /** The bots whose libraries a computer mounts (own computer: the bot itself). */
  members(key: string): string[];
  isShared(key: string): boolean;
  /** Whether the bot may stop the processes it runs there (a shared computer driven by another bot: no). */
  mayControl(botId: string): boolean;
}
const ownComputers: ComputerAllocator = {
  current: (botId) => botId, acquire: async (botId) => ({ key: botId, release: () => {} }), members: (key) => [key], isShared: () => false, mayControl: () => true,
};
let allocator: ComputerAllocator = ownComputers;
/** Set once at start-up by sharedcomputers.ts (null: every bot has its own computer, as in tests). */
export const setComputerAllocator = (a: ComputerAllocator | null) => { allocator = a ?? ownComputers; };
/** The key of the computer the bot uses now (or last used). */
export const machineOf = (botId: string) => allocator.current(botId);
export const isSharedMachine = (key: string) => allocator.isShared(key);
/** The bots a computer serves (own computer: the bot; shared: its account's shared bots; free computer: its one bot). */
export const machineMembers = (key: string) => allocator.members(key);
/** Memory and CPUs of a computer when it is made (freecomputers.ts: smaller ones); null: DESKTOP_MEMORY / DESKTOP_CPUS. */
let runLimitsOf: (key: string) => { memory: string; cpus: number } | null = () => null;
export const setRunLimits = (fn: typeof runLimitsOf) => { runLimitsOf = fn; };
export const mayControlProcesses = (botId: string) => allocator.mayControl(botId);
/** The container the bot's commands go to: its own computer, or the shared one it works on. */
export const containerName = (botId: string) => nameOf(allocator.current(botId));
/** The container of a computer given by its key (shared computers' views). */
export const containerOfKey = (key: string) => nameOf(key);
/** A bot's library folder on this server (computer.ts workspaceOf), for mounting the libraries of a shared computer. */
let workspaceOfBot: (botId: string) => string = (botId) => path.join(config.workspaceDir, safeId(botId));
export const setWorkspaceSource = (fn: (botId: string) => string) => { workspaceOfBot = fn; };

/** True when a container runtime answers and the desktop image has been built. */
export async function linuxReady(): Promise<{ ok: boolean; reason: string }> {
  const info = await docker(["version", "--format", "{{.Server.Version}}"], { timeoutMs: 8000 });
  if (info.code !== 0) return { ok: false, reason: "Docker is not installed or not running" };
  const image = await docker(["image", "inspect", config.desktopImage, "--format", "{{.Id}}"], { timeoutMs: 8000 });
  if (image.code !== 0) return { ok: false, reason: `the desktop image "${config.desktopImage}" has not been built yet (run: npm run computer:build)` };
  return { ok: true, reason: "" };
}

/**
 * How the bot's library folder reaches its computer. Normally it is a plain folder on this machine.
 * When Ollobu runs in a container, that folder only exists inside a Docker volume, so the same
 * sub-folder of that volume is mounted instead.
 */
export function libraryMount(workspace: string, dst = "/root/files", readonly = false): string[] {
  if (!config.dataVolume) return ["-v", `${workspace}:${dst}${readonly ? ":ro" : ""}`];
  const sub = path.relative(config.dataDir, workspace).split(path.sep).join("/");
  return ["--mount", `type=volume,src=${config.dataVolume},dst=${dst},volume-subpath=${sub}${readonly ? ",readonly" : ""}`];
}

// ── The bots' own way to this server (H2) ────────────────────────────────────
/**
 * In "socket" mode (config.botLink) each computer gets a folder of this server's data, mounted read-only at /run/sklubot,
 * holding a Unix socket that only answers that computer's bots (botlink.ts). A forwarder inside the computer (socat,
 * already in the desktop image: `socat TCP-LISTEN:<port>,bind=127.0.0.1,reuseaddr,fork UNIX-CONNECT:<socket>`, options
 * from `socat -hh`, socat 1.7.4) offers it on 127.0.0.1 to Claude Code, Codex and sklubot-api.
 */
export const BOT_LINK_MOUNT = "/run/sklubot";
export const botLinkDir = (key: string) => path.join(config.dataDir, "botlink", safeId(key));
/** Where the computers' programs reach this server's tool endpoint and credential relay. */
export const botBaseUrl = () => (config.botLink === "socket" ? `http://127.0.0.1:${config.botLinkPort}` : config.engineBaseUrl);
let ensureLink: (key: string) => Promise<void> = async (key) => { if (config.botLink === "socket") mkdirSync(botLinkDir(key), { recursive: true }); };
/** Set at start-up by botlink.ts: opens (or reopens) the socket of a computer. */
export const setBotLinkOpener = (fn: (key: string) => Promise<void>) => { ensureLink = fn; };
const linkMount = (key: string): string[] =>
  config.botLink !== "socket" ? []
    : config.dataVolume ? ["--mount", `type=volume,src=${config.dataVolume},dst=${BOT_LINK_MOUNT},readonly,volume-subpath=botlink/${safeId(key)}`]
    : ["-v", `${botLinkDir(key)}:${BOT_LINK_MOUNT}:ro`];
const startForwarder = (key: string) => config.botLink !== "socket" ? Promise.resolve()
  : docker(["exec", "-d", nameOf(key), "socat", `TCP-LISTEN:${config.botLinkPort},bind=127.0.0.1,reuseaddr,fork`, `UNIX-CONNECT:${BOT_LINK_MOUNT}/s.sock`], { timeoutMs: 15_000 }).then(() => {});

/**
 * The computers' network in "socket" mode: a bridge whose containers cannot reach each other
 * (`com.docker.network.bridge.enable_icc=false`), with a fixed interface name so the optional host firewall rules of
 * deploy/install.sh can name it (`com.docker.network.bridge.name`) — both are documented bridge driver options:
 * https://docs.docker.com/engine/network/drivers/bridge/#options. Ollobu's server is not on it. Made if missing: at
 * start-up, and when a computer finds it gone (wake). Callers at the same moment share one attempt.
 */
let ensuringNetwork: Promise<string | null> | null = null;
export const ensureBotsNetwork = (): Promise<string | null> => (ensuringNetwork ??= makeBotsNetwork().finally(() => { ensuringNetwork = null; }));
/** Docker's words when a container's network was removed since (a clean-up): a container keeps the id of the network it was made on. */
const networkGone = (stderr: string) => /\bnetwork \S+ not found\b/.test(stderr);
async function makeBotsNetwork(): Promise<string | null> {
  if (config.botLink !== "socket") return null;
  const name = config.botsNetwork;
  const r = await docker(["network", "inspect", name, "--format", "{{json .Options}}"], { timeoutMs: 10_000 });
  if (r.code === 0) {
    let opts: Record<string, string> = {};
    try { opts = JSON.parse(r.stdout.toString("utf8")) ?? {}; } catch { /* unreadable */ }
    if (config.computerNamespace) {
      const label = await docker(["network", "inspect", name, "--format", `{{index .Labels "${INSTALL_LABEL}"}}`], { timeoutMs: 10_000 });
      if (opts["com.docker.network.bridge.name"] !== botsBridgeName(config.computerNamespace) || label.code !== 0 || label.stdout.toString("utf8").trim() !== installId()) return `the dedicated network ${name} is not owned by this Ollobu installation`;
    }
    return opts["com.docker.network.bridge.enable_icc"] === "false" ? null
      : `the network ${name} already exists without com.docker.network.bridge.enable_icc=false: the bots' computers can reach each other on it. Remove it (docker network rm ${name}) while no computer runs: Ollobu makes it again, and puts each computer back on it at its next start, its files kept.`;
  }
  const made = await docker(["network", "create", "--driver", "bridge", "-o", "com.docker.network.bridge.enable_icc=false", "-o", `com.docker.network.bridge.name=${botsBridgeName(config.computerNamespace)}`, "--label", "sklubot=bots", ...(config.computerNamespace ? ["--label", `${INSTALL_LABEL}=${installId()}`] : []), name], { timeoutMs: 20_000 });
  if (made.code !== 0) throw new Error(`could not create the bots' network ${name}: ${made.stderr.trim().slice(0, 300)}`);
  return null;
}

// ── The team folder (wave 8) ─────────────────────────────────────────────────
/**
 * The account's team folder for a bot's computer: a folder of this server's data (per account, see computer.ts
 * teamDirOf), mounted at /root/team the same way as the library. Null: none for this bot (switched off, not an agent of
 * that account, an invented bot of the desk test). Set once at start-up by computer.ts.
 */
let teamFolderOf: (botId: string, userId: string) => string | null = () => null;
export const setTeamFolderSource = (fn: (botId: string, userId: string) => string | null) => { teamFolderOf = fn; };
/** The team folder of a computer: its bot's; for a shared computer, its account's when one of its bots has it. */
const teamOfKey = (key: string, userId: string) => {
  for (const m of allocator.members(key)) { const t = teamFolderOf(m, userId); if (t) return t; }
  return null;
};
/** The label a computer carries: whether it was made with the team folder ("1") or not ("0"; absent on older ones). */
export const TEAM_LABEL = "sklubot.team";
/**
 * What a computer was made with, besides the team folder: its way to this server (H2), its runtime, and for a shared
 * computer the libraries it mounts. A computer whose label differs (or that has none: made before this label) is made
 * again from the image when it is not in use — its home volume is kept, like for the team folder.
 */
export const SPEC_LABEL = "sklubot.spec";
// The desktop image a computer is made from: when a deploy rebuilds it (new tools, fixes in start-desktop.sh), a computer
// made from the older image is made again from the new one as soon as nothing runs in it — its home volume (/root:
// files, sign-ins, settings) and its library are kept, as for the other differences below. Read at most every 60 s;
// only a real image id counts (Docker unreachable or a test stand-in: nothing added, nothing made again).
let imageId = "", imageCheckedAt = 0;
async function refreshImageId(): Promise<void> {
  if (Date.now() - imageCheckedAt < 60_000) return;
  imageCheckedAt = Date.now();
  const r = await docker(["image", "inspect", config.desktopImage, "--format", "{{.Id}}"], { timeoutMs: 8000 }).catch(() => null);
  const m = r && r.code === 0 ? /^sha256:([0-9a-f]{12})/.exec(r.stdout.toString("utf8").trim()) : null;
  if (m) imageId = m[1];
}
/** Tests: read the image id again at the next wake. */
export const forgetImageId = () => { imageCheckedAt = 0; };
const specOf = (key: string) => {
  const link = config.botLink === "socket" ? `socket:${config.botsNetwork}` : `net:${config.desktopNetwork || "host"}`;
  const libs = allocator.isShared(key) ? `;libs:${[...allocator.members(key)].sort().join(",")}` : "";
  const img = imageId ? `;img:${imageId}` : "";
  // L48: `;sb:<profile hash>` once the image runs its browser sandboxed (browsersandbox.ts).
  return `${link};rt:${config.desktopRuntime || "default"}${libs}${img}${sandboxSpec()}`;
};
/** Each computer's team label, by container name, in one call (for the library view). */
export async function teamLabels(): Promise<Map<string, string>> {
  const r = await docker(["ps", "-a", "--filter", "label=sklubot=desktop", "--format", `{{.Names}}\t{{.Label "${TEAM_LABEL}"}}`], { timeoutMs: 10_000 });
  const out = new Map<string, string>();
  for (const line of r.stdout.toString("utf8").split("\n")) { const [name, label] = line.split("\t"); if (name) out.set(name, (label ?? "").trim()); }
  return out;
}
const labelsOf = async (key: string): Promise<Record<string, string> | null> => {
  const r = await docker(["inspect", "--format", "{{json .Config.Labels}}", nameOf(key)], { timeoutMs: 8000 });
  if (r.code !== 0) return null;
  try { return JSON.parse(r.stdout.toString("utf8")) ?? {}; } catch { return {}; }
};

// ── Dressing: each computer looks like its bot's own ─────────────────────────
const HEX: Record<string, string> = {
  ink: "#3a4150", clay: "#a9634a", ember: "#dd5230", amber: "#c08310", moss: "#5a8739", teal: "#138a84",
  sky: "#2c86cf", indigo: "#525dd6", plum: "#8c4ba6", rose: "#cf4576", slate: "#607086",
};
export interface Look { name: string; label: string; color: string; locale: string; owner: string; /** Character type, drawn on the home page. */ kind?: string }
let lookOf: (botId: string) => Look | null = () => null;
/** Tells this module how to find a computer's name, colour and owner by its key (set once at start-up): a bot's, or a shared computer's. */
export const setLookSource = (fn: (botId: string) => Look | null) => { lookOf = fn; };
/** Looks given directly, for computers of bots that are not in the database (the desk test's invented bots). */
const lookOverrides = new Map<string, Look>();
export const setLookOverride = (botId: string, look: Look | null) => { if (look) lookOverrides.set(botId, look); else lookOverrides.delete(botId); };
const currentLook = (botId: string) => lookOverrides.get(botId) ?? lookOf(botId);
/**
 * What dress.py receives. The bot's id travels along: the wallpaper's doodles are laid out from it (B-1), so a renamed
 * bot keeps the same arrangement and only a new colour changes the tints.
 */
const lookPayload = (botId: string, look: Look) => JSON.stringify({ ...look, color: HEX[look.color] ?? look.color, id: botId });

/** The look last applied to each computer by this server process. */
const dressedWith = new Map<string, string>();
/** A dressing under way per bot: every caller waits for the same attempt (U-005). */
const dressing = new Map<string, Promise<void>>();
type DressRunner = (botId: string, payload: string) => Promise<{ code: number | null; stderr: string }>;
let dressRunner: DressRunner = (botId, payload) => docker(["exec", "-i", nameOf(botId), "python3", "/opt/sklubot/dress.py"], { timeoutMs: 60_000, input: payload });
/** For tests: replace what applies a look (null puts the real one back). */
export const setDressRunner = (fn: DressRunner | null) => { dressRunner = fn ?? ((botId, payload) => docker(["exec", "-i", nameOf(botId), "python3", "/opt/sklubot/dress.py"], { timeoutMs: 60_000, input: payload })); };

/**
 * Applies the bot's look to its computer, once per bot and per server run (U-005): concurrent callers share one
 * attempt; a success is remembered (until the look changes or the computer sleeps); a failure is logged and forgotten,
 * so the next request tries again. `force`: apply even if this look was applied already (dress.py still only redoes
 * what changed or died, see its fast path).
 */
export function ensureDressed(botId: string, force = false): Promise<void> {
  const look = currentLook(botId);
  if (!look) return Promise.resolve();
  const payload = lookPayload(botId, look);
  const inflight = dressing.get(botId);
  if (inflight) return force ? inflight.catch(() => {}).then(() => ensureDressed(botId, true)) : inflight;
  if (!force && dressedWith.get(botId) === payload) return Promise.resolve();
  const job = (async () => {
    const r = await dressRunner(botId, payload);
    if (r.code !== 0) throw new Error(`could not dress the screen: ${r.stderr.trim().slice(0, 300) || `exit ${r.code}`}`);
    dressedWith.set(botId, payload);
  })();
  dressing.set(botId, job);
  job.catch((err) => { dressedWith.delete(botId); console.error(`[dress ${botId}]`, (err as Error).message); })
    .finally(() => { if (dressing.get(botId) === job) dressing.delete(botId); });
  return job;
}
const dress = (botId: string) => ensureDressed(botId);

/** Capabilities a bot's computer keeps (Docker's defaults minus MKNOD, NET_RAW, SYS_CHROOT, SETPCAP, SETFCAP, FSETID, NET_BIND_SERVICE). */
export const COMPUTER_CAPS = ["CHOWN", "DAC_OVERRIDE", "FOWNER", "SETUID", "SETGID", "KILL", "AUDIT_WRITE"];

export type Power = "running" | "asleep" | "absent";
interface Machine {
  /** The computer's key (a bot's id, or a shared computer's id). */
  key: string; userId: string; lastUsedAt: number; busy: number; power: Power;
  /** When the container was last seen running (checked again after 120 s). */ verifiedAt?: number;
  /** The spec label read from the container in this server run (undefined: not checked yet, e.g. adopted after a restart). */ spec?: string;
  /** Shared computer: the bot whose library /root/files points at now. */ filesFor?: string;
}
const machines = new Map<string, Machine>();
/** The spec label each computer was really made with, as last read or set by wake (a computer in use keeps its old one). */
const madeWith = new Map<string, string>();
const starting = new Map<string, Promise<void>>();
let changed: (userId: string) => void = () => {};
export const onMachinesChanged = (fn: (userId: string) => void) => { changed = fn; };
/** Told when a computer was just started (from asleep or made anew), e.g. to check its disk (disk.ts): once per bot using it. */
const wokenListeners: ((botId: string, userId: string) => void)[] = [];
const woken = (key: string, userId: string) => { for (const botId of allocator.members(key)) for (const fn of wokenListeners) { try { fn(botId, userId); } catch (err) { console.error("[woken]", err); } } };
export const onComputerWoken = (fn: (botId: string, userId: string) => void) => { wokenListeners.push(fn); };

const powerOfKey = async (key: string): Promise<Power> => {
  const r = await docker(["inspect", "--format", "{{.State.Running}}", nameOf(key)], { timeoutMs: 8000 });
  return r.code !== 0 ? "absent" : r.stdout.toString().trim() === "true" ? "running" : "asleep";
};
/** Whether the computer the bot uses (its own, or the shared one it works on) is on. */
export const powerOf = (botId: string): Promise<Power> => powerOfKey(allocator.current(botId));

/** Load fix 4: this server run has listed the computers that exist (adoptMachines): one it does not know does not exist. */
let adopted = false;
/** Load fix 4: what Docker last said of each computer, for a few seconds (forgotten whenever its state changes here). */
const powerSeen = new Map<string, { at: number; power: Power }>();
export const POWER_SEEN_MS = 5000;
/**
 * The cheap form of powerOf, for what runs at every chat turn (file snapshots, page checks): a bot that has no computer
 * (none listed at start, none made since) gets "absent" without asking Docker, and Docker's answer is kept POWER_SEEN_MS.
 */
export async function powerOfQuick(botId: string): Promise<Power> {
  const key = allocator.current(botId);
  if (adopted && !machines.has(key) && !starting.has(key) && !reserved.has(key)) return "absent";
  const seen = powerSeen.get(key);
  if (seen && now() - seen.at < POWER_SEEN_MS && now() >= seen.at) return seen.power;
  const power = await powerOfKey(key);
  powerSeen.set(key, { at: now(), power });
  return power;
}

function note(key: string, userId: string, power: Power): Machine {
  powerSeen.delete(key);
  let m = machines.get(key);
  if (!m) machines.set(key, (m = { key, userId, lastUsedAt: now(), busy: 0, power }));
  if (m.power !== power) { m.power = power; changed(userId); }
  return m;
}

/** Computers being put to sleep right now: they no longer count as awake, and nobody picks them twice. */
const stopping = new Set<string>();
/** Computers allowed to wake (room was made for them) that are still starting: they count as awake already. */
const reserved = new Map<string, string>(); // key → its account

/** Told just before a computer goes to sleep or is wiped: what runs in it stops (local tool servers, localtools.ts), per bot. */
const stoppingListeners: ((botId: string) => void)[] = [];
export const onComputerStopping = (fn: (botId: string) => void) => { stoppingListeners.push(fn); };
const tellStopping = (key: string) => { for (const botId of allocator.members(key)) for (const fn of stoppingListeners) { try { fn(botId); } catch (err) { console.error("[computer stopping]", err); } } };

async function sleepMachine(key: string) {
  const m = machines.get(key);
  tellStopping(key);
  stopping.add(key);
  try {
    await docker(["stop", "-t", "3", nameOf(key)], { timeoutMs: 30_000 });
    dressedWith.delete(key);
    if (m) { m.filesFor = undefined; note(key, m.userId, "asleep"); }
  } finally { stopping.delete(key); }
}

/** Hosted mode (hosted.ts): how many computers an account may keep awake, and the error when they are all busy. */
let awakeLimitOf: (userId: string) => { max: number; error: () => Error } | null = () => null;
export const setAwakeLimit = (fn: typeof awakeLimitOf) => { awakeLimitOf = fn; };
/** Why an account may not start a computer that is asleep, asked in turn: its hours of the month (L95, computerhours.ts), its storage (computerdisk.ts). */
type WakeGate = (userId: string) => Error | null | Promise<Error | null>;
const wakeGates = new Map<string, WakeGate>();
export const setWakeGate = (name: string, fn: WakeGate) => { wakeGates.set(name, fn); };
/** Computers allowed to start under an account's own limit, not running yet (key → account). */
const accountReserved = new Map<string, string>();

/** All the awake computers are busy and none could be put to sleep in time. Nothing was evicted. */
export class ComputersBusyError extends Error {
  constructor(readonly max: number) {
    super(`All ${max} computers are busy right now, and a busy computer is never put to sleep. Try again in a few minutes, or raise MAX_DESKTOPS on the server.`);
    this.name = "ComputersBusyError";
  }
}

// ── D-23: each account's share of the server's computers ────────────────────
/** How many computers the account may keep awake (accountcomputers.ts: MAX_DESKTOPS_PER_ACCOUNT, operators apart); null: no share. */
let accountCapOf: (userId: string) => number | null = () => null;
export const setAccountCap = (fn: typeof accountCapOf) => { accountCapOf = fn; };
/** Whether a bot has a task running (agent/loop.ts isRunning, wired in index.ts): its computer is busy for its account then. */
let taskRunning: (botId: string) => boolean = () => false;
export const setTaskRunning = (fn: typeof taskRunning) => { taskRunning = fn; };
/** The line in the waiting bot's chat (accountcomputers.ts): who uses the account's computer, who is ahead in line. */
export interface AccountWait { waiting(holders: string[], ahead: string[]): void; got(): void; gaveUp(): void }
let accountWaitOf: (botIds: string[], userId: string) => AccountWait | null = () => null;
export const setAccountWaitNotice = (fn: typeof accountWaitOf) => { accountWaitOf = fn; };
/** Per account, the computers waiting for the account's share, in the order they came (first come, first served). */
const accountLines = new Map<string, string[]>();
/** For tests: how often a waiting computer looks again. */
export const accountTiming = { stepMs: 250 };

/** The account's computers are all busy with its other tasks: `holders`, the bots using them. Nothing was evicted. */
export class AccountComputerBusyError extends ComputersBusyError {
  readonly account = true;
  constructor(max: number, readonly userId: string, readonly holders: string[]) {
    super(max);
    this.message = `This account may keep ${max} computer(s) awake at once on this server, and ${max === 1 ? "its computer is" : "they are all"} busy with another task of the account; a busy computer is never put to sleep. The user can wait for that task to end, stop it, or continue later.`;
  }
}

/** The account's share now: the stricter of its own (MAX_DESKTOPS_PER_ACCOUNT, under MAX_DESKTOPS) and its plan's (hosted mode). */
function accountShare(userId: string): { max: number; plan: { max: number; error: () => Error } | null } | null {
  const plan = awakeLimitOf(userId);
  const own = accountCapOf(userId);
  const mine = own !== null && own < config.maxDesktops ? own : null;
  if (!plan && mine === null) return null;
  // A tie goes to the account's own share: its card names who uses the computer and goes on by itself (accountcomputers.ts).
  return plan && (mine === null || plan.max < mine) ? { max: plan.max, plan } : { max: mine!, plan: null };
}
const accountAwake = (userId: string, key: string) => [
  ...[...machines.values()].filter((m) => m.userId === userId && m.power === "running" && !stopping.has(m.key) && m.key !== key),
  ...[...accountReserved].filter(([id, u]) => u === userId && id !== key).map(([id]) => ({ key: id, busy: 1, lastUsedAt: 0 })),
];
/** Busy for its account: a call or a hold in it, or a task running for one of the bots it serves (other than `except`). */
const accountBusy = (m: { key: string; busy: number }, except: string[]) => m.busy > 0 || allocator.members(m.key).some((b) => !except.includes(b) && taskRunning(b));
/** The bots using a computer: the one driving a shared computer, else the bots it serves. */
const usersOf = (key: string) => { const m = machines.get(key); return allocator.isShared(key) && m?.filesFor ? [m.filesFor] : allocator.members(key); };
/** The bots using the account's busy computers now. */
export const accountHolders = (userId: string): string[] => [...new Set(accountAwake(userId, "").filter((m) => accountBusy(m, [])).flatMap((m) => usersOf(m.key)))];
/** Whether one more computer of the account could wake now (no share, or fewer busy ones than its share). */
export function accountHasRoom(userId: string): boolean {
  const share = accountShare(userId);
  return !share || accountAwake(userId, "").filter((m) => accountBusy(m, [])).length < share.max;
}
/** For tests: the computers waiting for the account's share, first in line first. */
export const accountLine = (userId: string): string[] => [...(accountLines.get(userId) ?? [])];

/**
 * D-23 (owner's decision « 1 ordinateur par compte »): an account keeps at most its share of computers awake. Its
 * computers waiting for the share take it in the order they came. An idle one of the account goes to sleep for the next
 * (its home volume is kept); a busy one (a call, a whole Claude Code / Codex turn, a task running) never does: the next
 * waits, its chat says who uses the account's computer, and past COMPUTER_WAIT_SEC it gets AccountComputerBusyError (a
 * card with remedies, accountcomputers.ts) — or, when the plan's limit is the stricter one, the plan's error. Bots that
 * share one computer count once (one key). Other accounts are not held up: each has its own share.
 */
async function accountRoom(key: string, userId: string) {
  const share = accountShare(userId);
  if (!share) return;
  const mine = allocator.members(key);
  const line = accountLines.get(userId) ?? [];
  accountLines.set(userId, line);
  if (!line.includes(key)) line.push(key);
  const notice = share.plan ? null : accountWaitOf(mine, userId);
  try {
    await makeRoom({
      max: share.max, waitMs: config.computerWaitMs, stepMs: accountTiming.stepMs,
      awake: () => accountAwake(userId, key),
      myTurn: () => line[0] === key,
      isBusy: (m) => accountBusy(m, mine),
      take: () => { accountReserved.set(key, userId); },
      pick: (m) => { stopping.add(m.key); },
      free: (m) => sleepMachine(m.key),
      onWait: (awake) => notice?.waiting([...new Set(awake.filter((m) => accountBusy(m, mine)).flatMap((m) => usersOf(m.key)))], line.slice(0, Math.max(0, line.indexOf(key))).flatMap(usersOf)),
    });
    notice?.got();
  } catch (err) {
    if (!(err instanceof ComputersBusyError)) throw err;
    notice?.gaveUp();
    throw share.plan ? share.plan.error() : new AccountComputerBusyError(share.max, userId, accountHolders(userId).filter((b) => !mine.includes(b)));
  } finally {
    const i = line.indexOf(key);
    if (i !== -1) line.splice(i, 1);
    if (!line.length) accountLines.delete(userId);
  }
}

// ── Owner's decision « Je garde les 4, mais si un client a besoin, je partage » ───────────────────────────────────────
/** Whether an account is the server's owner or an operator (accountcomputers.ts isServerOperator); the others are customers. */
let operatorOf: (userId: string) => boolean = () => false;
export const setOperatorCheck = (fn: typeof operatorOf) => { operatorOf = fn; };
/** Told when an idle computer of an operator was put to sleep for a customer (accountcomputers.ts: a line for the operator). */
let lentNotice: (botIds: string[], operatorId: string) => void = () => {};
export const setLentNotice = (fn: typeof lentNotice) => { lentNotice = fn; };
/** Computers asked by a customer (or as an operator's only one) waiting for a place: an operator's extra one waits behind. */
const firstWaiting = new Set<string>();
/** Customers whose card says a computer will be lent to them (accountcomputers.ts lendWhenFree): their place ahead of the operators' extra computers, until `until`. */
const claims = new Map<string, { userId: string; until: number }>();
export const claimPlace = (id: string, userId: string, until = Infinity) => { claims.set(id, { userId, until }); };
export const dropClaim = (id: string) => { claims.delete(id); };
const claimed = () => { for (const [id, c] of claims) if (c.until < Date.now()) claims.delete(id); return claims.size > 0; };
/** For tests: how often a computer waiting for a place on the server looks again. */
export const serverTiming = { stepMs: 1000 };

type Awake = { key: string; busy: number; lastUsedAt: number; userId?: string; startingFor?: string };
const serverAwake = (key: string): Awake[] => [
  ...[...machines.values()].filter((m) => m.power === "running" && !stopping.has(m.key) && m.key !== key),
  ...[...reserved].filter(([id]) => id !== key).map(([id, startingFor]) => ({ key: id, busy: 1, lastUsedAt: 0, startingFor })),
];
const operatorPc = (m: Awake) => !!m.userId && operatorOf(m.userId);
/** Busy for the server: a call or a hold in it, or a task running for one of the bots it serves (never interrupted, even between two calls). */
const serverBusy = (m: Awake) => m.busy > 0 || allocator.members(m.key).some((b) => taskRunning(b));
const countOf = (userId: string, list: Awake[]) => list.filter((m) => m.userId === userId).length;
/** What a customer (or an operator's only computer) may put to sleep: idle ones, an operator's extra first, never an operator's last. */
const lendable = (list: Awake[]) => list
  .filter((m) => !serverBusy(m) && !(operatorPc(m) && countOf(m.userId!, list) <= 1))
  .sort((x, y) => Number(operatorPc(y)) - Number(operatorPc(x)) || x.lastUsedAt - y.lastUsedAt);
/** Hosted mode: the accounts on the free plan with a computer of their own, and how many places they may take together (freeshare.ts). */
let freeShare: { on: (userId: string) => boolean; max: () => number } = { on: () => false, max: () => Infinity };
export const setFreeShare = (s: typeof freeShare) => { freeShare = s; };
const freePc = (m: Awake) => freeShare.on(m.userId ?? m.startingFor ?? "");
/** The free plan's places are all taken, for an account on it: only an idle computer of the free plan can make room. */
const freeFull = (userId: string, list: Awake[]) => freeShare.on(userId) && list.filter(freePc).length >= freeShare.max();
const lendableTo = (userId: string, list: Awake[]) => { const full = freeFull(userId, list); return lendable(list).filter((m) => !full || freePc(m)); };
/** The paying accounts' computers waiting for a place: one of the free plan lets them go first. */
const payingWaiting = new Set<string>();
/**
 * How many computers of this account could get a place on the server now, as serverRoom decides (accountcomputers.ts: its
 * card goes on by itself). An account on the free plan: never past the free plan's own share, and after the paying ones.
 */
export function serverPlacesFor(userId: string): number {
  const list = serverAwake(""), first = !operatorOf(userId) || countOf(userId, list) === 0;
  if (!first && (firstWaiting.size > 0 || claimed())) return 0; // an operator's extra computer: after the customers
  const places = Math.max(0, config.maxDesktops - list.length) + (first ? lendable(list) : list.filter((m) => !serverBusy(m))).length;
  if (!freeShare.on(userId)) return places;
  if (payingWaiting.size > 0) return 0;
  return Math.min(places, Math.max(0, freeShare.max() - list.filter(freePc).length) + lendable(list).filter(freePc).length);
}
export class FreePlanBusyError extends ComputersBusyError {
  readonly freePlan = true;
  constructor(max: number) {
    super(max);
    this.message = `The computers this service keeps for the free plan (${max} at a time) are all busy right now, and a busy computer is never put to sleep. Nothing was done on the computer. Try again in a few minutes.`;
  }
}

/** Every computer is busy, an operator's extra one among them: it is lent to this customer as soon as its task ends. */
export class LendPendingError extends ComputersBusyError {
  readonly lendSoon = true;
  constructor(max: number, readonly userId: string) {
    super(max);
    this.message = `All ${max} computers are busy right now; a busy computer is never put to sleep. One of the server operator's extra computers will be lent to this account as soon as its current task ends; the bot goes on by itself then, or the user can continue later.`;
  }
}

/**
 * The server's limit (MAX_DESKTOPS). The operator may keep up to MAX_DESKTOPS_PER_ACCOUNT_OPERATOR computers, but a
 * customer goes first: an idle computer of the operator is put to sleep for it at once (home volume kept; the operator
 * gets a line, accountcomputers.ts); a busy one (a call, a hold, a task running: anyone's) is never interrupted — the customer
 * waits first in line, and an operator's extra request waits behind it, so the operator's 2nd..Nth computer goes to the
 * customer as soon as its task ends. The operator always keeps one. Past the wait, a customer gets LendPendingError when
 * an operator's extra computer is what holds it up (its card keeps its place and goes on by itself), else the usual one.
 * In hosted mode the free plan's accounts take part of the places only (freeshare.ts), after the paying ones.
 */
async function serverRoom(key: string, userId: string) {
  const customer = !operatorOf(userId);
  const first = customer || countOf(userId, serverAwake(key)) === 0;
  const free = freeShare.on(userId);
  // Held up by the free plan's own share, it does not hold the operators' extra computers up.
  if (first && !freeFull(userId, serverAwake(key))) firstWaiting.add(key);
  if (customer && !free) payingWaiting.add(key);
  try {
    await makeRoom<Awake>({
      max: config.maxDesktops, waitMs: config.computerWaitMs, stepMs: serverTiming.stepMs,
      awake: () => serverAwake(key),
      myTurn: () => (first || (firstWaiting.size === 0 && !claimed())) && !(free && payingWaiting.size),
      full: (list) => freeFull(userId, list),
      isBusy: serverBusy,
      victims: first ? (list) => lendableTo(userId, list) : undefined,
      take: () => { reserved.set(key, userId); if (customer) for (const [id, c] of claims) if (c.userId === userId) claims.delete(id); },
      pick: (m) => {
        stopping.add(m.key);
        if (customer && operatorPc(m)) { try { lentNotice(allocator.members(m.key), m.userId!); } catch (err) { console.error("[computer lent]", err); } }
      },
      free: (m) => sleepMachine(m.key),
    });
  } catch (err) {
    const list = serverAwake(key);
    if (err instanceof ComputersBusyError && freeFull(userId, list)) throw new FreePlanBusyError(freeShare.max());
    if (err instanceof ComputersBusyError && customer && list.some((m) => operatorPc(m) && countOf(m.userId!, list) > 1)) throw new LendPendingError(config.maxDesktops, userId);
    throw err;
  } finally { firstWaiting.delete(key); payingWaiting.delete(key); }
}

/**
 * Makes room for one more awake computer (or browser) without ever stopping one that is busy (a tool call, a command,
 * or a whole Claude Code / Codex turn in it). Under the limit: the slot is taken at once (`take`, synchronous, so two
 * callers can never both take the last slot). At the limit: the least recently used idle one is put to sleep (`pick`
 * marks it synchronously, `free` stops it). All busy: waits, checking every `stepMs`, for up to `waitMs`; past that,
 * ComputersBusyError. We wait rather than go over the limit: on a small server each computer holds its memory
 * (DESKTOP_MEMORY, 2 GB by default), and one too many can push the whole machine out of memory. SuperBot only ever stops
 * the screen of a bot that is not working, and gives up at once when it cannot (superbot server/src/screen.rs:78-107);
 * here a short wait comes first, since a busy computer often frees up within seconds.
 */
export async function makeRoom<T extends { busy: number; lastUsedAt: number }>(o: {
  max: number; awake: () => T[]; take: () => void; pick: (victim: T) => void; free: (victim: T) => Promise<void>; waitMs: number; stepMs?: number;
  /** D-23: a caller in a line waits while it is not its turn (never takes or evicts before the ones ahead of it). */
  myTurn?: () => boolean;
  /** No place for this caller although the limit is not reached: it can only take the place of a victim. */
  full?: (awake: T[]) => boolean;
  /** D-23: what counts as busy (default: `busy > 0`); a busy one is never put to sleep. */
  isBusy?: (m: T) => boolean;
  /** D-23: told at each look while the caller waits (the awake ones). */
  onWait?: (awake: T[]) => void;
  /** The ones that may be put to sleep, best first (default: the idle ones, least recently used first). */
  victims?: (awake: T[]) => T[];
}): Promise<void> {
  const deadline = Date.now() + o.waitMs;
  for (;;) {
    const awake = o.awake();
    const turn = o.myTurn?.() ?? true;
    if (turn && awake.length < o.max && !o.full?.(awake)) { o.take(); return; }
    const victim = !turn ? undefined : o.victims ? o.victims(awake)[0] : [...awake].sort((a, b) => a.lastUsedAt - b.lastUsedAt).find((m) => !(o.isBusy ? o.isBusy(m) : m.busy > 0));
    if (victim) { o.pick(victim); o.take(); await o.free(victim); return; }
    if (Date.now() >= deadline) throw new ComputersBusyError(o.max);
    o.onWait?.(awake);
    await new Promise((r) => setTimeout(r, Math.min(o.stepMs ?? 1000, Math.max(1, deadline - Date.now()))));
  }
}

// ── M2: an optional size limit for each computer's own disk layer ────────────
/**
 * `docker run --storage-opt size=<quota>` (docs.docker.com/reference/cli/docker/container/run/#storage-opt): "only
 * available for the devicemapper, btrfs, overlay2, windowsfilter, and zfs storage drivers. For the overlay2 storage
 * driver, the size option is only available if the backing filesystem is xfs and mounted with the pquota mount option."
 * `docker info` names the driver and the backing filesystem (not the pquota option): overlay2 on xfs, btrfs and zfs are
 * tried; when Docker still refuses the option, the computer is made without it and the quota is not tried again.
 */
let quotaSupport: boolean | null = null;
export const resetQuotaSupport = () => { quotaSupport = null; };
export function quotaPossible(driver: string, backing: string): boolean {
  const d = driver.trim().toLowerCase();
  return d === "btrfs" || d === "zfs" || (d === "overlay2" && backing.trim().toLowerCase() === "xfs");
}
async function quotaArgs(): Promise<string[]> {
  if (!config.desktopDiskQuota) return [];
  if (quotaSupport === null) {
    const r = await docker(["info", "--format", "{{.Driver}}\t{{json .DriverStatus}}"], { timeoutMs: 10_000 });
    const [driver = "", status = "[]"] = r.stdout.toString("utf8").trim().split("\t");
    let backing = "";
    try { backing = (JSON.parse(status) as string[][]).find((p) => p[0] === "Backing Filesystem")?.[1] ?? ""; } catch { /* none */ }
    quotaSupport = r.code === 0 && quotaPossible(driver, backing);
    if (!quotaSupport) console.log(`[computers] DESKTOP_DISK_QUOTA is set but the storage driver (${driver || "?"}${backing ? ` on ${backing}` : ""}) cannot limit a container's size: skipped.`);
  }
  return quotaSupport ? ["--storage-opt", `size=${config.desktopDiskQuota}`] : [];
}

/**
 * A container's log (what is written to its first program's output) is a file of the server that `docker ps --size` leaves
 * out, and Docker's default driver never cuts it: "max-size: the maximum size of the log before it is rolled … Defaults to
 * -1 (unlimited)" (docs.docker.com/engine/logging/drivers/json-file/#options). « local » cuts it by itself; the others
 * write to the host's own journal.
 */
let logDriver: string | null = null;
async function logArgs(): Promise<string[]> {
  if (logDriver === null) {
    const r = await docker(["info", "--format", "{{.LoggingDriver}}"], { timeoutMs: 10_000 });
    if (r.code !== 0) return [];
    logDriver = r.stdout.toString("utf8").trim();
  }
  return logDriver === "json-file" ? ["--log-opt", "max-size=10m"] : [];
}

/** The docker run arguments of a computer (exported for tests). */
export function computerRunArgs(key: string, o: { libraries: { dir: string; dst: string }[]; team: string | null; quota: string[]; log?: string[] }): string[] {
  const lim = runLimitsOf(key) ?? { memory: config.desktopMemory, cpus: config.desktopCpus };
  return [
    "run", "-d", "--name", nameOf(key), "--hostname", "computer", "--init",
    // How the bot's subscription tools reach this server's tool endpoint: "socket" mode — the bots' own network, cut off
    // from this server's ports and from each other, plus the computer's own socket (see BOT_LINK_MOUNT); "network" mode
    // — on Ollobu's Docker network when it runs in a container (ENGINE_BASE_URL=http://sklubot:3000), or, for a server
    // running directly on this machine (local development), a route to the host as host.docker.internal.
    ...(config.botLink === "socket" ? ["--network", config.botsNetwork] : config.desktopNetwork ? ["--network", config.desktopNetwork] : ["--add-host", "host.docker.internal:host-gateway"]),
    // L10: --memory-swap equal to --memory: no swap on top of the memory limit ("If --memory-swap is set to the same
    // value as --memory … the container does not have access to swap", docs.docker.com/engine/containers/resource_constraints/).
    // --cpu-shares (same page): only when the processor is short, a computer comes after the server (1024, the default)
    // and the voice (512 in the Compose files), so a build in a computer does not cut a call. Computers made before keep theirs.
    "--memory", lim.memory, "--memory-swap", lim.memory, "--cpus", String(lim.cpus), "--cpu-shares", "256", "--shm-size", "1g", "--pids-limit", "2048",
    // Only the privileges a desktop, a browser and package installs need (checked one by one: Xvfb,
    // Chromium, x11vnc, apt-get, sudo, su all work with these). No device nodes, raw sockets, chroot or
    // file capabilities, and no way to gain privileges through setuid programs.
    "--cap-drop", "ALL", ...COMPUTER_CAPS.flatMap((cap) => ["--cap-add", cap]), "--security-opt", "no-new-privileges",
    // L48: the seccomp profile that lets Chromium's own sandbox start, for an image that uses it (browsersandbox.ts).
    ...sandboxRunArgs(),
    ...(config.desktopRuntime ? ["--runtime", config.desktopRuntime] : []),
    ...o.quota, ...(o.log ?? []),
    "-e", `SCREEN_RES=${config.desktopResolution}`,
    "-e", `KEYBOARD=${config.desktopKeyboard}`,
    "-v", `${volumeOf(key)}:/root`,
    ...o.libraries.flatMap((l) => libraryMount(l.dir, l.dst)),
    ...(o.team ? libraryMount(o.team, "/root/team") : []),
    ...linkMount(key),
    "--label", "sklubot=desktop", "--label", `${TEAM_LABEL}=${o.team ? "1" : "0"}`, "--label", `${SPEC_LABEL}=${specOf(key)}`, "--label", `${INSTALL_LABEL}=${installId()}`,
    ...(allocator.isShared(key) ? ["--label", "sklubot.shared=1"] : []),
    config.desktopImage,
  ];
}

/** The bots' network is there again and the stopped container tied to the lost one goes: never its volumes (no -v), never one that runs (no -f). */
async function leaveLostNetwork(key: string) {
  const problem = await ensureBotsNetwork();
  if (problem) console.error(`[computers] ${problem}`);
  const rm = await docker(["rm", nameOf(key)], { timeoutMs: 30_000 });
  if (rm.code !== 0 && !/No such container/i.test(rm.stderr)) throw new Error(`could not put the computer back on the bots' network: ${rm.stderr.trim().slice(0, 300)}`);
  dressedWith.delete(key);
  console.log(`[computers] ${nameOf(key)}: its network was gone, the computer is made again on the new one (home folder kept)`);
}

/** Makes sure the computer is on. Only a few may run at once; the least recently used idle one goes to sleep. */
async function wake(key: string, userId: string, workspace?: string): Promise<Machine> {
  const known = machines.get(key);
  await refreshImageSandbox(docker, config.desktopImage);
  await refreshImageId();
  const spec = specOf(key);
  // A computer believed on is checked with Docker at most every 120 s: one removed or stopped behind our back is started
  // again. One not checked in this server run yet, or made with other settings since, goes through the full path below.
  const settled = known?.power === "running" && known.spec === spec;
  if (settled && now() - (known.verifiedAt ?? 0) < 120_000) { known.lastUsedAt = now(); return known; }
  if (settled && !starting.has(key)) {
    if ((await powerOfKey(key)) === "running") { known.verifiedAt = now(); known.lastUsedAt = now(); return known; }
    note(key, userId, "asleep");
    dressedWith.delete(key);
  }
  let pending = starting.get(key);
  if (!pending) {
    pending = (async () => {
      await ensureLink(key);
      let power = await powerOfKey(key);
      const team = teamOfKey(key, userId);
      const labels = power === "absent" ? null : await labelsOf(key);
      if (labels) {
        const m = machines.get(key);
        // The team folder was switched on or off since this computer was made (wave 8): mounts are fixed when a container
        // is created, so an asleep computer is made again from the image — its home volume (/root: files, logins,
        // settings) and its library are kept; what was installed outside /root is not. A running computer keeps it until
        // it next starts. A computer made before this label existed counts as made without the team folder.
        const teamDiffers = power === "asleep" && (labels[TEAM_LABEL] === "1") !== !!team;
        // Made with another way to this server (older computers on Ollobu's own network, H2), another runtime, or
        // other libraries (a shared computer): made again the same way, even when on, as long as nothing runs in it.
        const specDiffers = (labels[SPEC_LABEL] ?? "") !== spec && (power === "asleep" || !(m && m.busy > 0));
        if (teamDiffers || specDiffers) {
          if (power === "running") tellStopping(key);
          const rm = await docker(["rm", "-f", nameOf(key)], { timeoutMs: 30_000 });
          if (rm.code === 0) { power = "absent"; dressedWith.delete(key); if (m) { m.filesFor = undefined; note(key, userId, "absent"); } }
        }
        // Kept as it is (made as it should be, or in use right now): it is known by what it was really made with.
        if (power !== "absent") madeWith.set(key, labels[SPEC_LABEL] ?? "");
      }
      if (power !== "running") {
        // Load fix 3: a NEW computer (no container, no home volume yet) is not made when the disk is nearly full.
        if (power === "absent" && (await docker(["volume", "inspect", "--format", "{{.Name}}", volumeOf(key)], { timeoutMs: 8000 })).code !== 0) assertDiskRoomForComputer();
        else assertDiskRoomToWake(); // an existing one goes on writing as soon as it is on
        for (const gate of wakeGates.values()) { const refused = await gate(userId); if (refused) throw refused; }
        // The account's own share first (D-23, see accountRoom), then the server's limit.
        await accountRoom(key, userId);
        // The server's limit (awake: running and not being put to sleep, plus the others already allowed to start), customers first (serverRoom).
        await serverRoom(key, userId);
      }
      if (wipedStarting.has(key)) throw new ComputerWipedError();
      if (power === "asleep") {
        const r = await docker(["start", nameOf(key)], { timeoutMs: 60_000 });
        if (r.code !== 0) {
          if (!networkGone(r.stderr)) throw new Error(`could not wake the computer: ${r.stderr.trim().slice(0, 300)}`);
          // Its network was removed while it slept: this container can never start again, even once a network of the same
          // name is back. Made again below on the network of now: its home volume (/root) and its library are kept.
          await leaveLostNetwork(key);
          note(key, userId, "absent");
          power = "absent";
        }
      }
      if (power === "absent") {
        const libraries = allocator.isShared(key)
          // A shared computer mounts the library of each bot that uses it, side by side; /root/files points at the one
          // of the bot driving it (pointFilesAt).
          ? allocator.members(key).map((botId) => ({ dir: workspaceOfBot(botId), dst: `/root/libraries/${safeId(botId)}` }))
          : [{ dir: workspace ?? workspaceOfBot(allocator.members(key)[0] ?? key), dst: "/root/files" }];
        const quota = await quotaArgs(), log = await logArgs();
        let r = await docker(computerRunArgs(key, { libraries, team, quota, log }), { timeoutMs: 120_000 });
        if (r.code !== 0 && quota.length && /storage.?opt|quota|size/i.test(r.stderr)) {
          // The driver refused the size limit after all (no pquota on the xfs mount…): never tried again.
          quotaSupport = false;
          console.log(`[computers] the storage driver refused --storage-opt size (${r.stderr.trim().slice(0, 200)}): computers are made without a disk limit.`);
          await docker(["rm", "-f", nameOf(key)], { timeoutMs: 30_000 });
          r = await docker(computerRunArgs(key, { libraries, team, quota: [], log }), { timeoutMs: 120_000 });
        }
        if (r.code !== 0 && networkGone(r.stderr)) {
          await leaveLostNetwork(key); // Docker leaves the container it could not start
          r = await docker(computerRunArgs(key, { libraries, team, quota: quotaSupport ? quota : [], log }), { timeoutMs: 120_000 });
        }
        // Wiped meanwhile: erased even when it could not start (its folders are gone): Docker leaves the container and volume it had made.
        if (wipedStarting.has(key)) { await eraseComputer(key); throw new ComputerWipedError(); }
        if (r.code !== 0) throw new Error(`could not create the computer: ${r.stderr.trim().slice(0, 300)}`);
        madeWith.set(key, spec);
        // Made without the team folder after having had it: the empty folder its mount left in the home volume goes
        // (rmdir only removes an empty one), so the bot does not mistake it for the shared folder.
        if (!team) await docker(["exec", nameOf(key), "rmdir", "/root/team"], { timeoutMs: 10_000 });
      }
      // The screen needs a moment before it accepts input.
      for (let i = 0; i < 60; i++) {
        const probe = await docker(["exec", nameOf(key), "xdotool", "getdisplaygeometry"], { timeoutMs: 5000 });
        if (probe.code === 0) {
          await startForwarder(key).catch(() => {});
          dressedWith.delete(key);
          await dress(key).catch(() => {});
          if (power !== "running") { try { woken(key, userId); } catch (err) { console.error("[woken]", err); } }
          return;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error("the computer started but its screen did not come up");
    })();
    starting.set(key, pending);
    pending.finally(() => { starting.delete(key); wipedStarting.delete(key); reserved.delete(key); accountReserved.delete(key); }).catch(() => {});
  }
  await pending;
  const m = note(key, userId, "running");
  const made = madeWith.get(key) ?? spec;
  if (m.spec !== made) { m.spec = made; m.filesFor = undefined; }
  m.lastUsedAt = now();
  m.verifiedAt = now();
  return m;
}

/**
 * A shared computer: /root/files becomes the library of the bot driving it (a link to /root/libraries/<bot>). A real
 * folder left there (made by the desktop's start script) is removed when empty, else moved aside, never deleted.
 */
const POINT_FILES = 'set -e; [ -d "/root/libraries/$1" ] || exit 3; if [ -e /root/files ] && [ ! -L /root/files ]; then rmdir /root/files 2>/dev/null || mv /root/files "/root/files-moved-$(date +%s)"; fi; ln -sfn "/root/libraries/$1" /root/files';
async function pointFilesAt(m: Machine, botId: string) {
  if (!allocator.isShared(m.key) || m.filesFor === botId) return;
  const r = await docker(["exec", nameOf(m.key), "sh", "-c", POINT_FILES, "sh", safeId(botId)], { timeoutMs: 15_000 });
  if (r.code !== 0) throw new Error(`could not open this bot's library on the shared computer: ${r.stderr.trim().slice(0, 200) || `exit ${r.code}`}`);
  m.filesFor = botId;
}

/** Wakes the bot's computer (and dresses it) and returns its container's name: for a process that outlives one call (localtools.ts). */
export async function computerReady(botId: string, userId: string, workspace: string): Promise<string> {
  return onMachine(botId, userId, workspace, async (name) => name);
}

async function onMachine<T>(botId: string, userId: string, workspace: string, fn: (name: string) => Promise<T>): Promise<T> {
  // A shared computer is taken for the call: another bot that drives it makes this wait (see the allocator).
  const lease = await allocator.acquire(botId, userId);
  try {
    const m = await wake(lease.key, userId, lease.key === botId ? workspace : undefined);
    // First use since this server started (or after a restart of the container): make sure it is dressed.
    await dress(lease.key).catch(() => {});
    m.busy++;
    try {
      await pointFilesAt(m, botId);
      return await fn(nameOf(lease.key));
    } finally { m.busy--; m.lastUsedAt = now(); }
  } finally { lease.release(); }
}

/**
 * Marks the computer busy for a whole Claude Code / Codex turn (or a side request) run in it: it is never put to sleep
 * meanwhile, and a shared computer stays this bot's until the release, so only one subscription tool runs in it at a time
 * (two would refresh the same sign-in token: "refresh token was already used"). Returns the release (call it once).
 */
export async function holdComputer(botId: string, userId: string, workspace: string): Promise<() => void> {
  const lease = await allocator.acquire(botId, userId);
  try {
    const m = await wake(lease.key, userId, lease.key === botId ? workspace : undefined);
    m.busy++;
    try { await pointFilesAt(m, botId); } catch (err) { m.busy--; throw err; }
    let released = false;
    return () => { if (released) return; released = true; m.busy = Math.max(0, m.busy - 1); m.lastUsedAt = now(); lease.release(); };
  } catch (err) { lease.release(); throw err; }
}

/** Owner PTY access: use the same allocator; never attach to a shared computer, or wake it to read old sessions. */
export async function withPersonalTerminalComputer<T>(botId: string, userId: string, workspace: string, start: boolean, fn: (name: string) => Promise<T>): Promise<T | null> {
  if (!config.shellEnabled || allocator.current(botId) !== botId || allocator.isShared(botId)) return null;
  const lease = await allocator.acquire(botId, userId);
  try {
    if (lease.key !== botId || allocator.isShared(lease.key) || stopping.has(botId)) return null;
    if (start) await wake(botId, userId, workspace);
    else if (await powerOfKey(botId) !== "running") return null;
    const m = machines.get(botId);
    if (!m || m.userId !== userId || stopping.has(botId)) return null;
    m.busy++;
    try { return await fn(nameOf(botId)); } finally { m.busy--; m.lastUsedAt = now(); }
  } finally { lease.release(); }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function x(name: string, ...args: string[]) {
  const r = await docker(["exec", name, "xdotool", ...args], { timeoutMs: 20_000 });
  if (r.code !== 0) throw new Error(`screen action failed: ${r.stderr.trim().slice(0, 200) || "no detail"}`);
  return r.stdout.toString("utf8").trim();
}

export interface LinuxShot { data: string; mediaType: "image/jpeg"; url: string; title: string; /** A line for the bot: a dialog the action opened, a tab it opened… */ notice?: string }
async function grab(name: string): Promise<Buffer> {
  const r = await docker(["exec", name, "import", "-silent", "-window", "root", "-quality", "70", "jpeg:-"], { timeoutMs: 20_000 });
  if (r.code !== 0 || r.stdout.length < 200) throw new Error(`could not capture the screen: ${r.stderr.trim().slice(0, 200)}`);
  return r.stdout;
}
async function capture(name: string): Promise<LinuxShot> {
  const title = await docker(["exec", name, "sh", "-c", "xdotool getactivewindow getwindowname 2>/dev/null || true"], { timeoutMs: 8000 });
  return { data: (await grab(name)).toString("base64"), mediaType: "image/jpeg", url: "", title: title.stdout.toString("utf8").trim() };
}

// xdotool wants X keysym names; people and models say "Enter", "ctrl", "PageDown".
const KEYSYMS: Record<string, string> = {
  enter: "Return", return: "Return", esc: "Escape", escape: "Escape", tab: "Tab", space: "space", backspace: "BackSpace", delete: "Delete",
  up: "Up", down: "Down", left: "Left", right: "Right", arrowup: "Up", arrowdown: "Down", arrowleft: "Left", arrowright: "Right",
  pageup: "Page_Up", pagedown: "Page_Down", home: "Home", end: "End", ctrl: "ctrl", control: "ctrl", alt: "alt", shift: "shift",
  cmd: "super", command: "super", meta: "super", super: "super", win: "super",
};
const keysym = (combo: string) => combo.split("+").map((part) => {
  const k = part.trim();
  return KEYSYMS[k.toLowerCase().replace(/[_\s]/g, "")] ?? (k.length === 1 ? k.toLowerCase() : k);
}).join("+");

/**
 * Types the text it reads on standard input. xdotool alone loses characters that are not on the computer's keyboard
 * ("É", "ô", "€"…; on a US keyboard also "é"): it borrows a key for each one and gives it back before the window has read the keystroke.
 * So those characters are first placed on unused keys, typed like any other, and the keys are freed afterwards.
 * A text with more distinct such characters than there are unused keys (about 19) is typed in several passes;
 * re-placing keys between passes is less dependable in Chromium (roughly one text in eight came out wrong in tests).
 */
const TYPER = String.raw`
import re, subprocess, sys, time
text = sys.stdin.buffer.read().decode("utf-8", "replace")
def run(args, data=None):
    return subprocess.run(args, input=None if data is None else data.encode("utf-8"), capture_output=True)
def send(part):
    r = run(["xdotool", "type", "--delay", "6", "--file", "-"], part)
    if r.returncode != 0:
        sys.stderr.write(r.stderr.decode("utf-8", "replace"))
        sys.exit(r.returncode)
def keymap(pairs):
    if pairs:
        run(["xmodmap"] + [a for code, sym in pairs for a in ("-e", "keycode %d = %s" % (code, sym))])
# Characters the current keyboard layout already has (US, French…): xdotool types those dependably.
known = set()
for value in re.findall(r"0x([0-9a-f]+) \(", run(["xmodmap", "-pk"]).stdout.decode("utf-8", "replace")):
    v = int(value, 16)
    if 0x20 <= v < 0x100:
        known.add(chr(v))
    elif 0x01000000 < v <= 0x0110FFFF:
        known.add(chr(v - 0x01000000))
plain = (lambda ch: ord(ch) < 32 or ch in known) if known else (lambda ch: ord(ch) < 127)
if all(plain(ch) for ch in text):
    send(text)
    sys.exit(0)
listing = run(["xmodmap", "-pke"]).stdout.decode("utf-8", "replace")
free = [int(m.group(1)) for m in re.finditer(r"^keycode\s+(\d+) =\s*$", listing, re.M)][:24]
if not free:
    send(text)
    sys.exit(0)
runs, part, seen = [], "", []
for ch in text:
    if not plain(ch) and ch not in seen:
        if len(seen) == len(free):
            runs.append((part, seen))
            part, seen = "", []
        seen.append(ch)
    part += ch
runs.append((part, seen))
try:
    for part, seen in runs:
        keymap([(free[i], "U%04X" % ord(ch)) for i, ch in enumerate(seen)])
        time.sleep(0.6)
        send(part)
        time.sleep(0.3)
finally:
    keymap([(code, "NoSymbol") for code in free])
`;

/**
 * Runs the browser helper (browser-cdp.ts) in a computer that is on, with its request on standard input: it reads and
 * acts on the bot's active tab, and never leaves a Python traceback for the model (an unreadable answer is said plainly).
 */
async function runBrowser<T = BrowserAnswer>(name: string, req: object, timeoutMs = 40_000): Promise<T> {
  const r = await docker(["exec", "-i", name, "python3", "-c", BROWSER_PY], { timeoutMs, input: JSON.stringify(req), maxBytes: 2_000_000 });
  try { return JSON.parse(r.stdout.toString("utf8")) as T; } catch { throw new Error(r.timedOut ? "the browser did not answer in time. Look at the screen (screen_view): a dialog or a busy page may be in the way." : `the browser could not be reached (exit ${r.code}). Look at the screen (screen_view).`); }
}
/** The helper's answer for a read: a dialog, a refusal or an error becomes an Error in plain words. */
function readable(a: BrowserAnswer): BrowserAnswer {
  const trouble = browserTrouble(a);
  if (trouble) throw new Error(trouble);
  return a;
}

export const linuxScreen = {
  layout: (botId: string, userId: string, ws: string, expression: string) =>
    onMachine(botId, userId, ws, (name) => runBrowser<{ error?: string }>(name, { op: "layout", expression })),
  /** L114: one screenshot per width of `url`, in a temporary tab (browser-cdp.ts op_sheet). */
  sheet: (botId: string, userId: string, ws: string, url: string, widths: number[], moments: number[] = []) =>
    onMachine(botId, userId, ws, async (name) => { const r = await runBrowser<{ error?: string; shots?: { width: number; data: string; scrollWidth?: number; at?: number }[] }>(name, { op: "sheet", url, widths, moments }, 120_000); if (r.error) throw new Error(r.error); return r.shots ?? []; }),
  view: (botId: string, userId: string, ws: string) => onMachine(botId, userId, ws, async (n) => { await pause(300); return capture(n); }),
  open: (botId: string, userId: string, ws: string, url: string, newTab = false) => onMachine(botId, userId, ws, async (n) => {
    const target = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
    if (!/^https?:/i.test(target)) throw new Error("only http and https addresses can be opened");
    // The running browser is reused (the active tab, or a new tab): never a second Chromium on the same profile.
    const a = await runBrowser(n, { op: "open", url: target, newTab }, 60_000);
    if (a.error) throw new Error(a.error);
    const s = await capture(n);
    return { ...s, url: a.url ?? "", title: a.title || s.title, notice: a.dialog ? dialogWords(a.dialog) : tabNote(a.ctx) };
  }),
  click: (botId: string, userId: string, ws: string, px: number, py: number, button: "left" | "right" | "middle" = "left", double = false) =>
    onMachine(botId, userId, ws, async (n) => {
      await x(n, "mousemove", String(Math.round(px)), String(Math.round(py)), "click", ...(double ? ["--repeat", "2", "--delay", "80"] : []), button === "right" ? "3" : button === "middle" ? "2" : "1");
      await pause(700);
      return capture(n);
    }),
  type: (botId: string, userId: string, ws: string, text: string) => onMachine(botId, userId, ws, async (n) => {
    // The text travels on standard input, so it never shows up in a process list (it may be a password).
    const r = await docker(["exec", "-i", n, "python3", "-c", TYPER], { timeoutMs: 30_000 + text.length * 40, input: text });
    if (r.code !== 0) throw new Error(`typing failed: ${r.stderr.trim().slice(0, 200) || "no detail"}`);
    await pause(300);
    return capture(n);
  }),
  key: (botId: string, userId: string, ws: string, combo: string) => onMachine(botId, userId, ws, async (n) => {
    await x(n, "key", "--", keysym(combo));
    await pause(500);
    return capture(n);
  }),
  scroll: (botId: string, userId: string, ws: string, px: number, py: number, dy: number) => onMachine(botId, userId, ws, async (n) => {
    const notches = Math.min(30, Math.max(1, Math.round(Math.abs(dy) / 120)));
    await x(n, "mousemove", String(Math.round(px)), String(Math.round(py)), "click", "--repeat", String(notches), "--delay", "20", dy < 0 ? "4" : "5");
    await pause(400);
    return capture(n);
  }),
  drag: (botId: string, userId: string, ws: string, x1: number, y1: number, x2: number, y2: number) => onMachine(botId, userId, ws, async (n) => {
    await x(n, "mousemove", String(Math.round(x1)), String(Math.round(y1)), "mousedown", "1");
    await x(n, "mousemove", String(Math.round((x1 + x2) / 2)), String(Math.round((y1 + y2) / 2)));
    await x(n, "mousemove", String(Math.round(x2)), String(Math.round(y2)), "mouseup", "1");
    await pause(400);
    return capture(n);
  }),
  read: (botId: string, userId: string, ws: string) => onMachine(botId, userId, ws, async (n) => {
    const a = readable(await runBrowser(n, { op: "read" }));
    return { url: a.url ?? "", title: a.title ?? "", text: a.text ?? "", notice: tabNote(a.ctx) };
  }),
  /** The interactive elements of the browser's front tab (wakes the computer if needed, like page_read). */
  elements: (botId: string, userId: string, ws: string, limit: number) => onMachine(botId, userId, ws, async (n) => {
    const r = await runBrowser<ElementSnapshot & BrowserAnswer>(n, { op: "snapshot", limit });
    readable(r);
    return r;
  }),
  /** Acts on one element of a snapshot; then a screenshot, like the pixel tools (`shot` null when the helper refused, or, L65, when it sent the page back in words: `after`). */
  elementAct: (botId: string, userId: string, ws: string, req: ElementRequest) => onMachine(botId, userId, ws, async (n) => {
    // The helper already waited for a page load and a quiet network (capped) after the action.
    const answer = await runBrowser<ElementAnswer>(n, req);
    if (!answer.ok || req.after) return { answer, shot: null };
    await pause(150);
    const s = await capture(n);
    return { answer, shot: answer.dialog ? { ...s, notice: dialogWords(answer.dialog) } : s };
  }),
  /** L65/L75/L81/L56: one request to the browser helper (wakes the computer like page_read); its answer as it is. */
  browserOp: <T = BrowserAnswer & ElementAnswer>(botId: string, userId: string, ws: string, req: object, timeoutMs = 40_000) =>
    onMachine(botId, userId, ws, (n) => runBrowser<T>(n, req, timeoutMs)),
  /** What an element of a snapshot is (its words, its form) if the computer is on; null otherwise. Never wakes it. */
  async elementInfo(botId: string, req: ElementRequest): Promise<ElementAnswer | null> {
    const key = allocator.current(botId);
    if (machines.get(key)?.power !== "running") return null;
    try { return await runBrowser<ElementAnswer>(nameOf(key), { ...req, action: "info" }); } catch { return null; }
  },
  /** What is under a point of the screen, read in the browser's front tab (null: computer off, no browser, nothing there). Never wakes it. */
  async targetAt(botId: string, expression: string): Promise<{ url: string; target: ClickTarget | null } | null> {
    const key = allocator.current(botId);
    if (machines.get(key)?.power !== "running") return null;
    try { const p = await runBrowser(nameOf(key), { op: "target", expression }, 20_000); return p.error || p.dialog !== undefined ? null : { url: p.url ?? "", target: (p.target as ClickTarget | null) ?? null }; } catch { return null; }
  },
  /** For the live viewer: a picture of the screen if the computer is on. Never wakes it. (A shared computer shows whoever drives it.) */
  async peek(botId: string): Promise<Buffer | null> {
    const key = allocator.current(botId);
    if (machines.get(key)?.power !== "running") return null;
    try { return await grab(nameOf(key)); } catch { return null; }
  },
  isOpen: (botId: string) => machines.get(allocator.current(botId))?.power === "running",
  /** The bot's browser tabs (browser_tabs). */
  tabs: (botId: string, userId: string, ws: string) => onMachine(botId, userId, ws, async (n) => readable(await runBrowser(n, { op: "tabs" }))),
  /** Brings one tab to the front (it becomes the active tab), or closes one; then a screenshot. */
  tab: (botId: string, userId: string, ws: string, action: "switch" | "close", tab: string) => onMachine(botId, userId, ws, async (n) => {
    const a = readable(await runBrowser(n, { op: action === "switch" ? "tab_switch" : "tab_close", tab }));
    await pause(250);
    return { answer: a, shot: await capture(n) };
  }),
  /** DS-Bot item 10 (browser-downloads.ts): the downloads held until approved (null: the computer is off). Never wakes it. */
  async heldDownloads(botId: string): Promise<HeldDownload[] | null> {
    const key = allocator.current(botId);
    if (machines.get(key)?.power !== "running") return null;
    try { const a = await runBrowser<{ downloads?: HeldDownload[]; error?: string }>(nameOf(key), { op: "downloads" }, 20_000); return a.downloads ?? null; } catch { return null; }
  },
  /** Saves an approved held download into files/downloads, or deletes it. */
  downloadAct: (botId: string, userId: string, ws: string, action: "release" | "discard", id: string) =>
    onMachine(botId, userId, ws, (n) => runBrowser<{ ok?: boolean; error?: string; path?: string; size?: number; name?: string }>(n, { op: "download", action, id }, 30_000)),
  /** The dialog the active tab shows, if the computer is on (null: none, or it cannot be told). Never wakes it. */
  async dialogInfo(botId: string): Promise<BrowserAnswer | null> {
    const key = allocator.current(botId);
    if (machines.get(key)?.power !== "running") return null;
    try { return await runBrowser(nameOf(key), { op: "dialog_info" }, 20_000); } catch { return null; }
  },
  /** Answers the active tab's dialog, only if it is still the one that was approved (`expect`); then a screenshot. */
  dialogAnswer: (botId: string, userId: string, ws: string, accept: boolean, text: string | undefined, expect: { type: string; message: string } | null) => onMachine(botId, userId, ws, async (n) => {
    const a = await runBrowser(n, { op: "dialog_answer", accept, text, expect });
    if (!a.ok) return { answer: a, shot: null };
    await pause(150);
    const s = await capture(n);
    return { answer: a, shot: a.dialog ? { ...s, notice: dialogWords(a.dialog) } : s };
  }),
  /** Types a secret into the focused field of the active tab, after checking that tab's site down to the field (browser-cdp.ts). */
  secretType: (botId: string, userId: string, ws: string, text: string, host: string, field: string) => onMachine(botId, userId, ws, async (n) => {
    const a = await runBrowser(n, { op: "secret_type", text, host, field });
    return { answer: a, shot: a.ok ? await capture(n) : null };
  }),
  /** A pixel click bound to what was approved: checked on the active tab right before xdotool clicks (browser-cdp.ts). */
  guardedClick: (botId: string, userId: string, ws: string, c: GuardedClick) => onMachine(botId, userId, ws, async (n) => {
    const a = await runBrowser(n, { op: "click", ...c });
    if (!a.ok) return { answer: a, shot: null };
    await pause(150);
    const s = await capture(n);
    return { answer: a, shot: a.dialog ? { ...s, notice: dialogWords(a.dialog) } : s };
  }),
  /** Types with the keyboard after checking the active tab's site (card fields inside a payment provider's frame). */
  guardedKeys: (botId: string, userId: string, ws: string, text: string, host: string) => onMachine(botId, userId, ws, async (n) => {
    const a = await runBrowser(n, { op: "keys", text, host, typer: TYPER }, 30_000 + text.length * 40);
    return { answer: a };
  }),
  /** A smaller picture of the screen for a demonstration recording (960 px wide). Never wakes the computer. */
  async frame(botId: string): Promise<Buffer | null> {
    const key = allocator.current(botId);
    if (machines.get(key)?.power !== "running") return null;
    const r = await docker(["exec", nameOf(key), "import", "-silent", "-window", "root", "-resize", "960x", "-quality", "60", "jpeg:-"], { timeoutMs: 20_000 });
    return r.code === 0 && r.stdout.length > 200 ? r.stdout : null;
  },
  /** The window in front and, when it is the browser, its page address and title (the page's text is not kept). Never wakes the computer. */
  async where(botId: string): Promise<{ title: string; url: string }> {
    const key = allocator.current(botId);
    if (machines.get(key)?.power !== "running") return { title: "", url: "" };
    const name = nameOf(key);
    const win = await docker(["exec", name, "sh", "-c", "xdotool getactivewindow getwindowname 2>/dev/null || true"], { timeoutMs: 8000 });
    const title = win.stdout.toString("utf8").trim();
    if (!/chrom/i.test(title)) return { title, url: "" };
    try { const p = await runBrowser(name, { op: "where" }, 20_000); return { title: p.title || title, url: p.url ?? "" }; } catch { return { title, url: "" }; }
  },
  /**
   * The bot was renamed, relabelled or got a new shape or colour (U-005): a computer that is on is dressed again now;
   * an asleep one will be on its next wake; a bot without a computer gets nothing. A shared computer keeps its own look.
   */
  async redress(botId: string) {
    if (allocator.isShared(allocator.current(botId))) return;
    const m = machines.get(botId);
    if (!m || m.power === "absent") return;
    if (m.power !== "running") { dressedWith.delete(botId); return; }
    await ensureDressed(botId);
  },
  /**
   * The screen check before a turn (B-2): the computer is on (checked with Docker at most every 120 s), its look is
   * applied (once per server run), and the bot's browser answers on its debugging port within 1.5 s — otherwise the
   * browser is (re)started on the bot's profile and home page.
   */
  ready: (botId: string, userId: string, ws: string) => onMachine(botId, userId, ws, async (name) => {
    const probe = await docker(["exec", name, "curl", "-fsS", "-m", "1.5", "-o", "/dev/null", "http://127.0.0.1:9222/json/version"], { timeoutMs: 8000 });
    if (probe.code === 0) return;
    const r = await docker(["exec", "-d", name, "/opt/sklubot/open-browser.sh"], { timeoutMs: 20_000 });
    if (r.code !== 0) throw new Error(`could not start the browser: ${r.stderr.trim().slice(0, 200)}`);
  }),
  /** Whether the bot's browser answers on its debugging port right now (1.5 s at most). Never wakes the computer. */
  async browserAnswers(botId: string): Promise<boolean> {
    const key = allocator.current(botId);
    if (machines.get(key)?.power !== "running") return false;
    const probe = await docker(["exec", nameOf(key), "curl", "-fsS", "-m", "1.5", "-o", "/dev/null", "http://127.0.0.1:9222/json/version"], { timeoutMs: 8000 });
    return probe.code === 0;
  },
  /** Closes every window except the desktop's own, keeps logins, reopens the browser on the home page. */
  tidy: (botId: string, userId: string, ws: string) => onMachine(botId, userId, ws, async (n) => {
    const r = await docker(["exec", n, "/opt/sklubot/tidy.sh"], { timeoutMs: 30_000 });
    if (r.code !== 0) throw new Error(`could not tidy the screen: ${r.stderr.trim().slice(0, 200)}`);
    await ensureDressed(allocator.current(botId), true);
  }),
  /** Counts as use, so the idle sweep leaves the computer awake. */
  touch: (botId: string) => { const m = machines.get(allocator.current(botId)); if (m) m.lastUsedAt = now(); },
  /**
   * Marks the computer busy for work that runs in it outside onMachine: it is never put to sleep meanwhile, neither to
   * make room for another nor by the idle sweep. Returns the release (call it once). See holdComputer for a whole turn.
   */
  hold: (botId: string): (() => void) => holdMachine(botId),
  wake: (botId: string, userId: string, ws: string) => onMachine(botId, userId, ws, async () => {}),
  /** Puts the bot's computer to sleep. A shared computer another bot is using right now is left on. */
  async sleep(botId: string) {
    const key = allocator.current(botId);
    if (allocator.isShared(key) && (machines.get(key)?.busy ?? 0) > 0) throw new SharedComputerInUseError();
    await sleepMachine(key);
  },
  /** Puts a computer to sleep by its key (shared computers' list, the disk watchdog). */
  sleepKey: (key: string) => sleepMachine(key),
  /**
   * Wipes the bot's own computer: the container and its home volume are deleted; a fresh one is made on next use. A bot
   * that uses a shared computer only wipes its own one (kept from before, if any): the shared one is wiped from its list.
   */
  destroy: (botId: string) => destroyKey(botId),
  destroyKey: (key: string) => destroyKey(key),
};

export class SharedComputerInUseError extends Error {
  constructor() { super("This shared computer is being used by another bot right now. Try again when it has finished."); this.name = "SharedComputerInUseError"; }
}

/** Computers wiped while their start was still under way (waiting for room, or being made): that start gives up. */
const wipedStarting = new Set<string>();
class ComputerWipedError extends Error {
  constructor() { super("This computer was wiped while it was starting. Try again: a fresh one is made."); this.name = "ComputerWipedError"; }
}

/** Told once a computer's home volume is deleted (computerdisk.ts: it takes no room any more). */
let erased: (key: string) => void = () => {};
export const onComputerErased = (fn: typeof erased) => { erased = fn; };
/** Deletes a computer's container and home volume. */
async function eraseComputer(key: string) {
  await docker(["rm", "-f", checkName(key), nameOf(key)], { timeoutMs: 30_000 }); // a measure under way would keep the volume in use
  const gone = await docker(["volume", "rm", "-f", volumeOf(key)], { timeoutMs: 30_000 });
  // Said in the server's log, so that a home volume Docker did not delete can still be found and removed by hand.
  if (gone.code !== 0) console.error(`[computers] the volume ${volumeOf(key)} was not deleted: ${gone.stderr.trim().slice(0, 200) || "no answer from Docker"}`);
  else erased(key);
}

async function destroyKey(key: string) {
  const m = machines.get(key);
  if (allocator.isShared(key) && (m?.busy ?? 0) > 0) throw new SharedComputerInUseError();
  // A start under way would otherwise make the computer again behind this, for a bot or an account that may be gone.
  if (starting.has(key)) wipedStarting.add(key);
  tellStopping(key);
  await eraseComputer(key);
  machines.delete(key);
  powerSeen.delete(key);
  dressedWith.delete(key);
  if (m) changed(m.userId);
}

export async function linuxShell(botId: string, userId: string, ws: string, command: string, timeoutSec: number, signal?: AbortSignal) {
  return onMachine(botId, userId, ws, async (n) => {
    const r = await docker(["exec", "-w", "/root", n, "timeout", "-k", "5", String(timeoutSec), "bash", "-lc", command], { timeoutMs: (timeoutSec + 15) * 1000, signal, maxBytes: 200_000 });
    const output = (r.stdout.toString("utf8") + (r.stderr ? (r.stdout.length ? "\n" : "") + r.stderr : "")).slice(-20_000);
    return { code: r.code, output, timedOut: r.timedOut || r.code === 124 };
  });
}

/**
 * Runs one program on the bot's computer with an argument array (wave 7): nothing goes through a shell, so text the
 * user or a model chose (a search query, an address) is passed as one argument and never interpreted. `env`: extra
 * variables for that program only.
 */
export async function linuxExec(botId: string, userId: string, ws: string, argv: string[], timeoutSec: number, opts: { signal?: AbortSignal; env?: Record<string, string>; maxBytes?: number; input?: string; binary?: boolean; output?: OutputSink } = {}) {
  return onMachine(botId, userId, ws, async (n) => {
    const env = Object.entries(opts.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
    const stdin = opts.input === undefined ? [] : ["-i"];
    const r = await docker(["exec", ...stdin, "-w", "/root", ...env, n, "timeout", "-k", "5", String(timeoutSec), ...argv], { timeoutMs: (timeoutSec + 15) * 1000, signal: opts.signal, maxBytes: opts.maxBytes ?? 4_000_000, input: opts.input, output: opts.output });
    return { code: r.code, stdout: opts.binary ? "" : r.stdout.toString("utf8"), raw: r.stdout, stderr: r.stderr, timedOut: r.timedOut || r.code === 124 };
  });
}

/** Writes a small file on the bot's computer (its content travels on standard input, never in a process list). */
export async function writeComputerFile(botId: string, userId: string, ws: string, file: string, content: string, mode = "600") {
  return onMachine(botId, userId, ws, async (n) => {
    const r = await docker(["exec", "-i", n, "sh", "-c", 'umask 077; mkdir -p "$(dirname "$1")" && cat > "$1" && chmod "$2" "$1"', "sh", file, mode], { timeoutMs: 20_000, input: content });
    if (r.code !== 0) throw new Error(`could not write ${file}: ${r.stderr.trim().slice(0, 200)}`);
  });
}

/**
 * Runs a short sh script against a bot's own disk without waking its computer (disk.ts): inside the computer when it is
 * on; otherwise in a throwaway container of the desktop image with only the bot's home volume and library mounted (no
 * network, the computer's reduced privileges). `args` are passed as positional arguments ("$@"), never through the
 * script's text. Null when the bot has no computer (no home volume) yet.
 */
export async function diskScript(botId: string, workspace: string, script: string, args: string[] = [], timeoutMs = 120_000): Promise<Exec | null> {
  const key = allocator.current(botId);
  if ((await powerOfKey(key)) === "running") return docker(["exec", nameOf(key), "sh", "-c", script, "sh", ...args], { timeoutMs, maxBytes: 2_000_000 });
  const vol = await docker(["volume", "inspect", "--format", "{{.Name}}", volumeOf(key)], { timeoutMs: 8000 });
  if (vol.code !== 0) return null;
  return diskBox(["-v", `${volumeOf(key)}:/root`, ...libraryMount(workspace)], "sh", ["-c", script, "sh", ...args], timeoutMs);
}
/** The container that measures a computer's home volume (computerdisk.ts): named, so that a wipe can end it. */
export const checkName = (key: string) => `${computerPrefix}-check-${safeId(key)}`;
/** One program of the desktop image in a throwaway container that only sees `mounts` (no network, a computer's reduced privileges). */
export const diskBoxArgs = (mounts: string[], entrypoint: string, args: string[]): string[] => [
  "run", "--rm", "--network", "none", "--memory", "256m", "--pids-limit", "256",
  ...(config.computerNamespace ? ["--memory-swap", "256m", "--cpus", "1", ...(!mounts.includes("--name") ? ["--name", checkName(randomUUID())] : []), "--label", `${INSTALL_LABEL}=${installId()}`] : []),
  "--cap-drop", "ALL", ...COMPUTER_CAPS.flatMap((cap) => ["--cap-add", cap]), "--security-opt", "no-new-privileges",
  ...mounts, "--label", "sklubot=disk-check", "--entrypoint", entrypoint, config.desktopImage, ...args,
];
export const diskBox = (mounts: string[], entrypoint: string, args: string[], timeoutMs = 120_000): Promise<Exec> => docker(diskBoxArgs(mounts, entrypoint, args), { timeoutMs, maxBytes: 2_000_000 });

/** See linuxScreen.hold. A computer not known yet (never woken by this server) has nothing to hold. */
export function holdMachine(botId: string): () => void {
  const m = machines.get(allocator.current(botId));
  if (!m) return () => {};
  m.busy++;
  let released = false;
  return () => { if (released) return; released = true; m.busy = Math.max(0, m.busy - 1); m.lastUsedAt = now(); };
}

/** The computers of an account (their own ones and its shared ones), as this server knows them. */
export const linuxMachines = (userId: string) => [...machines.values()].filter((m) => m.userId === userId);
/** Every computer this server knows of (freecomputers.ts looks for its own). */
export const allMachines = () => [...machines.values()];
/** One computer by its key (shared computers' list). */
export const machineInfo = (key: string) => machines.get(key) ?? null;

/**
 * After a restart, find the computers that already exist so the app shows them correctly. `owners`: each computer's key
 * (a bot's id, or a shared computer's id) and its account. Their sockets are opened again (H2): a running computer's
 * forwarder reconnects by itself. Each is checked against what it should be on its first use (see wake). False when Docker
 * did not give the list.
 */
export async function adoptMachines(owners: Map<string, string>): Promise<boolean> {
  const r = await docker(["ps", "-a", "--no-trunc", "--filter", "label=sklubot=desktop", "--format", `{{.Names}}\t{{.State}}\t${OWNER_COLUMNS}`], { timeoutMs: 10_000 });
  const byName = new Map([...owners.keys()].map((key) => [nameOf(key), key]));
  for (const line of r.stdout.toString("utf8").split("\n")) {
    const [name, state, label, mounts] = line.split("\t");
    const key = byName.get(name);
    if (!key || ownerOf(label, mounts) === "elsewhere") continue; // a copy of another installation's database knows its bots too
    note(key, owners.get(key)!, state === "running" ? "running" : "asleep");
    if (state === "running") await ensureLink(key).catch((err) => console.error(`[bot link ${key}]`, (err as Error).message));
  }
  if (r.code !== 0) return false;
  return adopted = true; // load fix 4: from now on, a computer this server does not know does not exist
}

export function sweepIdleMachines() {
  const cutoff = now() - config.desktopIdleMin * 60_000;
  for (const m of machines.values()) if (m.power === "running" && m.busy === 0 && m.lastUsedAt < cutoff) void sleepMachine(m.key);
}

// ── M2: the disk watchdog ────────────────────────────────────────────────────
/**
 * When the disk that holds this server's data runs low (under DISK_FREE_MIN_MB), the awake computer that has written the
 * most to its own disk layer (`docker ps --size`: the container's writable layer) and is not busy is put to sleep, so it
 * stops growing; `notify` tells its account. A busy computer is never stopped. Returns what it did, for the log and tests.
 */
export function parseDockerSize(text: string): number {
  const m = /^\s*([\d.]+)\s*([kKMGT]?)i?B/.exec(text);
  if (!m) return 0;
  const mult: Record<string, number> = { "": 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
  return Number(m[1]) * (mult[m[2]] ?? 1);
}
/**
 * Load fix 3: with the disk low and no idle computer left to put to sleep, the disk watchdog removes the stopped
 * CONTAINER of computers asleep for at least `days` days, oldest first, at most `max` per check. Never their home volume
 * (/root: files, logins, settings) nor their library: the computer is made again from the image the next time it is
 * used (what was installed outside /root is not kept, as when its settings change). Shared or busy computers are left.
 */
export async function pruneLongAsleep(days: number, max = 3): Promise<{ key: string; userId: string }[]> {
  if (!days) return [];
  const asleep = [...machines.values()].filter((m) => m.power === "asleep" && m.busy === 0 && !allocator.isShared(m.key) && !stopping.has(m.key) && !starting.has(m.key));
  const aged: { m: Machine; at: number }[] = [];
  for (const m of asleep) {
    const r = await docker(["inspect", "--format", "{{.State.Running}}\t{{.State.FinishedAt}}", nameOf(m.key)], { timeoutMs: 8000 });
    const [running, finished] = r.stdout.toString().trim().split("\t");
    const at = Date.parse(finished ?? "");
    if (r.code === 0 && running === "false" && Number.isFinite(at) && at > 0 && now() - at >= days * 86400_000) aged.push({ m, at });
  }
  const out: { key: string; userId: string }[] = [];
  for (const { m } of aged.sort((a, b) => a.at - b.at).slice(0, max)) {
    if (m.busy > 0 || !(await dropContainer(m.key))) continue;
    out.push({ key: m.key, userId: m.userId });
  }
  return out;
}
/** Removes a stopped computer's container; its home volume and library stay, and it is made again from the image on its next use. */
export async function dropContainer(key: string): Promise<boolean> {
  const m = machines.get(key);
  if (!m || starting.has(key)) return false;
  const rm = await docker(["rm", nameOf(key)], { timeoutMs: 30_000 }); // no -f, no -v: a running one is refused, volumes stay
  if (rm.code !== 0) return false;
  dressedWith.delete(key);
  note(key, m.userId, "absent");
  return true;
}

export async function sleepBiggestIdle(): Promise<{ key: string; userId: string; bytes: number } | null> {
  const r = await docker(["ps", "--size", "--filter", "label=sklubot=desktop", "--format", "{{.Names}}\t{{.Size}}"], { timeoutMs: 60_000 });
  if (r.code !== 0) return null;
  const byName = new Map([...machines.values()].map((m) => [nameOf(m.key), m]));
  const candidates = r.stdout.toString("utf8").split("\n").map((line) => line.split("\t")).flatMap(([name, size]) => {
    const m = byName.get(name);
    return m && m.power === "running" && m.busy === 0 && !stopping.has(m.key) ? [{ m, bytes: parseDockerSize(size ?? "") }] : [];
  }).sort((a, b) => b.bytes - a.bytes);
  const pick = candidates[0];
  if (!pick) return null;
  await sleepMachine(pick.m.key);
  return { key: pick.m.key, userId: pick.m.userId, bytes: pick.bytes };
}
