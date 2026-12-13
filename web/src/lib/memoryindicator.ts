/**
 * V1-081 « Historique retenu ou non » (components/ComposerMemory.tsx): the state of the composer's « mémoire » indicator,
 * from the server's own flags (GET /bots/:id/prompt-view: noLearn, autoLearn). Tested in web/scripts/composer-memory.test.mjs.
 *  - "off": « Ne rien retenir » is on for this bot — it learns nothing from the conversation;
 *  - "reduced": the account's automatic learning is off — it keeps only what it notes itself or what is asked;
 *  - "on": it may keep useful things for later.
 */
export type MemoryState = "on" | "reduced" | "off";
export const memoryState = (noLearn: boolean, autoLearn: boolean): MemoryState => (noLearn ? "off" : autoLearn ? "on" : "reduced");
/** Where the indicator's button leads: the bot's memory tab, or the account's memory settings for automatic learning. */
export const memorySetting = (s: MemoryState): { kind: "bot"; tab: "memories" } | { kind: "app"; section: "memory" } =>
  s === "reduced" ? { kind: "app", section: "memory" } : { kind: "bot", tab: "memories" };
/** NoLearnRow (MemoryInsight.tsx) says when « Ne rien retenir » changes, so the indicator follows without a reload. */
export const NO_LEARN_EVENT = "sklubot:no-learn";
