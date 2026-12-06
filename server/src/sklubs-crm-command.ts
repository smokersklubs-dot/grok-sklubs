import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { SESSION_COOKIE, userForToken } from "./auth.js";
import { config } from "./config.js";
import { tr } from "./i18n.js";
import { memberThread, privateViewOf } from "./memberchats.js";
import { fail } from "./routeinput.js";
import { messageSendKey, sendKeys } from "./sendkeys.js";
import { CrmError, sklubsCrm } from "./sklubs-crm.js";
import type { Row } from "./shared.js";
import { rows } from "./store.js";
import { botAccess } from "./workspaces.js";

export const isCrmCommand = (input: string) => /^\/crm(?:\s|$)/i.test(input.trim());
const isWrite = (input: string) => /^\/crm\s+demande(?:\s|$)/i.test(input.trim());
const readCommand = /^\/crm\s+([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i;
const writeCommand = /^\/crm\s+demande\s+([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\s+([\s\S]+)$/i;

/** Explicit commands use the signed-in person's CRM credentials, outside the bot's model and tool context. */
export async function executePrivateCrmCommand(
  c: Context,
  botId: string,
  input: string,
  conversation: () => number,
  crm = sklubsCrm,
): Promise<Row> {
  const write = isWrite(input);
  const key = await messageSendKey(c);
  const token = getCookie(c, SESSION_COOKIE);
  const user = userForToken(token);
  const access = user && botAccess(user.id, botId);
  if (!user || !access?.canTalk || access.bot.kind !== "agent") return fail(403, tr(user?.locale, "CRM access is unavailable for this session."));
  try { crm.checkAccess(user); }
  catch (error) {
    if (error instanceof CrmError) return fail(error.status, tr(user.locale, "CRM access is unavailable for this session."));
    throw error;
  }
  const match = (write ? writeCommand : readCommand).exec(input.trim());
  const reference = match?.[1]?.toLowerCase();
  const summary = match?.[2]?.trim() ?? "";
  if (!reference || (write && (summary.length < 3 || summary.length > 2000))) return fail(400, tr(user.locale, write
    ? "Enter /crm demande followed by the client reference and a request of 3 to 2,000 characters."
    : "Enter /crm followed by the client reference."));

  const { bot } = access;
  const thread = privateViewOf(bot, user.id, access.owner) === null ? conversation() : memberThread(bot, user);
  const remember = write && key ? (seq: number) => sendKeys.remember(user.id, bot.id, key, bot.generation, seq) : undefined;
  const row = rows.append(bot, {
    kind: "message", role: "user", text: tr(user.locale, write ? "Submit a private CRM customer request." : "Check a private CRM record."),
    ...(!access.owner ? { origin: { kind: "member", id: user.id, name: user.name } } : {}),
  }, thread, remember);

  const signal = c.req.raw.signal;
  let response: string;
  let confirmed = false;
  try {
    const proposal = write ? await crm.propose(user, reference, summary, signal) : undefined;
    if (!write) await crm.read(user, reference, signal);
    confirmed = !!proposal;
    const path = crm.linkToVerifiedClient(user, reference, proposal);
    const title = tr(user.locale, proposal ? "Open the private CRM proposal receipt" : "Open verified CRM record");
    response = `[${title}](<${new URL(path, config.publicUrl).href}>)`;
  } catch (error) {
    const message = confirmed ? "Sent for approval in the CRM."
      : error instanceof CrmError && error.code === "crm_submission_unknown" ? "The CRM submission could not be confirmed. Check the CRM proposals before trying again."
      : write ? "The CRM did not accept the proposal." : "The CRM record could not be verified.";
    response = tr(user.locale, message);
  }
  const current = botAccess(user.id, bot.id);
  if (userForToken(token)?.id === user.id && current?.canTalk && current.bot.generation === bot.generation) {
    rows.append(bot, { kind: "message", role: "assistant", text: response }, thread);
  }
  return row;
}
