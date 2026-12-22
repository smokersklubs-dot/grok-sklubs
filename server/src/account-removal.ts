import { collectAccountIds, forgetAccountAddress, purgeAccountLeftovers, purgeImmutableTrails, removeAccountFiles } from "./accountpurge.js";
import { LIVE_PROVIDERS, removeLiveConfig } from "./vaultlive.js";
import { assertSubscriptionDeletionSafe } from "./billing/subscriptions.js";
import { account, bots, users } from "./store.js";
import { telegram } from "./telegram.js";
import { retireBot } from "./agent/retire.js";
import "./suspension.js";
import { operatorHeld } from "./hosted.js";
import { keepHeldAddress } from "./heldaddress.js";
import { emailGateBlocks } from "./publicsignup.js";
import { closeBotLink, forgetBotLink } from "./botlink.js";
import { removeTeamFolder, removeWorkspace, screen } from "./computer.js";
import { sharedComputers } from "./sharedcomputers.js";
import { connectors as connectorStore } from "./connectors.js";
import { removeVoiceClones } from "./voice/routes.js";

/** Removes an account and everything it owns (its bots and their computers, its shared computers, connectors, team folder, voice clones). */
export async function removeAccountData(userId: string) {
  assertSubscriptionDeletionSafe(userId);
  // CPT-10: what the account owns is read first; the append-only trails of its missions and creations would otherwise
  // abort the cascade, and the tables without a cascading key are emptied after it (accountpurge.ts).
  const owned = collectAccountIds(userId);
  const email = users.byId(userId)?.email ?? "";
  // An address never confirmed may be someone else's: nothing is kept of it.
  const held = operatorHeld(userId) && !emailGateBlocks(userId) ? users.byId(userId)?.email : undefined;
  purgeImmutableTrails(owned);
  for (const bot of bots.list(userId, true)) { if (bots.byId(bot.id)) { telegram.disconnect(bot); await retireBot(bot); removeWorkspace(bot.id); } }
  // The account's shared computers belong to no single bot, so retireBot leaves them: container, home volume and socket go
  // here. The record goes first: a computer that is no longer shared is wiped even if a stopped turn has not let go of it.
  for (const { id } of sharedComputers.list(userId)) {
    closeBotLink(id);
    sharedComputers.remove(id);
    await screen.resetShared(id).catch((err) => console.error(`[delete ${id}] shared computer:`, (err as Error).message)); // never stops the deletion
    await forgetBotLink(id);
  }
  for (const con of connectorStore.list(userId)) await connectorStore.remove(userId, con.id);
  for (const p of LIVE_PROVIDERS) removeLiveConfig(userId, p); // also forgets the unlocked vault-CLI session in memory
  removeTeamFolder(userId);
  await removeVoiceClones(userId);
  removeAccountFiles(owned);
  account.remove(userId);
  purgeAccountLeftovers(owned);
  forgetAccountAddress(userId, email); // hosted mode: the administration log and the plan invitations
  if (held) keepHeldAddress(held);
}
