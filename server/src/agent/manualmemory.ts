import { emit } from "../bus.js";
import { q } from "../db.js";
import { fail } from "../routeinput.js";
import { memories, type BotRecord } from "../store.js";
import { opposite } from "./memorycompare.js";
import { memoryKeep } from "./memorykeep.js";
import { updateInPlace } from "./memorymarks.js";
import { cleanInvisible } from "./memorysave.js";
import { memoryVerdict } from "./sensitive.js";

/** Only for the owner's authenticated note editors. No model or member can assert
 * this explicit consent. Preserve the actual text rather than silently truncating
 * a condition or accepting an approximate duplicate as a successful insertion. */
export function addOwnerMemory(bot: BotRecord, raw: unknown, limit = 500) {
  const text = typeof raw === "string" ? cleanInvisible(raw) : "";
  if (!text) return fail(400, "Write what to remember.");
  if (text.length > limit) return fail(400, `A memory note is ${limit} characters at most.`);
  const verdict = memoryVerdict(bot.userId, text, true);
  if (!verdict.ok) return fail(400, verdict.reason);
  const notes = memories.usable(bot.id, 5000);
  const prior = notes.find(n => n.text === text);
  const conflicts = notes.filter(n => opposite(n.text, text));
  const old = conflicts[0];
  const review = () => fail(409, "Check the existing note in Memory and edit it there to confirm this change.");
  if (old) {
    // A precise, single, unprotected reversal is the owner's correction. For
    // sensitive, pinned or disputed content require an explicit edit by ID.
    if (prior || conflicts.length > 1 || old.status !== "active" || old.pinned || old.category || verdict.category ||
        text.length > 500 || !updateInPlace(bot, old, text, text, "card")) return review();
    memoryKeep.unbury(bot.id, text);
    return memories.owned(bot.userId, old.id)!;
  }
  if (prior && prior.status !== "active") return review();
  const note = q.tx(() => {
    const m = prior ?? memories.add(bot.id, text, "chat", { category: verdict.category });
    memoryKeep.unbury(bot.id, text);
    return m;
  });
  emit(bot.userId, { type: "memories", botId: bot.id });
  return note;
}
