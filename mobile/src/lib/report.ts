/** L31 — « Signaler cette réponse »: the rules and the request, without React (components/ReportSheet.tsx; server/src/reports.ts). */
import type { Bot, MessageBody, Row } from "../api/types";

export const REPORT_REASONS = ["wrong", "harmful", "offensive", "private", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** The path and body the server expects (kept apart so a test can check them). */
export const reportRequest = (row: Pick<Row, "botId" | "seq">, reason: ReportReason, note: string) => ({
  path: `/bots/${encodeURIComponent(row.botId)}/rows/${row.seq}/report`,
  body: { reason, note: note.trim().slice(0, 500) },
});

/**
 * Offered on every finished reply of a bot (the person's own bots and bots shared with them: Google Play's AI-Generated
 * Content policy wants in-app reporting of AI output) and, in a shared chat, on another person's message (Apple 1.2:
 * content other people post). Never on your own words. The server checks the same (server/src/reports.ts).
 */
export function canReport(_bot: Pick<Bot, "access">, body: Pick<MessageBody, "role" | "streaming" | "text"> & { origin?: MessageBody["origin"] }, viewer?: string): boolean {
  if (body.streaming || !body.text.trim()) return false;
  return body.role === "assistant" || isOtherPerson(body, viewer);
}

/** Another person's message in a shared chat: it can be reported, and its author blocked (server moderation.ts). */
export const isOtherPerson = (body: { role: string; origin?: MessageBody["origin"] }, viewer?: string) =>
  body.role === "user" && body.origin?.kind === "member" && !!body.origin.id && body.origin.id !== viewer;

/** POST /blocks: the author of a message, hidden from now on (server moderation.ts). */
export const blockRequest = (origin: { id: string; name: string }) => ({ path: "/blocks", body: { userId: origin.id, name: origin.name } });

/** The rows minus the messages of people this account blocked (the server leaves them out too; this covers live ones). */
export const isBlockedRow = (row: Pick<Row, "body">, hidden?: ReadonlySet<string>) =>
  !!hidden?.size && row.body.kind === "message" && row.body.origin?.kind === "member" && hidden.has(row.body.origin.id);

