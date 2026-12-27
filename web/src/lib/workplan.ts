import type { Row, RowBody } from "../types";
import { isQuietChatReceipt } from "../../../server/src/clientshared/chatPresentation.ts";

/**
 * The « A travaillé … · N étapes » chips of a conversation (Transcript.tsx), as plain functions so they can be tested
 * (scripts/workplan.test.mjs). A turn starts at a user message; its steps and the bot's messages before its final reply
 * fold into one chip placed just before that reply.
 */
type MessageBody = Extract<RowBody, { kind: "message" }>;

export function senderKey(b: MessageBody): string {
  return `${b.role}:${b.origin ? `${b.origin.kind}:${b.origin.id}` : ""}`;
}

export function shown(row: Row, running: boolean): boolean {
  const b = row.body;
  // Filter before grouping/timing, not after a hidden row has created a visual divider.
  if (isQuietChatReceipt(b)) return false;
  if (b.kind === "message" && !b.text.trim() && !b.streaming && !b.attachments?.length) return false;
  if (b.kind === "step" && running && b.status === "running") return false;
  return true;
}

export type WorkChip = { rows: Row[]; ms: number; steps: number };

/**
 * Finished turns fold their steps, and the bot's messages before its final reply, into one chip
 * placed just before that reply. A turn starts at a user message. The turn still running (the
 * latest one while the bot works) is left as it is, so its steps show live.
 * Returns the row indexes that fold away and, by row index, the chips to place there.
 */
export function planWork(rows: Row[], running: boolean): { folded: Set<number>; chips: Map<number, WorkChip> } {
  const folded = new Set<number>();
  const chips = new Map<number, WorkChip>();
  const turn = (s: number, e: number) => {
    if (s >= e || (running && e === rows.length)) return;
    let final = -1;
    for (let i = e - 1; i >= s; i--) {
      const b = rows[i].body;
      if (b.kind === "message" && b.role === "assistant" && shown(rows[i], running)) {
        final = i;
        break;
      }
    }
    const finalBody = final >= 0 ? (rows[final].body as MessageBody) : null;
    if (finalBody?.streaming) return;
    const picked: number[] = [];
    let steps = 0;
    for (let i = s; i < e; i++) {
      if (i === final || !shown(rows[i], running)) continue;
      const b = rows[i].body;
      if (b.kind === "step") {
        picked.push(i);
        steps++;
      } else if (finalBody && b.kind === "message" && b.role === "assistant" && i < final && senderKey(b) === senderKey(finalBody) && !b.attachments?.length) {
        // Files the bot made (a picture, a video) stay in view; only its in-between words fold away.
        // In a room only the replying bot's own earlier messages fold; other bots' replies stay visible.
        picked.push(i);
      }
    }
    if (steps === 0) return;
    const head = rows[s].body;
    const from = head.kind === "message" && head.role === "user" ? rows[s] : rows[picked[0]];
    // Prod audit P10: the work ends with the first reply after its last step, not with a message the bot sent much later
    // in the same turn (a studio, a routine…): « A travaillé 31 min 24 s » instead of 1 min 35 s.
    let lastStep = -1;
    for (const i of picked) if (rows[i].body.kind === "step") lastStep = i;
    let end = final >= 0 ? final : picked[picked.length - 1];
    for (let i = lastStep + 1; final >= 0 && lastStep >= 0 && i < final; i++) {
      const b = rows[i].body;
      if (b.kind === "message" && b.role === "assistant" && shown(rows[i], running)) { end = i; break; }
    }
    const to = rows[end];
    for (const i of picked) folded.add(i);
    chips.set(final >= 0 ? final : picked[0], { rows: picked.map((i) => rows[i]), ms: to.createdAt - from.createdAt, steps });
  };
  let start = 0;
  rows.forEach((row, i) => {
    const b = row.body;
    if (i > start && b.kind === "message" && b.role === "user") {
      turn(start, i);
      start = i;
    }
  });
  turn(start, rows.length);
  return { folded, chips };
}

