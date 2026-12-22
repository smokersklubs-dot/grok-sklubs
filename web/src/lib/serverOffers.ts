/**
 * What this server can really do for a bot (server programs.ts): SSH computers, worktrees and live vaults need programs
 * that some servers, the hosted one first, do not have. Until the server answers nothing of these is shown; what was
 * saved earlier stays visible so that it can be removed.
 */
export type Shown = "on" | "remove" | "off";
export function shownOffers(s: { ssh?: boolean; worktrees?: boolean; sshComputers?: number } | null): { worktrees: boolean; ssh: Shown } {
  return { worktrees: s?.worktrees === true, ssh: s?.ssh === true ? "on" : (s?.sshComputers ?? 0) > 0 ? "remove" : "off" };
}
export const shownVaults = <P extends { installed?: boolean; connected: boolean }>(providers: P[]): P[] => providers.filter((p) => p.installed || p.connected);
/** The free models card (server freellmapi.ts, off by default): once off, keys saved earlier are only there to be removed. */
export const shownFreeKeys = (s: { available: boolean; providers: { connected: boolean }[] } | null): Shown =>
  s?.available ? "on" : s?.providers.some((p) => p.connected) ? "remove" : "off";
