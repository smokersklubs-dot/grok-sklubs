import type { Row, RowBody, Origin } from "../types";
import { planWork, senderKey, shown } from "./workplan.ts";
type MessageBody = Extract<RowBody, { kind: "message" }>;

export type Item =
  | { t: "divider"; key: string; label: string }
  | { t: "msgs"; key: string; sender: string; mine: boolean; origin?: Origin; role: "user" | "assistant"; rows: Row[] }
  | { t: "steps"; key: string; rows: Row[] }
  /** A finished turn's steps and in-between messages, folded into one "Worked for …" chip. */
  | { t: "work"; key: string; rows: Row[]; ms: number; steps: number }
  | { t: "row"; key: string; row: Row };

const HOUR = 3_600_000;
const GROUP_WINDOW = 5 * 60_000;

/** `viewer`: wave 6 — on a bot someone shares with you, only the messages you wrote (origin "member", your id) are yours. */
function isMine(b: MessageBody, viewer?: string): boolean {
  if (viewer) return b.role === "user" && b.origin?.kind === "member" && b.origin.id === viewer;
  return b.role === "user" && (!b.origin || b.origin.kind === "voice");
}

// Keep layout projection pure; the component supplies its localized time-divider label.

/** Groups the rows of one conversation for display. Thread replies are left out unless `thread` says which thread to show. */
export function buildChatItems(all: Row[], running: boolean, dividerLabel: (at: number) => string, thread = 0, viewer?: string, ownerName?: string): Item[] {
  const rows = all.filter((r) => (r.thread ?? 0) === thread);
  const items: Item[] = [];
  const { folded, chips } = planWork(rows, running);
  let prevAt: number | null = null;
  const stamp = (at: number, seq: number) => {
    if (prevAt === null || at - prevAt > HOUR) {
      items.push({ t: "divider", key: `d${seq}`, label: dividerLabel(at) });
    }
    prevAt = at;
  };
  rows.forEach((row, index) => {
    const chip = chips.get(index);
    if (chip) {
      const first = chip.rows[0];
      stamp(first.createdAt, first.seq);
      items.push({ t: "work", key: `w${first.seq}`, ...chip });
      prevAt = chip.rows[chip.rows.length - 1].createdAt;
    }
    if (folded.has(index) || !shown(row, running)) return;
    const b = row.body;
    stamp(row.createdAt, row.seq);
    const last = items[items.length - 1];
    if (b.kind === "step") {
      if (last?.t === "steps") last.rows.push(row);
      else items.push({ t: "steps", key: `s${row.seq}`, rows: [row] });
    } else if (b.kind === "message") {
      const sender = senderKey(b);
      const lastRow = last?.t === "msgs" ? last.rows[last.rows.length - 1] : null;
      if (last?.t === "msgs" && last.sender === sender && lastRow && row.createdAt - lastRow.createdAt <= GROUP_WINDOW) {
        last.rows.push(row);
      } else {
        items.push({ t: "msgs", key: `m${row.seq}`, sender, mine: isMine(b, viewer), origin: viewer && b.role === "user" && !b.origin ? { kind: "member", id: "", name: ownerName ?? "" } : b.origin, role: b.role, rows: [row] });
      }
    } else {
      items.push({ t: "row", key: `r${row.seq}`, row });
    }
  });
  return items;
}

