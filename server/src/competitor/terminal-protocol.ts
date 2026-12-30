import { randomUUID } from "node:crypto";

export const TERMINAL_LIMIT = 4;
export const TERMINAL_LIFETIME_SECONDS = 3600;
function boundedInteger(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw || !/^[0-9]+$/.test(raw)) return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : fallback;
}
export function terminalPolicy(env: Record<string, string | undefined> = process.env) {
  return { limit: boundedInteger(env.SKLUBOT_TERMINAL_LIMIT, TERMINAL_LIMIT, 1, 16), lifetimeSeconds: boundedInteger(env.SKLUBOT_TERMINAL_LIFETIME_SECONDS, TERMINAL_LIFETIME_SECONDS, 60, 86400) };
}
const prefix = ["tmux", "-L", "sklubot-owner-pty", "-f", "/dev/null"];
const idPattern = /^pty-[a-f0-9]{32}$/;
const keys = new Set(["Enter", "C-c", "C-d", "BSpace", "Tab", "Up", "Down", "Left", "Right", "Escape"]);
export const terminalId = () => "pty-" + randomUUID().replace(/-/g, "");
export const validTerminalId = (id: string) => idPattern.test(id);
export function terminalInput(value: unknown): { text: string } | { key: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  if (Object.keys(o).length !== 1) return null;
  if (typeof o.key === "string" && keys.has(o.key)) return { key: o.key };
  if (typeof o.text === "string" && o.text.length > 0 && Buffer.byteLength(o.text) <= 4096 && !/[\x00-\x1f\x7f-\x9f]/.test(o.text)) return { text: o.text };
  return null;
}
import { sshCommand, type SshProfile } from "./ssh-profile.js";
const launchers = {"claude-code":"claude",codex:"codex",opencode:"opencode"} as const;
export type TerminalLauncher = keyof typeof launchers;
export function terminalLauncher(value:unknown):TerminalLauncher|null {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 1) return null;
  const name=(value as Record<string,unknown>).launcher;
  return typeof name==="string" && Object.hasOwn(launchers,name) ? name as TerminalLauncher : null;
}
export function launcherBinary(launcher:TerminalLauncher):string {
  if(!Object.hasOwn(launchers,launcher))throw Error("Invalid terminal launcher");
  return launchers[launcher];
}
export const launcherProbe = (launcher:TerminalLauncher) => ["sh","-c",'command -v "$1" >/dev/null 2>&1',"sh",launcherBinary(launcher)];

export function terminalArgs(op: "list" | "create" | "capture" | "close" | "key", id = "", key = "", profile?: SshProfile, lifetimeSeconds = TERMINAL_LIFETIME_SECONDS, launcher?: TerminalLauncher): string[] {
  if (op === "list") return [...prefix, "list-sessions", "-F", "#{session_name}"];
  if (!validTerminalId(id)) throw Error("Invalid terminal id");
  if (op === "create" && (!Number.isSafeInteger(lifetimeSeconds) || lifetimeSeconds < 60 || lifetimeSeconds > 86400)) throw Error("Invalid terminal lifetime");
  if (op === "create" && launcher && profile) throw Error("SSH and local CLI are mutually exclusive");
  if (op === "create") return [...prefix, "new-session", "-d", "-s", id, "-x", "100", "-y", "28", "-c", "/root/files",
    profile ? sshCommand(profile, lifetimeSeconds) : `exec env HISTFILE=/dev/null timeout --foreground -k 5s ${lifetimeSeconds}s bash --noprofile --norc -i${launcher ? " -c "+ "'"+launcherBinary(launcher)+"; exec bash --noprofile --norc -i'" : ""}`];
  if (op === "capture") return [...prefix, "capture-pane", "-p", "-e", "-J", "-S", "-200", "-t", id + ":0.0"];
  if (op === "close") return [...prefix, "kill-session", "-t", "=" + id];
  if (!keys.has(key)) throw Error("Invalid terminal key");
  return [...prefix, "send-keys", "-t", id + ":0.0", key];
}
export function bufferArgs(op: "load" | "paste" | "delete", id: string, buffer: string): string[] {
  if (!validTerminalId(id) || !/^buf-[a-f0-9]{32}$/.test(buffer)) throw Error("Invalid terminal buffer");
  if (op === "load") return [...prefix, "load-buffer", "-b", buffer, "-"];
  if (op === "paste") return [...prefix, "paste-buffer", "-d", "-p", "-b", buffer, "-t", id + ":0.0"];
  return [...prefix, "delete-buffer", "-b", buffer];
}
export const terminalSessions = (text: string) => [...new Set(text.split(/\r?\n/).map(x => x.trim()).filter(validTerminalId))];
export const cleanTerminalOutput = (text: string) => text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").slice(-48_000);
