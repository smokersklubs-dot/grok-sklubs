/**
 * L162 (+ OpenClaw I2, I3, I8, E11): wire types of a bot's extra channels — Slack, Discord, Matrix, Signal, an existing mailbox read over
 * IMAP — and of the people other than the owner who may talk to it there (access requests and allow-list).
 */
import type { ChannelGroup } from "./channelgrouptypes.js";

/** The chat channels where someone other than the owner can ask for access with a short code. */
export const CONTACT_CHANNELS = ["telegram", "slack", "discord", "matrix", "signal", "whatsapp", "imessage", "sms", "whatsapp_cloud"] as const; // sms, whatsapp_cloud: telephony/ (docs/TELEPHONIE.md)
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

/** `pending`: asked, waits for the owner (1 h at most); `allowed`: on the allow-list; `blocked`: refused by the owner. */
export type ContactStatus = "pending" | "allowed" | "blocked";

export interface ChannelContact {
  id: string;
  channel: ContactChannel;
  /** The person's id on that service (Telegram user id, Slack user id U…, Discord user id, Matrix user id @name:server, Signal phone number +… or ACI UUID). */
  externalId: string;
  name: string;
  status: ContactStatus;
  /** Pending only: the code the person received, to compare with what they tell the owner. */
  code: string | null;
  /** Pending only: when the request lapses. */
  expiresAt: number | null;
  createdAt: number;
  lastSeenAt: number | null;
}

/** Limits of access requests (taken from OpenClaw's pairing: 8 characters, 1 hour, 3 waiting per channel). */
export const PAIRING = { codeLength: 8, ttlMs: 60 * 60 * 1000, maxPending: 3 } as const;

export interface SlackChannelStatus {
  connected: boolean;
  team: string | null;
  botUser: string | null;
  /** The owner's own Slack user is linked (sent the link code to the bot). */
  linked: boolean;
  linkCode: string | null;
  online: boolean;
  error: string | null;
}

export interface DiscordChannelStatus {
  connected: boolean;
  botUser: string | null;
  linked: boolean;
  linkCode: string | null;
  online: boolean;
  error: string | null;
  /** The address that adds the bot to a server (OAuth2 "bot" scope), from its application id. */
  inviteUrl: string | null;
}

export interface MatrixChannelStatus {
  connected: boolean;
  /** The homeserver's client address (never the access token). */
  homeserver: string | null;
  /** The bot's Matrix user id (@name:server). */
  botUser: string | null;
  linked: boolean;
  linkCode: string | null;
  online: boolean;
  error: string | null;
}

export interface SignalChannelStatus {
  connected: boolean;
  /** The signal-cli REST service's address (http://signal-api:8080). */
  service: string | null;
  /** The bot's own Signal number (E.164). */
  number: string | null;
  linked: boolean;
  linkCode: string | null;
  online: boolean;
  error: string | null;
}

export interface ImapChannelStatus {
  connected: boolean;
  host: string | null;
  port: number | null;
  username: string | null;
  mailbox: string | null;
  allowedSenders: string[];
  autoReply: boolean;
  /** Minutes between two checks. */
  everyMinutes: number;
  lastCheckAt: number | null;
  error: string | null;
  /** Mails held because their sender is not approved yet ("Name <address>"), newest first. */
  held: { from: string; subject: string; at: number }[];
}

export interface WhatsappChannelStatus {
  connected: boolean;
  /** The bot's own WhatsApp number (digits, international), once the device is linked. */
  number: string | null;
  linked: boolean;
  linkCode: string | null;
  online: boolean;
  /** SVG of the pairing QR to scan (WhatsApp → Linked devices), while not linked yet. */
  qrSvg: string | null;
  error: string | null;
}

export interface ImessageChannelStatus {
  connected: boolean;
  /** The BlueBubbles service's address (never its password). */
  service: string | null;
  linked: boolean;
  linkCode: string | null;
  online: boolean;
  error: string | null;
}

/** Telephony (telephony/twiliochannel.ts): the bot's own Twilio number, for SMS and/or phone calls. Never a secret. */
export interface TwilioChannelStatus {
  connected: boolean;
  /** The bot's number (E.164) and the Twilio account it belongs to (Account SID, not secret). */
  number: string | null;
  accountSid: string | null;
  sms: boolean;
  voice: boolean;
  /** The owner's own mobile, linked by texting the link code to the bot's number. */
  linked: boolean;
  linkCode: string | null;
  /** Whether Twilio's webhooks of this number point at this server (set by Sklubot, or to set by hand: `webhooks`). */
  webhooksSet: boolean;
  webhooks: { voice: string; sms: string; status: string };
  error: string | null;
}

/** Telephony (telephony/whatsappcloud.ts): WhatsApp Business through Meta's official Cloud API. Never a secret. */
export interface WhatsappCloudChannelStatus {
  connected: boolean;
  phoneNumberId: string | null;
  displayNumber: string | null;
  linked: boolean;
  linkCode: string | null;
  /** What the owner pastes in Meta's app → WhatsApp → Configuration → Webhook. */
  callbackUrl: string | null;
  verifyToken: string | null;
  /** Whether Meta's subscription check succeeded once. */
  verified: boolean;
  templateName: string;
  templateLang: string;
  error: string | null;
}

export interface BotChannels {
  slack: SlackChannelStatus;
  discord: DiscordChannelStatus;
  matrix: MatrixChannelStatus;
  signal: SignalChannelStatus;
  whatsapp: WhatsappChannelStatus;
  imessage: ImessageChannelStatus;
  twilio: TwilioChannelStatus;
  whatsappCloud: WhatsappCloudChannelStatus;
  imap: ImapChannelStatus;
  contacts: ChannelContact[];
  /** DS-Bot item 4: the group chats (Slack channels, Discord server channels, Telegram groups, Matrix rooms, Signal groups) where the bot was called. */
  groups: ChannelGroup[];
}

/** A notice of a reply that could not be sent to a messaging service, with « Renvoyer » (channelresend.ts). */
export interface ResendNoticeAction { kind: "resend"; resendId: string; status: "pending" | "done" }
