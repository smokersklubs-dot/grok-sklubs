/**
 * Hermes line 69 — « Tester la connexion » for Slack (our own code): checks the two tokens stored for a bot and says, in
 * plain words, which Slack permission (scope) is missing and what it is for.
 *
 *  - The bot token is checked with auth.test (https://docs.slack.dev/reference/methods/auth.test/: no scope needed;
 *    invalid_auth / token_revoked / account_inactive when the token no longer works).
 *  - The scopes it has come in the x-oauth-scopes HTTP header that Slack returns "with every response indicating which
 *    scopes the calling token currently has" (https://docs.slack.dev/authentication/installing-with-oauth/).
 *  - The app-level token is checked with apps.connections.open (scope connections:write, Socket Mode on:
 *    https://docs.slack.dev/reference/methods/apps.connections.open/). The address it returns is not used.
 * The scopes listed are the ones slack.ts uses (see its header). Nothing is changed and no message is sent.
 */
import { guardedFetch } from "./net.js";
import { vendorUrl } from "./native/vendors.js";
import { channelStore } from "./channelstore.js";
import { tr } from "./i18n.js";
import type { Locale } from "./shared.js";

/** The bot token's scopes slack.ts relies on, and what each one is for (an English text, translated when shown). */
export const SLACK_SCOPES: { scope: string; why: string; optional?: boolean }[] = [
  { scope: "chat:write", why: "send its replies" },
  { scope: "im:history", why: "read the direct messages you write to it" },
  { scope: "im:write", why: "open a direct message with you" },
  { scope: "users:read", why: "see the names of the people who write" },
  { scope: "reactions:write", why: "put the small status signs on your messages" },
  { scope: "files:read", why: "receive the files you send" },
  { scope: "files:write", why: "send you its files" },
  { scope: "app_mentions:read", why: "answer when it is @mentioned in a channel" },
  { scope: "channels:read", why: "show the names of the channels" },
  { scope: "channels:history", why: "read every message of a public channel set to « every message »", optional: true },
  { scope: "groups:history", why: "read every message of a private channel set to « every message »", optional: true },
];

export interface SlackTest {
  ok: boolean;
  team: string | null;
  /** One sentence in the owner's language: works, what is missing, or what to do. */
  message: string;
  missing: { scope: string; why: string; optional: boolean }[];
  appToken: "ok" | "refused" | "unknown";
}

async function slackCall(token: string, method: string): Promise<{ data: { ok?: boolean; error?: string; team?: string }; scopes: string[] | null }> {
  const res = await guardedFetch(vendorUrl("slack", `https://slack.com/api/${method}`), {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/x-www-form-urlencoded" }, body: "", signal: AbortSignal.timeout(15_000),
  });
  const header = res.headers.get("x-oauth-scopes");
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; team?: string };
  return { data, scopes: header === null ? null : header.split(",").map((s) => s.trim()).filter(Boolean) };
}

/** What a scope list lacks, in the order of SLACK_SCOPES. */
export const missingScopes = (have: string[]) => SLACK_SCOPES.filter((s) => !have.includes(s.scope)).map((s) => ({ scope: s.scope, why: s.why, optional: !!s.optional }));

const TOKEN_GONE = /invalid_auth|not_authed|token_revoked|token_expired|account_inactive/;

export async function testSlack(botId: string, locale: Locale | undefined): Promise<SlackTest> {
  const stored = channelStore.get<{ botToken: string; appToken: string }, { team?: string }>(botId, "slack");
  if (!stored) return { ok: false, team: null, message: tr(locale, "Slack is not connected to this bot yet."), missing: [], appToken: "unknown" };
  let bot: Awaited<ReturnType<typeof slackCall>>;
  try { bot = await slackCall(stored.secret.botToken, "auth.test"); } catch {
    return { ok: false, team: stored.info.team ?? null, message: tr(locale, "Slack cannot be reached from this server right now. Try again in a moment."), missing: [], appToken: "unknown" };
  }
  if (!bot.data.ok) {
    const gone = TOKEN_GONE.test(bot.data.error ?? "");
    return { ok: false, team: stored.info.team ?? null, missing: [], appToken: "unknown",
      message: gone ? tr(locale, "Slack no longer accepts the bot token (xoxb-…): it was revoked or the app was removed. Reinstall the app in Slack, then connect it again here.")
        : tr(locale, "Slack refused the bot token ({error}).", { error: bot.data.error ?? "?" }) };
  }
  let appToken: SlackTest["appToken"] = "unknown";
  try { appToken = (await slackCall(stored.secret.appToken, "apps.connections.open")).data.ok ? "ok" : "refused"; } catch { appToken = "unknown"; }
  const missing = bot.scopes ? missingScopes(bot.scopes) : [];
  const needed = missing.filter((m) => !m.optional);
  const team = bot.data.team ?? stored.info.team ?? null;
  const lines: string[] = [];
  if (needed.length) lines.push(tr(locale, "The connection works, but Slack does not give the bot these permissions: {list}. Add them under OAuth & Permissions → Bot Token Scopes, then reinstall the app.", { list: needed.map((m) => `${m.scope} (${tr(locale, m.why)})`).join(", ") }));
  if (appToken === "refused") lines.push(tr(locale, "The app-level token (xapp-…) is refused: check that Socket Mode is on and that the token has connections:write."));
  if (!bot.scopes) lines.push(tr(locale, "Slack did not say which permissions the bot has; only the token itself could be checked."));
  if (!lines.length) lines.push(tr(locale, "Everything works: Slack accepts both tokens and the bot has every permission it needs."));
  return { ok: !needed.length && appToken !== "refused", team, message: lines.join(" "), missing: missing.map((m) => ({ ...m, why: tr(locale, m.why) })), appToken };
}
