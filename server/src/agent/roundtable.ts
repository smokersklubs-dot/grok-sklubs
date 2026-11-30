import type { BotRecord, UserRecord } from "../store.js";
import { wakeInRoom } from "./team.js";

/**
 * Platform item 4 — « Tour de table » (RoomRule "roundtable"): when someone writes in the group without naming a member,
 * the members answer ONE AFTER ANOTHER, in the group's order, each once, each seeing the answers before its own (they
 * are in the group). The next member is woken when the previous one has posted; a member that names a teammate (@Name)
 * brings them in as usual, outside the round. The round ends after the last member, or when a person writes again
 * (that starts a new round). Bounded by the number of members: each round wakes each member at most once, at the depth of
 * the message that started it (so a round is not cut short by the bot-to-bot hop limit, and cannot loop).
 * A round in progress is kept in memory: after a restart the next message starts a new one.
 */
interface Round { order: string[]; next: number; text: string; author: string; depth: number; tainted: boolean }
const rounds = new Map<string, Round>();
const key = (roomId: string, thread: number) => `${roomId}:${thread}`;

export function roundTable(room: BotRecord, user: UserRecord, text: string, fromBot: BotRecord | null, depth: number, tainted: boolean, thread: number, members: BotRecord[]): void {
  const k = key(room.id, thread);
  let r = rounds.get(k);
  if (!fromBot) {
    r = { order: members.map((m) => m.id), next: 0, text, author: user.name, depth, tainted: false };
    rounds.set(k, r);
  } else {
    // Only the member whose turn it was moves the round on.
    if (!r || r.order[r.next - 1] !== fromBot.id) return;
    r.tainted ||= tainted;
  }
  const live = new Map(members.map((m) => [m.id, m]));
  while (r.next < r.order.length && !live.has(r.order[r.next])) r.next++;
  if (r.next >= r.order.length) { rounds.delete(k); return; }
  const target = live.get(r.order[r.next])!;
  r.next++;
  const note = `Round table: it is your turn (${r.next} of ${r.order.length}). Read what the members before you said in the group, then give your own view in one room_post. Do not repeat them.`;
  wakeInRoom(room, user, r.text, null, r.depth, r.tainted, thread, [target], new Map([[target.id, note]]));
}

/** Tests: forget the rounds. */
export const resetRounds = () => rounds.clear();
