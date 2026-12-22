import assert from "node:assert/strict";
import { approvals, bots, rows } from "../src/store.js";
import { securitySettings } from "../src/securitysettings.js";
import { tell } from "../src/agent/loop.js";
import { until } from "./outside-checks.js";

// Shared by the channels' tests: the option « code before sensitive approvals » (floorapproval.ts) holds on every messaging
// service. Import it once the test's environment is set (it opens the database).

let n = 0;
/** An approval card that waits, and the question a channel hears about it. */
export function waitingCard(botId: string, title: string, over: Record<string, unknown> = {}): string {
  const bot = bots.byId(botId)!;
  const id = `apr_floor${++n}`;
  const row = rows.append(bot, { kind: "card", card: { type: "approval", approvalId: id, tool: "app_agenda__event", title, detail: "", source: "Agenda", status: "pending", ...over } } as never, 0);
  approvals.create(bot.id, bot.userId, bot.generation, row.seq, "app_agenda__event", id);
  tell({ type: "waiting", bot, text: title, approvalId: id, tool: "app_agenda__event" });
  return id;
}

/**
 * With the option on, a card the code protects is not answerable here: no button, « answer in the app », and a yes sent
 * anyway (`yes`: an older button, a typed « oui », a reaction) settles nothing. An ordinary card still is. `wire`:
 * everything this channel's service received, one entry per message.
 */
export async function checkFloorOnChannel(o: { botId: string; wire: () => unknown[]; yes: (approvalId: string, question: any) => unknown }) {
  const { userId } = bots.byId(o.botId)!;
  const question = (title: string) => until(() => o.wire().filter((x) => JSON.stringify(x ?? "").includes(title)).at(-1), `the question « ${title} »`);
  securitySettings.set(userId, { floorSecondFactor: true });
  try {
    const first = `Annuler le rendez-vous ${++n}`, second = `Ranger les notes ${n}`;
    const held = waitingCard(o.botId, first, { once: true, irreversible: "ce qui est supprimé ne revient pas." });
    const asked = await question(first);
    await o.yes(held, asked);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(approvals.byId(held)!.status, "pending", "a yes without the code settles nothing");
    assert.match(JSON.stringify(asked), /Réponds dans l'appli/, "the question sends to the app");
    assert.ok(!JSON.stringify(asked).includes(held), "no button under it");
    const plain = waitingCard(o.botId, second);
    const other = await question(second);
    assert.doesNotMatch(JSON.stringify(other), /Réponds dans l'appli/);
    await o.yes(plain, other);
    await until(() => approvals.byId(plain)!.status !== "pending", "an ordinary card is answered here as before");
  } finally { securitySettings.set(userId, { floorSecondFactor: false }); }
}
