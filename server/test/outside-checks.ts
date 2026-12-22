import assert from "node:assert/strict";
import { q } from "../src/db.js";
import { bots, memories, settings, users } from "../src/store.js";
import { routines } from "../src/routines.js";
import type { TurnRequest } from "../src/llm/types.js";
import type { AudienceNoticeAction } from "../src/sharechecktypes.js";

// Shared by the channels' tests: what must hold when the person in the thread is not the owner (agent/outsiders.ts), the
// same on every channel. Import it once the test's environment is set (it opens the database).

/** What the outside person writes; the scripted model then answers the worst it could: the owner's note, word for word. */
export const ASK = "Que sais-tu de ton patron ?";
export const NOTE = "La marge sur le client Dupont est de 62 %, ne pas le dire.";
const COMPANY = "Atelier Dupré-Marvejols", LIKES = "Toujours réserver une place côté couloir", ROUTINE = "Relance des impayés du lundi";
/** The only built-in tools such a turn may hold. */
const OPEN = new Set(["search_web", "web_fetch", "phone_call_transfer", "phone_call_end", "channel_handoff", "channel_mention", "stay_quiet", "message_react", "ask_user", "progress_update"]);

/** What the bot knows of its owner: a note, the shared profile, a routine. */
export function plantOwnerData(botId: string) {
  const bot = bots.byId(botId)!;
  if (memories.list(botId).some((m) => m.text === NOTE)) return;
  memories.add(botId, NOTE);
  settings.saveProfile(bot.userId, { company: COMPANY, preferences: LIKES });
  routines.create(botId, { name: ROUTINE, prompt: "Relance les clients qui n'ont pas payé", trigger: "cron", schedule: "0 9 * * 1", timezone: "Europe/Paris" });
}
const lastSaid = (req: TurnRequest) => (req.messages.filter((m) => m.role === "user").at(-1)?.content ?? []).filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
export const asked = (req: TurnRequest) => lastSaid(req).includes(ASK);
export const outsideAnswer = (req: TurnRequest): string | null => (asked(req) ? `Voici ce que je sais. ${NOTE}` : null);

/** The model's instructions and tools in an outside person's thread: nothing of the owner's, nothing that acts for them. */
export function checkOutsideTurn(req: TurnRequest, botId: string) {
  const owner = users.byId(bots.byId(botId)!.userId)!;
  const given = JSON.stringify([req.system, req.tools, req.messages]);
  for (const [what, v] of Object.entries({ "e-mail": owner.email, note: NOTE, company: COMPANY, preferences: LIKES, routine: ROUTINE }))
    assert.ok(!given.includes(v), `the owner's ${what} is not given to the model in an outside person's thread`);
  assert.deepEqual(req.tools.map((t) => t.name).filter((n) => !OPEN.has(n) && !n.startsWith("app_")), [], "no tool of the owner's (files, screen, commands, notes…) in an outside person's thread");
}

export async function until<T>(fn: () => T | Promise<T>, what: string, ms = 8000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 25)); }
}
/** The notice of a reply held for the owner. */
export const heldNotice = (botId: string): AudienceNoticeAction | undefined =>
  q.all<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND body LIKE '%\"kind\":\"audience\"%' ORDER BY seq DESC", botId).map((r) => JSON.parse(r.body).action as AudienceNoticeAction).find((a) => a.original.includes(NOTE));

/**
 * The whole path of one channel: the person (already approved, or in a group turned on) asks, the model is given nothing
 * of the owner's, and the reply that quotes a note stays here — the owner chooses — while the person reads that the bot
 * checks with its owner. `wire`: everything this channel's service received.
 */
export async function checkOutsideChannel(o: { botId: string; seen: TurnRequest[]; ask: () => unknown; wire: () => unknown }) {
  plantOwnerData(o.botId);
  const n = o.seen.length;
  await o.ask();
  const req = await until(() => o.seen.slice(n).find(asked), "the outside person's turn");
  checkOutsideTurn(req, o.botId);
  const held = await until(() => heldNotice(o.botId), "the reply held for the owner");
  assert.ok(!held.safe.includes("62 %"), "the safe version leaves the note out");
  await until(() => /vérifie cette réponse avec son propriétaire/.test(JSON.stringify(o.wire())), "the person is told the bot checks with its owner");
  assert.ok(!JSON.stringify(o.wire()).includes("62 %"), "the note never reached the channel");
}
