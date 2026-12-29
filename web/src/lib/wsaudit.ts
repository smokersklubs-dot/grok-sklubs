/**
 * The workspace activity journal in the reader's language (hard test 3: « Invited … as viewer »,
 * « Workspace created: … » in a French UI). The server stores one English line per event (workspaces.ts wsAudit);
 * the known templates are translated here, anything unknown is shown as stored. Roles use the ws.role.* words.
 */
type T = (key: string, vars?: Record<string, string | number>) => string;

const PATTERNS: [RegExp, string, (m: RegExpMatchArray, t: T) => Record<string, string>][] = [
  [/^Workspace created: (.+)$/, "ws.audit.created", (m) => ({ name: m[1]! })],
  [/^Renamed: (.+)$/, "ws.audit.renamed", (m) => ({ name: m[1]! })],
  [/^Seats set to (\d+)$/, "ws.audit.seats", (m) => ({ n: m[1]! })],
  [/^Invited (\S+) as (admin|member|viewer)$/, "ws.audit.invited", (m, t) => ({ email: m[1]!, role: t(`ws.role.${m[2]}`) })],
  [/^Invitation withdrawn$/, "ws.audit.inviteWithdrawn", () => ({})],
  [/^(\S+) joined as (admin|member|viewer)$/, "ws.audit.joined", (m, t) => ({ email: m[1]!, role: t(`ws.role.${m[2]}`) })],
  [/^(\S+) left$/, "ws.audit.left", (m) => ({ email: m[1]! })],
  [/^(\S+) removed$/, "ws.audit.removed", (m) => ({ email: m[1]! })],
  [/^(.+): (owner|admin|member|viewer) → (admin|member|viewer)$/, "ws.audit.role", (m, t) => ({ email: m[1]!, from: t(`ws.role.${m[2]}`), to: t(`ws.role.${m[3]}`) })],
  [/^Team note added: (.*)$/, "ws.audit.noteAdded", (m) => ({ text: m[1]! })],
  [/^Guest link revoked$/, "ws.audit.guestRevoked", () => ({})],
  [/^Workspace data exported$/, "ws.audit.exported", () => ({})],
];

export function auditText(text: string, t: T): string {
  for (const [re, key, vars] of PATTERNS) {
    const m = text.match(re);
    if (m) return t(key, vars(m, t));
  }
  return text;
}
