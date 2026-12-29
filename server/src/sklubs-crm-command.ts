import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { SESSION_COOKIE, userForToken } from "./auth.js";
import { config } from "./config.js";
import { tr } from "./i18n.js";
import { memberThread, privateViewOf } from "./memberchats.js";
import { fail } from "./routeinput.js";
import { messageSendKey, sendKeys } from "./sendkeys.js";
import { CrmError, sklubsCrm } from "./sklubs-crm.js";
import { crmIntent } from "./sklubs-crm-intent.js";
import type { Row } from "./shared.js";
import { rows, type UserRecord } from "./store.js";
import { botAccess } from "./workspaces.js";

/** Natural-language requests remain normal chat unless this signed-in account has the private integration.
 * An explicit /crm command still reaches the protected handler for a refusal, never the model.
 */
export function isCrmCommand(input: string, user: UserRecord, crm = sklubsCrm): boolean {
  if (!crmIntent(input)) return false;
  if (/^\/crm(?:\s|$)/i.test(input.trim())) return true;
  try { crm.checkAccess(user); return true; }
  catch (error) { if (error instanceof CrmError) return false; throw error; }
}

/** Requests use the signed-in person's CRM credentials, outside the bot's model and tool context. */
export async function executePrivateCrmCommand(
  c: Context,
  botId: string,
  input: string,
  conversation: () => number,
  crm = sklubsCrm,
): Promise<Row> {
  const intent = crmIntent(input);
  const key = await messageSendKey(c);
  const token = getCookie(c, SESSION_COOKIE);
  const user = userForToken(token);
  const access = user && botAccess(user.id, botId);
  if (!user || !access?.canTalk || access.bot.kind !== "agent") return fail(403, tr(user?.locale, "CRM access is unavailable for this session."));
  try {
    if (intent?.kind === "approvals") crm.approvalsOrigin(user);
    else crm.checkAccess(user);
  }
  catch (error) {
    if (error instanceof CrmError) return fail(error.status, tr(user.locale, "CRM access is unavailable for this session."));
    throw error;
  }
  if (!intent || intent.kind === "usage") {
    const usage = intent?.slash === true
      ? intent.mode === "write" ? "Enter /crm demande followed by the client reference and a request of 3 to 2,000 characters." : "Enter /crm followed by the client reference."
      : intent?.mode === "write" ? "Specify the client name and the details of the CRM request for approval." : "Specify the name of the client to find in the CRM.";
    return fail(400, tr(user.locale, usage));
  }
  const write = intent.kind === "write";

  const { bot } = access;
  const thread = privateViewOf(bot, user.id, access.owner) === null ? conversation() : memberThread(bot, user);
  const remember = write && key ? (seq: number) => sendKeys.remember(user.id, bot.id, key, bot.generation, seq) : undefined;
  const prompt = intent.kind === "approvals" ? "Show pending CRM requests." : write ? "Submit a private CRM customer request." : "Check a private CRM record.";
  const row = rows.append(bot, {
    kind: "message", role: "user", text: tr(user.locale, prompt),
    ...(!access.owner ? { origin: { kind: "member", id: user.id, name: user.name } } : {}),
  }, thread, remember);

  const signal = c.req.raw.signal;
  const authorized = () => {
    const current = botAccess(user.id, bot.id);
    return userForToken(token)?.id === user.id && current?.canTalk && current.bot.generation === bot.generation;
  };
  if (intent.kind === "approvals") {
    const url = new URL("/api/crm/approvals", config.publicUrl).href;
    if (authorized()) rows.append(bot, { kind: "message", role: "assistant", text: `[${tr(user.locale, "Open pending CRM requests")}](<${url}>)` }, thread);
    return row;
  }
  let response: string;
  let confirmed = false;
  try {
    const reference = intent.reference ?? await crm.findClient(user, intent.name ?? "", signal);
    if (signal.aborted || !authorized()) return row;
    const proposal = intent.kind === "write" ? await crm.propose(user, reference, intent.summary, signal) : undefined;
    if (!write) await crm.read(user, reference, signal);
    confirmed = !!proposal;
    const path = crm.linkToVerifiedClient(user, reference, proposal);
    const title = tr(user.locale, proposal ? "Open the private CRM proposal receipt" : "Open verified CRM record");
    response = `[${title}](<${new URL(path, config.publicUrl).href}>)`;
  } catch (error) {
    const code = error instanceof CrmError ? error.code : "";
    const message = confirmed ? "Sent for approval in the CRM."
      : code === "crm_submission_unknown" ? "The CRM submission could not be confirmed. Check the CRM proposals before trying again."
      : code === "crm_client_ambiguous" ? "Several CRM records match that name. Please give the exact client name."
      : code === "crm_client_not_found" && intent.name !== undefined ? "No CRM client matches that name. Check the spelling and try again."
      : code === "invalid_client_name" ? "Specify the name of the client to find in the CRM."
      : code === "crm_search_incomplete" ? "The CRM search could not be completed. No proposal was submitted."
      : write ? "The CRM did not accept the proposal." : "The CRM record could not be verified.";
    response = tr(user.locale, message);
  }
  if (authorized()) {
    rows.append(bot, { kind: "message", role: "assistant", text: response }, thread);
  }
  return row;
}
