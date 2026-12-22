import { collectAccountIds, forgetAccountAddress, purgeAccountLeftovers, purgeImmutableTrails, removeAccountFiles } from "./accountpurge.js";
import { LIVE_PROVIDERS, removeLiveConfig } from "./vaultlive.js";
import { assertSubscriptionDeletionSafe } from "./billing/subscriptions.js";
import { account, bots, users } from "./store.js";
import { telegram } from "./telegram.js";
import { retireBot } from "./agent/retire.js";
import { removeTeamFolder, removeWorkspace } from "./computer.js";
import { connectors as connectorStore } from "./connectors.js";
import { removeVoiceClones } from "./voice/routes.js";

/** Removes an account and everything it owns (its bots and their computers, connectors, team folder, voice clones). */
export async function removeAccountData(userId: string) {
  assertSubscriptionDeletionSafe(userId);
  // CPT-10: what the account owns is read first; the append-only trails of its missions and creations would otherwise
  // abort the cascade, and the tables without a cascading key are emptied after it (accountpurge.ts).
  const owned = collectAccountIds(userId);
  const email = users.byId(userId)?.email ?? "";
  purgeImmutableTrails(owned);
  for (const bot of bots.list(userId, true)) { if (bots.byId(bot.id)) { telegram.disconnect(bot); await retireBot(bot); removeWorkspace(bot.id); } }
  for (const con of connectorStore.list(userId)) await connectorStore.remove(userId, con.id);
  for (const p of LIVE_PROVIDERS) removeLiveConfig(userId, p); // also forgets the unlocked vault-CLI session in memory
  removeTeamFolder(userId);
  await removeVoiceClones(userId);
  removeAccountFiles(owned);
  account.remove(userId);
  purgeAccountLeftovers(owned);
  forgetAccountAddress(userId, email); // hosted mode: the administration log and the plan invitations
}
