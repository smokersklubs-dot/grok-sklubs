import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import { config } from "./config.js";
import { ConvError } from "./convs.js";
import { q } from "./db.js";
import { sealValue, unsealValue } from "./datakey.js";
import { programAvailable } from "./programs.js";
import { audit, bots, clip, newId, now, type BotRecord, type UserRecord } from "./store.js";

/**
 * Ordinateurs SSH (« Rune ssh plugin » — idée seulement, notre code) : le propriétaire branche SA machine
 * (hôte, port, utilisateur, clé privée) comme ordinateur supplémentaire de son bot. La clé privée est scellée
 * dans le coffre natif (datakey.ts, anneau DATA_KEYS) au repos, jamais renvoyée par l'API, écrite dans un
 * fichier temporaire 0600 seulement le temps d'une connexion argv fermée (execFile "ssh", aucun shell sur ce
 * serveur), puis supprimée. L'hôte est vérifié au premier contact (accept-new) et épinglé ensuite dans un
 * known_hosts par cible (StrictHostKeyChecking=yes) : un changement de clé d'hôte fait échouer la connexion.
 * Le bot agit dessus par l'outil ssh_exec (tools-sshexec.ts), borné en durée et en sortie, comme le shell.
 * Sans le programme ssh sur le serveur (l'image hébergée ne l'a pas), la fonction n'est pas proposée et aucune clé
 * n'est acceptée ; les machines déjà enregistrées restent visibles et se retirent.
 */
export const sshAvailable = () => programAvailable("ssh");
const SSH_OFF = "SSH computers are not available on this server. You can still remove the ones already saved.";
q.run(`CREATE TABLE IF NOT EXISTS bot_ssh_targets (
  id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
  label TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL, ssh_user TEXT NOT NULL,
  key_sealed TEXT NOT NULL, created_at INTEGER NOT NULL, last_ok_at INTEGER
)`);
q.run(`CREATE INDEX IF NOT EXISTS bot_ssh_targets_bot ON bot_ssh_targets (bot_id, created_at)`);

export const SSH_LIMIT = 10;
export interface SshTargetView { id: string; label: string; host: string; port: number; user: string; createdAt: number; lastOkAt: number | null }
interface Row { id: string; bot_id: string; user_id: string; label: string; host: string; port: number; ssh_user: string; key_sealed: string; created_at: number; last_ok_at: number | null }
const view = (r: Row): SshTargetView => ({ id: r.id, label: r.label, host: r.host, port: r.port, user: r.ssh_user, createdAt: r.created_at, lastOkAt: r.last_ok_at });

const HOST_RE = /^[A-Za-z0-9._-]{1,253}$/;
const USER_RE = /^[A-Za-z0-9._-]{1,64}$/;
const PEM_RE = /^-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*-----END [A-Z0-9 ]*PRIVATE KEY-----\s*$/;

export interface SshInput { label?: unknown; host?: unknown; port?: unknown; user?: unknown; privateKey?: unknown }
const str = (v: unknown, max: number) => clip(String(typeof v === "string" ? v : "").trim(), max);

