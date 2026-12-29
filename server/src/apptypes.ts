/**
 * Refonte, lot D — the Applications destination's wire types (server/src/appsroutes.ts, web/src/components/AppPage.tsx).
 * Every value is read from the account's own records: nothing here is a sample.
 */
import type { Capability } from "./clientshared/capabilities.js";

export type AppKind = "tool" | "account" | "channel" | "telephony" | "trigger";

/** One connection behind an app: a signed-in account, a tool server, a bot's channel, a Twilio or WhatsApp account. */
export interface AppAccount {
  label: string;
  /** The address, workspace, handle or host it is connected as, once known. */
  identity: string | null;
  /** Who connected it (the account's owner: apps belong to the account). */
  connectedBy: string;
  connectedAt: number | null;
  status: "ready" | "needs_auth" | "error" | "connecting";
}

/** What was granted: an OAuth scope, a tool the server offers (read-only or not), a phone line, a group a bot answers in. */
export interface AppScope { name: string; readOnly: boolean | null; detail?: string }

/** An agent of the account and whether it may use this app (`detail`: its number, handle, routine…). */
export interface AppAgent { botId: string; name: string; allowed: boolean; detail: string | null }

/**
 * One line of the access log: from the usage journal (a tool call of this app by a bot), or the telephony log. `code`
 * says what kind of line it is so the screen can word it (`journal`, `call.in`, `sms.out`…).
 */
export interface AppLogLine { at: number; botId: string | null; botName: string; code: string; what: string; status: string }

export interface AppEntry {
  /** Stable id of the app's page (`?view=apps&app=<id>`): a tool's or an account's id, `telephony`, `channel-telegram`… */
  id: string;
  kind: AppKind;
  name: string;
  /** The built-in app (`gmail`…), the catalogue entry (`stripe`…) or the channel it is, when known. */
  app: string | null;
  capability: Capability;
  accounts: AppAccount[];
  scopes: AppScope[];
  agents: AppAgent[];
  /** The latest access lines (page of an app only; [] in the list). null: no access journal is kept for this kind of app. */
  log: AppLogLine[] | null;
}

/** An app that is not connected yet: what it is and what it takes (« à configurer »). */
export interface AppCatalogEntry { id: string; kind: "native" | "catalog" | "channel" | "telephony"; name: string; category: string; description: string; capability: Capability }

/** The complete public catalogue, including the owner's already-configured entries. No credentials. */
export interface MarketplaceEntry extends AppCatalogEntry {
  kind: "native" | "catalog";
  method: "native" | "oauth" | "manual_oauth" | "token" | "none" | "instance";
  connectionIds: string[];
}
export interface AppsView { apps: AppEntry[]; catalog: AppCatalogEntry[]; marketplace?: MarketplaceEntry[] }
