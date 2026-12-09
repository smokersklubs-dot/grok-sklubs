/**
 * Spec 09 V1-013 (channelhandoff.ts): wire types of the hand-offs between bots in a Slack or Discord thread, and of the
 * named groups of people a bot may mention there. Shared by the server and the web settings screen.
 */

/** `group`: a Slack user group (S…) or a Discord role; `people`: a list of Slack or Discord user ids. */
export type MentionKind = "group" | "people";

export interface ChannelMention {
  id: string;
  /** The name the owner gave it (what the bot asks for, e.g. "Compta"). */
  name: string;
  kind: MentionKind;
  ids: string[];
}

/** `taken`: the other bot has it; `held`: the hand-off message waits for the owner's check (audiencecheck.ts), nobody was asked;
 *  `passed`: handed on again; `answered`: the other bot answered in the thread. */
export type RelayStatus = "taken" | "held" | "passed" | "answered";

export interface RelayHop {
  id: string;
  hop: number;
  from: string;
  to: string;
  /** The person whose request it is. */
  asker: string;
  ask: string;
  note: string;
  status: RelayStatus;
  result: string | null;
  at: number;
  answeredAt: number | null;
}

export interface RelayChain { id: string; hops: RelayHop[] }

export interface GroupRelayView { relays: RelayChain[]; mentions: ChannelMention[] }

export const RELAY_LIMITS = { maxHops: 3, perChatPer10Min: 6, mentionsPer10Min: 5, maxMentionGroups: 20, maxIds: 50 } as const;