export function addSshTarget(user: UserRecord, bot: BotRecord, input: SshInput): SshTargetView {
  if (bot.kind !== "agent") throw new ConvError(400, "An SSH computer belongs to a bot, not a group chat.");
  if (bot.userId !== user.id) throw new ConvError(404, "That bot does not exist.");
  if (!sshAvailable()) throw new ConvError(409, SSH_OFF);
  const count = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_ssh_targets WHERE bot_id = ?", bot.id)?.n ?? 0;
  if (count >= SSH_LIMIT) throw new ConvError(400, `This bot already has ${SSH_LIMIT} SSH computers: remove one first.`);
  const label = str(input.label, 80) || "SSH";
  const host = str(input.host, 253);
  if (!HOST_RE.test(host) || host.startsWith("-")) throw new ConvError(400, "Give a valid host name or IP address.");
  const port = Math.floor(Number(input.port) || 22);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConvError(400, "Give a port between 1 and 65535.");
  const sshUser = str(input.user, 64);
  if (!USER_RE.test(sshUser) || sshUser.startsWith("-")) throw new ConvError(400, "Give the SSH user name on that machine.");
  const key = String(typeof input.privateKey === "string" ? input.privateKey : "").trim();
  if (!PEM_RE.test(key)) throw new ConvError(400, "Paste the computer's private key (the -----BEGIN … PRIVATE KEY----- block). Password sign-in is not supported.");
  const row: Row = { id: newId("ssh"), bot_id: bot.id, user_id: user.id, label, host, port, ssh_user: sshUser, key_sealed: sealValue(key), created_at: now(), last_ok_at: null };
  q.run("INSERT INTO bot_ssh_targets (id, bot_id, user_id, label, host, port, ssh_user, key_sealed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    row.id, row.bot_id, row.user_id, row.label, row.host, row.port, row.ssh_user, row.key_sealed, row.created_at);
  audit(bot.userId, "system", `${bot.name}: SSH computer ${label} (${sshUser}@${host}:${port}) added`, bot.id);
  return view(row);
}

export function listSshTargets(bot: BotRecord): SshTargetView[] {
  return q.all<Row>("SELECT * FROM bot_ssh_targets WHERE bot_id = ? ORDER BY created_at", bot.id).map(view);
}

const ownedRow = (bot: BotRecord, id: string): Row => {
  const r = q.get<Row>("SELECT * FROM bot_ssh_targets WHERE id = ? AND bot_id = ?", id, bot.id);
  if (!r) throw new ConvError(404, "That SSH computer does not exist.");
  return r;
};

export function removeSshTarget(bot: BotRecord, id: string): boolean {
  const r = ownedRow(bot, id);
  const out = q.run("DELETE FROM bot_ssh_targets WHERE id = ?", r.id).changes > 0;
  if (out) {
    audit(bot.userId, "system", `${bot.name}: SSH computer ${r.label} removed`, bot.id);
    rmSync(path.join(config.dataDir, "ssh-known", `${r.id}.known_hosts`), { force: true });
  }
  return out;
}

/** The row the bot may act on: its own bot's target, by id or exact label. */
export function sshTargetFor(bot: BotRecord, ref: unknown): Row {
  const wanted = str(ref, 80);
  if (!wanted) throw new ConvError(400, "Name the SSH computer (its id or label).");
  const rows = q.all<Row>("SELECT * FROM bot_ssh_targets WHERE bot_id = ? ORDER BY created_at", bot.id);
  const hit = rows.find((r) => r.id === wanted) ?? rows.filter((r) => r.label === wanted)[0];
  if (!hit) throw new ConvError(404, "That SSH computer does not exist for this bot.");
  return hit;
}

export interface SshRunResult { ok: boolean; stdout: string; stderr: string; code: number | null; ms: number }

/** Runs one command on the target through a closed argv `ssh` call. The key material touches disk only here. */
export async function runSsh(row: Row, command: string, timeoutSec = 60): Promise<SshRunResult> {
  if (!sshAvailable()) throw new ConvError(409, SSH_OFF);
  const key = unsealValue(row.key_sealed);
  if (!key) throw new ConvError(409, "This SSH computer's key can no longer be opened on the server: remove it and add it again.");
  const timeoutMs = Math.min(120_000, Math.max(5_000, Math.floor(timeoutSec * 1000) || 60_000));
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-ssh-"));
  const started = Date.now();
  try {
    const keyFile = path.join(dir, "key");
    writeFileSync(keyFile, key.endsWith("\n") ? key : `${key}\n`, { mode: 0o600 });
    if (process.platform === "win32") {
      // Windows ignores POSIX modes: OpenSSH demands an ACL only the owner can read (found by the real-machine
      // qualification: "Bad permissions … UNPROTECTED PRIVATE KEY FILE"). Restrict the file to this user only.
      const who = userInfo().username;
      await new Promise<void>((resolve) => execFile("icacls", [keyFile, "/inheritance:r", "/grant:r", `${who}:R`], { windowsHide: true }, () => resolve()));
    }
    const knownDir = path.join(config.dataDir, "ssh-known");
    mkdirSync(knownDir, { recursive: true, mode: 0o700 });
    const knownHosts = path.join(knownDir, `${row.id}.known_hosts`);
    const pinned = existsSync(knownHosts);
    const args = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", `UserKnownHostsFile=${knownHosts}`,
      "-o", pinned ? "StrictHostKeyChecking=yes" : "StrictHostKeyChecking=accept-new",
      "-p", String(row.port), "-i", keyFile, "-o", "IdentitiesOnly=yes", `${row.ssh_user}@${row.host}`, command];
    return await new Promise<SshRunResult>((resolve) => {
      execFile("ssh", args, { timeout: timeoutMs, maxBuffer: 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
        const code = err && typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : err ? null : 0;
        resolve({ ok: !err, stdout: clip(String(stdout ?? ""), 20_000), stderr: clip(String(stderr ?? ""), 4_000), code, ms: Date.now() - started });
      });
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Connects and runs a harmless probe; stamps last_ok_at on success. */
export async function testSshTarget(bot: BotRecord, id: string): Promise<{ ok: boolean; detail: string }> {
  const row = ownedRow(bot, id);
  const r = await runSsh(row, "true", 20);
  if (r.ok) {
    q.run("UPDATE bot_ssh_targets SET last_ok_at = ? WHERE id = ?", now(), row.id);
    return { ok: true, detail: `Connected to ${row.ssh_user}@${row.host} (${r.ms} ms).` };
  }
  const why = r.stderr.includes("Host key verification failed") ? "The host key changed since it was pinned: connection refused. Remove and re-add the target if this machine was rebuilt."
    : r.stderr.includes("Permission denied") ? "The server refused the key (check the user name and that this key is authorized on the machine)."
    : clip(r.stderr.split("\n").filter(Boolean).pop() ?? "connection failed", 300);
  return { ok: false, detail: why };
}

export const _sshBot = (botId: string) => bots.byId(botId);
