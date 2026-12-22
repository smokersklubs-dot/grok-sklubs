import { createHash } from "node:crypto";
import { angled } from "../htmlscan.js"; import { tr } from "../i18n.js";
import { audit, bots, rows, users } from "../store.js";

/**
 * L29 — what leaves is exactly what the owner approved (ECC audit).
 *
 * 1. The fingerprint: sha256 of the recipients (lower case, sorted), the subject and the body (line ends and trailing
 *    spaces evened out), cut to 16 hex characters. The tool's arguments ARE the approved action (the approval is bound to
 *    their hash, executions.ts), so the fingerprint of the approved text is taken from them; it is compared with the
 *    message as really built for the wire (Gmail: the RFC 822 message decoded back; the bot's own address: what is handed
 *    to the SMTP library after its size limits). Different: nothing is sent.
 * 2. Afterwards, the mail is looked for where the mailbox keeps what it sent, and compared again:
 *    - Gmail: users.messages.get on the id that users.messages.send returned, format=full — it must carry the SENT label
 *      and the same text (https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get);
 *    - Outlook: the well-known "sentitems" folder (https://learn.microsoft.com/en-us/graph/api/resources/mailfolder),
 *      latest messages (https://learn.microsoft.com/en-us/graph/api/user-list-messages, $orderby sentDateTime desc), the
 *      one with the same subject and recipients, whose body must contain the approved text (Outlook may add a signature
 *      or, for a reply, the quoted mail). sendMail saves it there with saveToSentItems, a moment later: three looks.
 *    Not found, or different: the owner is told in the bot's chat (and the audit log), the bot's result says so.
 */
export interface MailText { to: string[]; subject: string; body: string }
interface GmailExpectations { threadId?: string; cc?: string[]; bcc?: string[]; files?: { name: string; data: Buffer }[] }
export type ProofState = "verified" | "differs" | "missing" | "unchecked";
export interface Proof { state: ProofState; fingerprint: string; sentFingerprint?: string; detail?: string }

export const normBody = (s: string) => String(s ?? "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/(?<![ \t])[ \t]+$/, "")).join("\n").trim();
const normAddr = (a: string) => (angled(a) ?? a).trim().toLowerCase();

export function mailFingerprint(m: MailText): string {
  const canon = JSON.stringify([[...new Set(m.to.map(normAddr).filter(Boolean))].sort(), String(m.subject ?? "").trim(), normBody(m.body)]);
  return createHash("sha256").update(canon).digest("hex").slice(0, 16);
}

/** "=?UTF-8?B?…?=" words of a header, decoded. */
const decodeWords = (s: string) => s.replace(/=\?utf-8\?b\?([^?]*)\?=/gi, (_m, b) => Buffer.from(b, "base64").toString("utf8"));

/** The subject, recipients and text of a plain-text RFC 822 message (base64url, as given to users.messages.send). */
export function readRaw(rawB64url: string): (MailText & { cc?: string[]; bcc?: string[] }) | null {
  const src = Buffer.from(rawB64url, "base64url").toString("utf8");
  const cut = src.indexOf("\r\n\r\n");
  if (cut < 0) return null;
  const headers = src.slice(0, cut).split("\r\n");
  const get = (n: string) => headers.find((h) => h.toLowerCase().startsWith(`${n.toLowerCase()}:`))?.slice(n.length + 1).trim() ?? "";
  let encoding = get("Content-Transfer-Encoding").toLowerCase();
  let raw = src.slice(cut + 4);
  // L83 (mailextras.ts): a message with files is multipart/mixed: its text is the first text/plain part.
  const boundary = /multipart\/[a-z]+;\s*boundary="?([^";]+)"?/i.exec(get("Content-Type"))?.[1];
  if (boundary) {
    const part = raw.split(`--${boundary}`).map((p) => p.replace(/^\r\n/, "")).find((p) => /^content-type:\s*text\/plain/im.test(p.slice(0, Math.max(0, p.indexOf("\r\n\r\n")))));
    if (!part) return null;
    const pc = part.indexOf("\r\n\r\n");
    encoding = /^content-transfer-encoding:\s*(\S+)/im.exec(part.slice(0, pc))?.[1].toLowerCase() ?? "";
    raw = part.slice(pc + 4).replace(/\r\n$/, "");
  }
  const body = encoding === "base64" ? Buffer.from(raw.replace(/\s+/g, ""), "base64").toString("utf8") : raw;
  const addresses = (key: string) => get(key).split(",").map((s) => s.trim()).filter(Boolean);
  return { to: addresses("To"), subject: decodeWords(get("Subject")), body,
    ...(get("Cc") ? { cc: addresses("Cc") } : {}), ...(get("Bcc") ? { bcc: addresses("Bcc") } : {}) };

}

