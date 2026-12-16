import { runShell } from "./computer.js";
import type { BotRecord } from "./store.js";

/**
 * Capability seam (inspired by DeepSeek Harness's execution worlds, integrated natively):
 * one small interface for "run something where the bot lives". The default world is the bot's
 * own Linux computer (computer.ts runShell: inside its container, or on the host only when
 * SHELL_ENABLED=1). A remote sandbox provider can implement the same seam later without
 * changing the tools that consume it (code lookup today, terminal/LSP providers tomorrow).
 */
export interface ExecResult {
  code: number | null;
  output: string;
  timedOut: boolean;
}

export interface ExecutionWorld {
  exec(bot: BotRecord, command: string, timeoutSec: number, signal?: AbortSignal): Promise<ExecResult>;
}

/** The bot's own computer: every command runs there (or on the host only when explicitly enabled). */
export const botComputerWorld: ExecutionWorld = {
  exec: (bot, command, timeoutSec, signal) => runShell(bot.id, bot.userId, command, timeoutSec, signal),
};

/** Quote one shell word with single quotes (the only safe POSIX quoting for arbitrary text). */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Escape a literal string for use inside a regular expression. */
export function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
