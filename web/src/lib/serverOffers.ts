/**
 * What this server can really do for a bot (server programs.ts): SSH computers, worktrees and live vaults need programs
 * that some servers, the hosted one first, do not have. Until the server answers nothing of these is shown; what was
 * saved earlier stays visible so that it can be removed.
 */
export type SshShown = "on" | "remove" | "off";
export function shownOffers(s: { ssh?: boolean; worktrees?: boolean; sshComputers?: number } | null): { worktrees: boolean; ssh: SshShown } {
  return { worktrees: s?.worktrees === true, ssh: s?.ssh === true ? "on" : (s?.sshComputers ?? 0) > 0 ? "remove" : "off" };
}
export const shownVaults = <P extends { installed?: boolean; connected: boolean }>(providers: P[]): P[] => providers.filter((p) => p.installed || p.connected);