/** Text/plain bodies of a Gmail message resource (format=full: a MIME tree with base64url bodies). */
function gmailText(part: any): string {
  if (!part) return "";
  if (String(part.mimeType ?? "").startsWith("text/plain") && part.body?.data) return Buffer.from(String(part.body.data), "base64url").toString("utf8");
  for (const p of part.parts ?? []) { const t = gmailText(p); if (t) return t; }
  return "";
}

type Get = (url: string, headers?: Record<string, string>) => Promise<{ status: number; json: any }>;

export const addrSet = (list: string[]) => [...new Set(list.flatMap((x) => String(x).split(",")).map(normAddr).filter(Boolean))].sort().join(",");
/**
 * After users.messages.send: the message `id` must be in the mailbox, labelled SENT, sent to exactly the approved
 * recipients (its To and Cc headers), in the expected conversation (threadId, for a reply), with exactly the approved
 * text — the Gmail API adds nothing to a raw message, so one more sentence is a difference, not a signature.
 */
export async function proveGmailSent(get: Get, url: (path: string) => string, id: string, approved: MailText, expect: GmailExpectations = {}): Promise<Proof> {
  const fingerprint = mailFingerprint(approved);
  if (!id) return { state: "unchecked", fingerprint, detail: "no message id" };
  try {
    const r = await get(url(`/messages/${encodeURIComponent(id)}?format=full`));
    if (r.status === 404) return { state: "missing", fingerprint };
    if (r.status >= 400) return { state: "unchecked", fingerprint, detail: `HTTP ${r.status}` };
    const labels: string[] = Array.isArray(r.json?.labelIds) ? r.json.labelIds : [];
    if (!labels.includes("SENT")) return { state: "missing", fingerprint, detail: "not labelled SENT" };
    const body = gmailText(r.json?.payload);
    const headers: { name?: string; value?: string }[] = Array.isArray(r.json?.payload?.headers) ? r.json.payload.headers : [];
    const header = (n: string) => headers.filter((h) => String(h.name ?? "").toLowerCase() === n).map((h) => String(h.value ?? ""));
    const sentTo = header("to");
    const differs = (detail: string, sent: MailText = { ...approved, body }): Proof => ({ state: "differs", fingerprint, sentFingerprint: mailFingerprint(sent), detail });
    if (addrSet(sentTo) !== addrSet(approved.to) || addrSet(header("cc")) !== addrSet(expect.cc ?? [])) return differs("recipients", { ...approved, to: [...sentTo, ...header("cc")], body });
    if (r.json?.id !== id) return differs("message id");
    if (expect.bcc?.length && !header("bcc").length)
      return { state: "unchecked", fingerprint, detail: "blind copies unavailable in sent copy" };
    if (addrSet(header("bcc")) !== addrSet(expect.bcc ?? [])) return differs("blind copies");
    const subjects = header("subject");
    const subject = decodeWords(subjects[0] ?? "").trim();
    if (subjects.length > 1 || subject !== approved.subject.trim()) return differs("subject", { ...approved, subject, body });
    if (expect.threadId && String(r.json?.threadId ?? "") !== expect.threadId) return differs("conversation");
    if (normBody(body) !== normBody(approved.body)) return differs("text");
    // Our MIME writer always emits one text part followed by each approved attachment.
    // Fetch separate Gmail attachment bodies only for the expected files (bounded on upload).
    const parts = Array.isArray(r.json?.payload?.parts) ? r.json.payload.parts : [];
    const files = expect.files ?? [];
    if (parts.length !== (files.length ? files.length + 1 : 0)) return differs("attachments");
    for (const [i, file] of files.entries()) {
      const part = parts[i + 1];
      if (decodeWords(String(part.filename ?? "")) !== file.name || part.body?.size !== file.data.length) return differs("attachment metadata");
      let data = part.body?.data;
      if (part.body?.attachmentId) {
        const response = await get(url(`/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(String(part.body.attachmentId))}`));
        if (response.status !== 200) return { state: "unchecked", fingerprint, detail: "attachment unavailable" };
        data = response.json?.data;
      }
      if (typeof data !== "string" || !Buffer.from(data, "base64url").equals(file.data)) return differs("attachment content");
    }
    return { state: "verified", fingerprint };
  } catch (err) { return { state: "unchecked", fingerprint, detail: (err as Error).message }; }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const proofWaitMs = () => Number(process.env.MAIL_PROOF_WAIT_MS ?? 1500);

/** After sendMail (saveToSentItems): the newest mails of "sentitems" with the same subject and recipients. */
export async function proveOutlookSent(get: Get, url: (path: string) => string, approved: MailText, tries = 3): Promise<Proof> {
  const fingerprint = mailFingerprint(approved);
  const want = [...new Set(approved.to.map(normAddr))];
  const qs = new URLSearchParams({ $top: "10", $orderby: "sentDateTime desc", $select: "subject,toRecipients,body,sentDateTime" });
  for (let i = 0; i < tries; i++) {
    if (i) await wait(proofWaitMs());
    try {
      // Prefer: outlook.body-content-type="text" returns bodies as text (https://learn.microsoft.com/en-us/graph/api/message-get).
      const r = await get(url(`/mailFolders/sentitems/messages?${qs}`), { prefer: 'outlook.body-content-type="text"' });
      if (r.status >= 400) return { state: "unchecked", fingerprint, detail: `HTTP ${r.status}` };
      const list: any[] = Array.isArray(r.json?.value) ? r.json.value : [];
      const hit = list.find((m) => String(m.subject ?? "").trim() === approved.subject.trim() && want.every((w) => (m.toRecipients ?? []).some((x: any) => normAddr(String(x?.emailAddress?.address ?? "")) === w)));
      if (!hit) continue;
      const body = String(hit.body?.content ?? "");
      return normBody(body).includes(normBody(approved.body)) ? { state: "verified", fingerprint } : { state: "differs", fingerprint, sentFingerprint: mailFingerprint({ ...approved, body }) };
    } catch (err) { return { state: "unchecked", fingerprint, detail: (err as Error).message }; }
  }
  return { state: "missing", fingerprint };
}

/** The line for the bot's result, and — when it did not check out — a notice in its chat and an audit line for the owner. */
export function reportProof(botId: string, account: string, proof: Proof): string {
  if (proof.state === "verified") return ` Checked afterwards: it is in the mailbox's sent mail, with exactly the approved text (fingerprint ${proof.fingerprint}).`;
  if (proof.state === "unchecked") return ` It could not be checked in the sent mail afterwards (${proof.detail ?? "no answer"}); fingerprint of the approved text: ${proof.fingerprint}.`;
  const bot = bots.byId(botId);
  if (bot) {
    const loc = users.localeOf(bot.userId);
    const text = proof.state === "missing"
      ? tr(loc, "Email check: the email {bot} sent from {account} is not in its sent mail. Look in the mailbox before sending it again (fingerprint {fp}).", { bot: bot.name, account, fp: proof.fingerprint })
      : tr(loc, "Email check: the email {bot} sent from {account} is not exactly the approved text (approved {fp}, sent {sent}). Look at it in the sent mail.", { bot: bot.name, account, fp: proof.fingerprint, sent: proof.sentFingerprint ?? "?" });
    rows.append(bot, { kind: "notice", tone: "warn", text });
    audit(bot.userId, "apps", `${bot.name}: email check ${proof.state} (${account}, ${proof.fingerprint})`, bot.id);
  }
  return proof.state === "missing"
    ? ` WARNING: it is not in the mailbox's sent mail (fingerprint ${proof.fingerprint}). The owner was told. Do not send it again before they have looked.`
    : ` WARNING: the copy in the sent mail differs from what was approved${proof.detail ? ` (${proof.detail})` : ""} (approved ${proof.fingerprint}, sent ${proof.sentFingerprint}). The owner was told.`;
}
