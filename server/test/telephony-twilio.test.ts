import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { WebSocket } from "ws";

// Telephony (docs/TELEPHONIE.md): a bot's own Twilio number as a channel (bot_channels, kind "twilio"), signed Twilio
// webhooks, a live call over Media Streams, calls and SMS to other people behind the floor and the owner's rules, STOP,
// SMS as a contact channel (access codes, link code), approvals answered on the phone.
// Twilio and the speech services are local FAKES recording every request; no real call or SMS is ever made.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-tel-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.ALLOW_PRIVATE_FETCH = "1";
for (const k of ["OPENAI_API_KEY", "HOSTED_MODE", "PUBLIC_URL"]) delete process.env[k];

const wav = (samples: number, rate = 24000, amp = 6000) => {
  const bytes = samples * 2;
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + bytes, 4); h.write("WAVE", 8); h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(bytes, 40);
  const d = Buffer.alloc(bytes);
  for (let i = 0; i < samples; i++) d.writeInt16LE(Math.round(Math.sin(i / 5) * amp), i * 2);
  return Buffer.concat([h, d]);
};
interface Seen { method: string; url: string; headers: IncomingMessage["headers"]; body: string }
const twilioSeen: Seen[] = [];
const server = (seen: Seen[], handle: (req: IncomingMessage, res: ServerResponse, body: string) => void) => createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const ch of req) chunks.push(ch as Buffer);
  const body = Buffer.concat(chunks).toString();
  seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
  handle(req, res, body);
});
const SID = "AC" + "1".repeat(32);
const TOKEN = "fake-auth-token-for-tests";
const PN = "PN" + "2".repeat(32);
const twilio = server(twilioSeen, (req, res) => {
  res.setHeader("content-type", "application/json");
  const u = req.url!;
  if (req.headers.authorization !== `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`) { res.statusCode = 401; res.end(JSON.stringify({ message: "Authenticate" })); return; }
  if (u.includes("/IncomingPhoneNumbers.json?") && req.method === "GET") {
    const asked = new URL(u, "http://x").searchParams.get("PhoneNumber");
    res.end(JSON.stringify({ incoming_phone_numbers: asked === "+33100000001" ? [{ sid: PN, phone_number: "+33100000001", friendly_name: "Ligne Juno", capabilities: { voice: true, sms: true } }] : [] })); return;
  }
  if (u.endsWith("/Calls.json")) { res.statusCode = 201; res.end(JSON.stringify({ sid: "CA" + String(twilioSeen.length).padStart(32, "0"), status: "queued" })); return; }
  if (u.endsWith("/Messages.json")) { res.statusCode = 201; res.end(JSON.stringify({ sid: "SM" + String(twilioSeen.length).padStart(32, "0") })); return; }
  res.end(JSON.stringify({ sid: "ok" }));
});
const speechSeen: Seen[] = [];
let heard = "Bonjour, je voudrais un rendez-vous."; // what the caller says
const speech = server(speechSeen, (req, res) => {
  if (req.url === "/inference") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ text: heard })); return; }
  if (req.url === "/synthesize") { res.setHeader("content-type", "audio/wav"); res.end(wav(2400)); return; }
  if (req.url === "/voices") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ "fr_FR-siwis-medium": {} })); return; }
  res.statusCode = 404; res.end();
});
for (const s of [twilio, speech]) await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
const port = (s: ReturnType<typeof createServer>) => (s.address() as { port: number }).port;
process.env.TWILIO_API_BASE = `http://127.0.0.1:${port(twilio)}`;
process.env.VOICE_STT_URL = `http://127.0.0.1:${port(speech)}`;
process.env.VOICE_TTS_URL = `http://127.0.0.1:${port(speech)}`;
process.env.VOICE_STT_PROVIDER = "whisper-cpp";
process.env.VOICE_TTS_PROVIDER = "piper";
process.env.PHONE_SILENCE_WARN_MS = "600000";

const { api } = await import("../src/routes.js");
const { initComputer } = await import("../src/computer.js");
const { approvals, bots, rows, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { mulawEncode, mulawDecode, parseWav, resample, wavToPhoneFrames, linearToMulaw, mulawToLinear } = await import("../src/telephony/audio.js");
const { PhoneBridge, phonePhrases } = await import("../src/telephony/phonebridge.js");
const { phoneUpgrade, startTelephony } = await import("../src/telephony/index.js");
const { telephonyTools, telephonyOffered } = await import("../src/telephony/tools.js");
const { configureTwilioNumber, validTwilioSignature, webhookUrl } = await import("../src/telephony/twilio.js");
const { localClock, phoneLog } = await import("../src/telephony/phonestore.js");
const { approvalCallDeps, callOwnerForApproval } = await import("../src/telephony/approvalcall.js");
const { irreversibility } = await import("../src/agent/irreversible.js");
const { phoneChecker } = await import("../src/audiencecheck.js");
const { access } = await import("../src/channelaccess.js");
const { registerProvider } = await import("../src/llm/index.js");
const { checkOutsideChannel, checkOutsideTurn, plantOwnerData, outsideAnswer, asked, until, ASK } = await import("./outside-checks.js");
import type { TurnRequest } from "../src/llm/types.js";
await initComputer();
startTelephony();

const line = createServer();
line.on("upgrade", (req, socket, head) => { if (!phoneUpgrade(req, socket, head)) socket.destroy(); });
await new Promise<void>((r) => line.listen(0, "127.0.0.1", () => r()));
after(() => { for (const s of [twilio, speech, line]) { s.closeAllConnections(); s.close(); } });

const lea = users.create("lea-tel@example.com", "Léa", hashPassword("mot-de-passe-test"), "fr");
const max = users.create("max-tel@example.com", "Max", hashPassword("mot-de-passe-test"), "en");
const cookieOf = (id: string) => `${SESSION_COOKIE}=${createSession(id).token}`;
const leaCookie = cookieOf(lea.id), maxCookie = cookieOf(max.id);
async function call(method: string, url: string, body?: unknown, as = leaCookie) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: as }, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
/** What Twilio sends: the form, signed with the Auth Token (computed here independently of the server's code). */
function sign(url: string, params: Record<string, string>, token = TOKEN) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", token).update(data).digest("base64");
}
async function hook(pathAndQuery: string, params: Record<string, string>, signature?: string) {
  const url = `${webhookUrl("")}${pathAndQuery}`.replace("/api/telephony/", "/api/telephony/");
  const res = await api.request(`/telephony/${pathAndQuery}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature ?? sign(url, params) }, body: new URLSearchParams(params).toString() });
  return { status: res.status, text: await res.text() };
}
let botId = "";
const ctx = (extra: Record<string, unknown> = {}) => ({ bot: bots.byId(botId)!, user: users.byId(lea.id)!, depth: 0, signal: new AbortController().signal, thread: 0, ...extra }) as any;
const tool = (name: string) => telephonyTools.find((t) => t.spec.name === name)!;
const formOf = (s: Seen) => new URLSearchParams(s.body);
/** Waits (3 s at most) for an SMS sent to Twilio after index `from` (replies leave a moment after the webhook answered). */
async function smsAfter(from: number): Promise<Seen> {
  for (let i = 0; i < 60; i++) { const s = twilioSeen.slice(from).find((x) => x.url.endsWith("/Messages.json")); if (s) return s; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error("no SMS was sent");
}
/** A Monday at 11:00 in Paris, and a Sunday. */
const MONDAY_11 = Date.UTC(2026, 11, 7, 10, 0);

test("μ-law and resampling: G.711 round trip, WAV parsing, 20 ms frames", () => {
  for (const v of [0, 100, -100, 1000, -5000, 20000, -32768, 32767]) assert.ok(Math.abs(mulawToLinear(linearToMulaw(v)) - v) <= Math.max(16, Math.abs(v) * 0.07), `round trip ${v}`);
  assert.equal(linearToMulaw(0), 0xff, "silence is 0xFF in μ-law");
  const pcm = new Int16Array([0, 1000, -1000, 8000]);
  assert.equal(mulawDecode(mulawEncode(pcm)).length, 4);
  assert.equal(resample(new Int16Array(160), 8000, 16000).length, 320);
  const w = parseWav(wav(2400, 24000))!;
  assert.equal(w.rate, 24000);
  assert.equal(w.pcm.length, 2400);
  const frames = wavToPhoneFrames(wav(2400, 24000));
  assert.equal(frames.length, 5, "0.1 s at 8 kHz = 800 bytes = 5 frames of 160");
  assert.equal(Buffer.from(frames[0], "base64").length, 160);
  assert.deepEqual(wavToPhoneFrames(Buffer.from("not a wav")), []);
});

test("the phone bridge: caller audio → speech-to-text → the bot; its reply → μ-law frames and a mark; barge-in → clear", async () => {
  const sent: any[] = [];
  const said: string[] = [];
  const tone = (ms: number, amp: number) => { const n = (ms / 1000) * 8000; const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.sin(i / 3) * amp); return p; };
  const frames = (pcm: Int16Array) => { const b = mulawEncode(pcm); const out: string[] = []; for (let i = 0; i < b.length; i += 160) out.push(b.subarray(i, i + 160).toString("base64")); return out; };
  const bridge = new PhoneBridge({
    send: (m) => sent.push(m), stt: async () => "Bonjour, je voudrais un rendez-vous.", tts: async () => wav(4800), submit: (t) => said.push(t),
    interrupt: () => {}, botBusy: () => false, phrases: phonePhrases("fr"),
  });
  bridge.onTwilio({ event: "start", start: { streamSid: "MZ1", callSid: "CA1" } });
  for (const p of [...frames(tone(700, 9000)), ...frames(tone(1200, 0))]) bridge.onTwilio({ event: "media", media: { track: "inbound", payload: p } });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(said, ["Bonjour, je voudrais un rendez-vous."]);
  bridge.session.botText(5, "Bien sûr. Quel jour vous arrange ?", false);
  await bridge.session.idle();
  const media = sent.filter((m) => m.event === "media");
  assert.ok(media.length >= 10, "the reply goes out as 20 ms μ-law frames");
  assert.ok(media.every((m) => m.streamSid === "MZ1" && Buffer.from(m.media.payload, "base64").length <= 160));
  const marks = sent.filter((m) => m.event === "mark");
  assert.equal(marks.length, 2, "one mark after each sentence");
  assert.ok(bridge.session.speaking, "not played yet");
  // The caller speaks over the bot: Twilio is told to drop what it has queued.
  for (const p of frames(tone(600, 12000))) bridge.onTwilio({ event: "media", media: { track: "inbound", payload: p } });
  assert.ok(sent.some((m) => m.event === "clear" && m.streamSid === "MZ1"), "barge-in clears Twilio's buffer");
  assert.equal(bridge.onTwilio({ event: "stop" }), "stop");
  bridge.close();
});

test("the bot's number is a channel: account checked with Twilio, secrets never sent back, one number per bot, webhooks", async () => {
  botId = (await call("POST", "/bots", { name: "Juno" })).json.bot.id;
  assert.ok(botId);
  const put = (body: unknown, bot = botId, as = leaCookie) => call("PUT", `/bots/${bot}/channels/twilio`, body, as);
  assert.match((await put({ accountSid: "AC12", secret: "x", number: "+33100000001" })).json.error, /Account SID/);
  assert.match((await put({ accountSid: SID, username: "SK" + "3".repeat(32), secret: "sk-secret", number: "+33100000001" })).json.error, /Auth Token/, "an API key needs the Auth Token for signatures");
  assert.match((await put({ accountSid: SID, secret: "wrong-token", number: "+33100000001" })).json.error, /Twilio/, "Twilio refuses the key: nothing saved");
  assert.match((await put({ accountSid: SID, secret: TOKEN, number: "+33100000002" })).json.error, /pas dans ce compte|not in this Twilio account/);
  assert.equal((await call("GET", `/bots/${botId}/channels`)).json.twilio.connected, false);
  const saved = await put({ accountSid: SID, secret: TOKEN, number: "+33 1 00 00 00 01", sms: true, voice: true });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.twilio.connected, true);
  assert.equal(saved.json.twilio.number, "+33100000001");
  assert.ok(!saved.text.includes(TOKEN), "the secret is never sent back");
  assert.equal(saved.json.twilio.webhooksSet, false, "PUBLIC_URL is not public https here: the webhooks are left to set by hand");
  assert.equal(saved.json.twilio.webhooks.sms, "http://localhost:8787/api/telephony/twilio/sms");
  assert.match(saved.json.twilio.linkCode, /^[A-Z0-9]{8}$/);
  assert.equal(saved.json.whatsapp.connected, false, "the QR WhatsApp channel is untouched");
  assert.equal(twilioSeen.at(-1)!.url, `/2010-04-01/Accounts/${SID}/IncomingPhoneNumbers.json?PhoneNumber=%2B33100000001&PageSize=5`);
  // Another account cannot read or change Léa's bot's channels, nor use her number for its own bot.
  const maxBot = (await call("POST", "/bots", { name: "Nox" }, maxCookie)).json.bot.id;
  assert.ok([403, 404].includes((await call("GET", `/bots/${botId}/channels`, undefined, maxCookie)).status));
  assert.ok([403, 404].includes((await put({ accountSid: SID, secret: TOKEN, number: "+33100000001" }, botId, maxCookie)).status));
  assert.match((await put({ accountSid: SID, secret: TOKEN, number: "+33100000001" }, maxBot, maxCookie)).json.error, /autre bot|another bot/, "a number serves one bot");
  assert.ok(telephonyOffered(botId, "phone_call") && telephonyOffered(botId, "sms_send") && !telephonyOffered(botId, "whatsapp_send"));
  assert.equal(telephonyOffered(maxBot, "phone_call"), false, "a bot without a number is not offered the tools");
  // What Sklubot sets on the number when the server has a public https address (the documented Twilio request).
  await configureTwilioNumber({ accountSid: SID, username: SID, secret: TOKEN, authToken: TOKEN }, PN);
  const set = formOf(twilioSeen.at(-1)!);
  assert.equal(twilioSeen.at(-1)!.url, `/2010-04-01/Accounts/${SID}/IncomingPhoneNumbers/${PN}.json`);
  assert.equal(set.get("VoiceUrl"), "http://localhost:8787/api/telephony/twilio/voice");
  assert.equal(set.get("SmsUrl"), "http://localhost:8787/api/telephony/twilio/sms");
  assert.equal(set.get("StatusCallback"), "http://localhost:8787/api/telephony/twilio/status");
  // Settings → Telephony lists the line, per account.
  assert.deepEqual((await call("GET", "/telephony")).json.lines.map((l: any) => [l.botId, l.number]), [[botId, "+33100000001"]]);
  assert.deepEqual((await call("GET", "/telephony", undefined, maxCookie)).json.lines, []);
});

test("rules: hours in the owner's time zone, caps, do-not-call list", async () => {
  assert.deepEqual(localClock(MONDAY_11, "Europe/Paris"), { day: 1, hhmm: "11:00" });
  assert.match((await call("PUT", "/telephony/rules", { start: "25:00" })).json.error, /HH:MM/);
  const r = await call("PUT", "/telephony/rules", { ownerNumber: "+33 6 00 00 00 01", maxCallsPerDay: 2, start: "00:00", end: "23:59", days: [1, 2, 3, 4, 5, 6, 7] });
  assert.equal(r.json.rules.ownerNumber, "+33600000001");
  assert.equal((await call("POST", "/telephony/dnc", { number: "+33 6 99 99 99 99", note: "a demandé" })).json.dnc[0].number, "+33699999999");
});

test("phone_call: the floor every time (strict, single use, irreversible); refused on the do-not-call list; the documented Twilio call", async () => {
  const t = tool("phone_call");
  const g = t.gate!({ to: "+33612345678", purpose: "Confirmer le rendez-vous" }, { botId, tainted: false })!;
  assert.equal(g.strict, true);
  assert.equal(g.once, true);
  assert.equal(irreversibility({ builtin: new Map([["phone_call", t]]), remote: new Map() } as any, "phone_call", {})?.kind, "send");
  const refused = await t.run({ to: "+33699999999", purpose: "x" }, ctx());
  assert.equal(refused.isError, true);
  assert.match(String(refused.content), /do-not-call/);
  const before = twilioSeen.length;
  const out = await t.run({ to: "+33 6 12 34 56 78", purpose: "Confirmer le rendez-vous de jeudi" }, ctx());
  assert.equal(out.isError, undefined, String(out.content));
  const req = twilioSeen.slice(before).find((s) => s.url.endsWith("/Calls.json"))!;
  const f = formOf(req);
  assert.equal(f.get("To"), "+33612345678");
  assert.equal(f.get("From"), "+33100000001", "from the bot's own line");
  assert.equal(f.get("TimeLimit"), "600");
  assert.equal(f.get("StatusCallback"), "http://localhost:8787/api/telephony/twilio/status");
  assert.match(f.get("Twiml")!, /<Connect><Stream url="ws:\/\/localhost:8787\/api\/telephony\/twilio\/stream"><Parameter name="token" value="[\w-]{20,}"\/><\/Stream><\/Connect>/);
  // The day's cap (2) counts this call; another one passes, the third is refused.
  assert.equal((await t.run({ to: "+33612345679", purpose: "y" }, ctx())).isError, undefined);
  const capped = await t.run({ to: "+33612345670", purpose: "z" }, ctx());
  assert.match(String(capped.content), /cap of calls/);
  // Status callback: signed, updates the log; an unsigned one is refused.
  const sid = "CA" + String(twilioSeen.indexOf(req) + 1).padStart(32, "0");
  assert.equal((await hook("twilio/status", { CallSid: sid, CallStatus: "no-answer", AccountSid: SID }, "bad")).status, 403);
  assert.equal((await hook("twilio/status", { CallSid: sid, CallStatus: "no-answer", AccountSid: SID })).status, 204);
  assert.equal(phoneLog.bySid(sid)?.status, "no-answer");
});

test("outside the allowed hours, no call and no SMS to other people", async () => {
  await call("PUT", "/telephony/rules", { start: "10:00", end: "20:00", days: [1, 2, 3, 4, 5], maxCallsPerDay: 10 });
  const { refusalFor } = await import("../src/telephony/phonestore.js");
  assert.equal(refusalFor(lea.id, "+33612345611", "sms", 0, MONDAY_11), null);
  assert.match(refusalFor(lea.id, "+33612345611", "call", 0, MONDAY_11 + 12 * 3600_000)!, /Outside the hours/);
  assert.match(refusalFor(lea.id, "+33612345611", "sms", 0, MONDAY_11 - 24 * 3600_000)!, /Outside the hours/, "Sunday");
  assert.equal(refusalFor(lea.id, "+33600000001", "call", 0, MONDAY_11 + 12 * 3600_000), null, "the owner's own number is theirs to choose");
  await call("PUT", "/telephony/rules", { start: "00:00", end: "23:59", days: [1, 2, 3, 4, 5, 6, 7] });
});

test("incoming call: signature checked, then a one-time stream ticket; the line greets with the legal notice in the bot's voice", async () => {
  const params = { CallSid: "CA" + "7".repeat(32), From: "+33655555555", To: "+33100000001", AccountSid: SID };
  assert.equal((await hook("twilio/voice", params, "forged")).status, 403, "unsigned: refused");
  assert.equal((await hook("twilio/voice", { ...params, AccountSid: "AC" + "9".repeat(32) })).status, 403, "another account's request");
  assert.equal((await hook("twilio/voice", params, sign(`${webhookUrl("")}twilio/voice`, params, "someone-elses-token"))).status, 403, "signed with another Auth Token");
  assert.equal((await hook("twilio/voice", { ...params, To: "+33100000077" })).status, 403, "a number no bot has");
  const ok = await hook("twilio/voice", params);
  assert.equal(ok.status, 200);
  const token = /<Parameter name="token" value="([\w-]+)"\/>/.exec(ok.text)?.[1];
  assert.ok(token, ok.text);
  const ws = new WebSocket(`ws://127.0.0.1:${port(line)}/api/telephony/twilio/stream`);
  const got: any[] = [];
  ws.on("message", (d) => got.push(JSON.parse(String(d))));
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ event: "connected" }));
  ws.send(JSON.stringify({ event: "start", start: { streamSid: "MZ9", callSid: params.CallSid, customParameters: { token } } }));
  for (let i = 0; i < 50 && got.filter((m) => m.event === "mark").length < 2; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(got.some((m) => m.event === "media" && m.streamSid === "MZ9"), "the greeting is played");
  const spoken = speechSeen.filter((s) => s.url === "/synthesize").map((s) => JSON.parse(s.body).text).join(" ");
  assert.match(spoken, /assistant IA/, spoken);
  assert.match(spoken, /transcrit/);
  const b = bots.byId(botId)!;
  const head = rows.list(b.id, b.generation).map((r: any) => r.body).find((x: any) => x.kind === "message" && /Appel de \+33655555555/.test(x.text));
  assert.ok(head, "the call has its own thread in the bot's chat");
  ws.send(JSON.stringify({ event: "stop" }));
  await new Promise((r) => ws.on("close", r));
  await new Promise((r) => setTimeout(r, 50));
  const ended = rows.list(b.id, b.generation).map((r: any) => r.body).find((x: any) => x.kind === "event" && x.call?.phase === "ended");
  assert.ok(ended, "the call card is closed");
  assert.equal(phoneLog.bySid(params.CallSid)?.status, "completed");
  // The ticket was used once: the same stream cannot be opened again.
  const again = new WebSocket(`ws://127.0.0.1:${port(line)}/api/telephony/twilio/stream`);
  await new Promise((r) => again.on("open", r));
  again.send(JSON.stringify({ event: "start", start: { streamSid: "MZ10", callSid: params.CallSid, customParameters: { token } } }));
  const code = await new Promise<number>((r) => again.on("close", (c) => r(c)));
  assert.equal(code, 4403);
});

test("SMS: STOP honoured at once; a stranger gets an access code; the owner's SMS count only when turned on", async () => {
  const base = { To: "+33100000001", AccountSid: SID };
  const stop = await hook("twilio/sms", { ...base, From: "+33644444444", Body: "STOP", MessageSid: "SM1" });
  assert.match(stop.text, /<Message>.*START/);
  const refused = await tool("sms_send").run({ to: "+33644444444", text: "Bonjour" }, ctx());
  assert.match(String(refused.content), /STOP/);
  const before = twilioSeen.length;
  await hook("twilio/sms", { ...base, From: "+33633333333", Body: "Bonjour, c'est pour un devis", MessageSid: "SM2" });
  const code = await smsAfter(before);
  assert.ok(code, "a reply SMS went out");
  assert.equal(formOf(code!).get("To"), "+33633333333");
  assert.match(formOf(code!).get("Body")!, /code/);
  assert.equal(access.list(botId).find((c: any) => c.externalId === "+33633333333")?.status, "pending");
  // The owner links their mobile with the code shown on the screen.
  const linkCode = (await call("GET", `/bots/${botId}/channels`)).json.twilio.linkCode;
  const l0 = twilioSeen.length;
  await hook("twilio/sms", { ...base, From: "+33600000001", Body: linkCode, MessageSid: "SM2b" });
  assert.match(formOf(await smsAfter(l0)).get("Body")!, /Juno/);
  assert.equal((await call("GET", `/bots/${botId}/channels`)).json.twilio.linked, true);
  const n = twilioSeen.length;
  await hook("twilio/sms", { ...base, From: "+33600000001", Body: "!etat", MessageSid: "SM3" });
  assert.match(formOf(await smsAfter(n)).get("Body")!, /Réglages → Téléphonie/, "off by default: the sender of an SMS can be faked");
  await call("PUT", "/telephony/rules", { ownerSmsCommands: true });
  const m = twilioSeen.length;
  await hook("twilio/sms", { ...base, From: "+33600000001", Body: "!etat", MessageSid: "SM4" });
  assert.match(formOf(await smsAfter(m)).get("Body")!, /Juno/);
  // A stranger who sends the old link code is not linked: the code was used once.
  const before2 = twilioSeen.length;
  await hook("twilio/sms", { ...base, From: "+33622222222", Body: linkCode, MessageSid: "SM5" });
  assert.match(formOf(await smsAfter(before2)).get("Body")!, /code/);
  assert.equal(access.list(botId).find((c: any) => c.externalId === "+33622222222")?.status, "pending");
  // sms_send: the floor, signed as the owner's AI assistant.
  const s = tool("sms_send");
  assert.equal(s.gate!({ to: "+33612345678", text: "x" }, { botId, tainted: false })!.strict, true);
  const k = twilioSeen.length;
  assert.equal((await s.run({ to: "+33612345678", text: "Votre rendez-vous est confirmé." }, ctx())).isError, undefined);
  assert.match(formOf(await smsAfter(k)).get("Body")!, /Votre rendez-vous est confirmé\.\n— Juno, assistant IA de Léa/);
});

// The scripted model answers as a real one does: piece by piece, so the call starts reading before the end.
const turns: TurnRequest[] = [];
const PURPOSE = "réserver une table pour quatre personnes jeudi soir à vingt heures au nom de Martin";
registerProvider({ id: "script", label: "Scripted", models: ["script-1"], available: () => true, async runTurn(req) {
  turns.push(req);
  const text = outsideAnswer(req) ?? (JSON.stringify(req.messages.at(-1)).includes("say, in one or two short spoken sentences, why you are calling") ? `Je vous appelle pour ${PURPOSE}.` : "Entendu.");
  for (const piece of text.match(/.{1,12}/gs) ?? []) { req.onText?.(piece); await new Promise((r) => setTimeout(r, asked(req) ? 120 : 5)); }
  return { content: [{ type: "text", text }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
} });

test("SMS, an outside person's thread: none of the owner's tools or notes, a reply that quotes one waits for the owner (agent/outsiders.ts)", async () => {
  bots.patch(botId, { model: "script:script-1" });
  const from = "+33633333333";
  assert.ok(access.approve(bots.byId(botId)!, access.list(botId).find((c) => c.externalId === from)!.code!));
  await checkOutsideChannel({ botId, seen: turns, wire: () => twilioSeen.filter((s) => s.url.endsWith("/Messages.json")).map((s) => formOf(s).get("Body")),
    ask: () => hook("twilio/sms", { To: "+33100000001", AccountSid: SID, From: from, Body: ASK, MessageSid: "SM20" }) });
});

test("a phone call: the caller's turn holds none of the owner's tools or notes; a sentence that quotes one is not read out", async (t) => {
  t.after(() => { heard = "Bonjour, je voudrais un rendez-vous."; });
  plantOwnerData(botId);
  heard = ASK;
  const params = { CallSid: "CA" + "8".repeat(32), From: "+33655555556", To: "+33100000001", AccountSid: SID };
  const token = /<Parameter name="token" value="([\w-]+)"\/>/.exec((await hook("twilio/voice", params)).text)![1];
  const ws = new WebSocket(`ws://127.0.0.1:${port(line)}/api/telephony/twilio/stream`);
  t.after(() => ws.terminate());
  await new Promise((r) => ws.on("open", r));
  const spokenFrom = speechSeen.length, n = turns.length;
  const spoken = () => speechSeen.slice(spokenFrom).filter((s) => s.url === "/synthesize").map((s) => JSON.parse(s.body).text as string);
  ws.send(JSON.stringify({ event: "start", start: { streamSid: "MZ20", callSid: params.CallSid, customParameters: { token } } }));
  await until(() => spoken().some((t) => /transcrit/.test(t)), "the greeting");
  const tone = (ms: number, amp: number) => { const p = new Int16Array(ms * 8); for (let i = 0; i < p.length; i++) p[i] = Math.round(Math.sin(i / 3) * amp); return mulawEncode(p); };
  for (const b of [tone(700, 9000), tone(1200, 0)]) for (let i = 0; i < b.length; i += 160) ws.send(JSON.stringify({ event: "media", media: { track: "inbound", payload: b.subarray(i, i + 160).toString("base64") } }));
  const req = await until(() => turns.slice(n).find(asked), "the caller's turn");
  checkOutsideTurn(req, botId);
  await until(() => spoken().some((t) => /je dois vérifier avec Léa/.test(t)), `the caller is told (${spoken().join(" | ")})`);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(spoken().some((t) => /Voici ce que je sais/.test(t)), "what holds nothing private is read out as it comes");
  assert.ok(!/62|Dupont/.test(spoken().join(" ")), `the note is not read out: ${spoken().join(" | ")}`);
  const b = bots.byId(botId)!;
  const head = rows.list(b.id, b.generation).filter((r) => r.body.kind === "message" && /Appel de \+33655555556/.test(r.body.text)).at(-1)!;
  const inCall = await until(() => rows.list(b.id, b.generation, 200, undefined, head.seq).find((r) => r.body.kind === "notice" && /au téléphone/.test(r.body.text)), "the owner's notice in the call's thread");
  assert.match(inCall.body.kind === "notice" ? inCall.body.text : "", /mémoire privée/);
  ws.send(JSON.stringify({ event: "stop" }));
  await new Promise((r) => ws.on("close", r));
});

test("a call the bot places: it says why it calls, in the words the owner approved; the owner's other words stay out", async (t) => {
  await call("PUT", "/telephony/rules", { maxCallsPerDay: 20 });
  const b = bots.byId(botId)!;
  rows.append(b, { kind: "message", role: "user", text: `Appelle le restaurant pour ${PURPOSE}, et ne leur dis surtout pas que nous fêtons la signature du contrat Dupont` });
  const before = twilioSeen.length;
  const out = await tool("phone_call").run({ to: "+33612345677", purpose: PURPOSE }, ctx());
  assert.equal(out.isError, undefined, String(out.content));
  const req = await until(() => twilioSeen.slice(before).find((s) => s.url.endsWith("/Calls.json")), "the call");
  const token = /<Parameter name="token" value="([\w-]+)"\/>/.exec(formOf(req).get("Twiml")!)![1], callSid = "CA" + String(twilioSeen.indexOf(req) + 1).padStart(32, "0");
  const ws = new WebSocket(`ws://127.0.0.1:${port(line)}/api/telephony/twilio/stream`);
  t.after(() => ws.terminate());
  await new Promise((r) => ws.on("open", r));
  const from = speechSeen.length;
  const spoken = () => speechSeen.slice(from).filter((s) => s.url === "/synthesize").map((s) => JSON.parse(s.body).text as string);
  ws.send(JSON.stringify({ event: "start", start: { streamSid: "MZ30", callSid, customParameters: { token } } }));
  await until(() => spoken().some((x) => /au nom de Martin|je dois vérifier/.test(x)), `why it calls (${spoken().join(" | ")})`);
  await new Promise((r) => setTimeout(r, 300));
  assert.match(spoken().join(" "), /réserver une table pour quatre personnes jeudi soir/, spoken().join(" | "));
  assert.doesNotMatch(spoken().join(" "), /je dois vérifier/, spoken().join(" | "));
  const check = phoneChecker(bots.byId(botId)!, rows.list(botId, b.generation).filter((r) => r.body.kind === "message" && /Appel vers \+33612345677|\+33612345677/.test(r.body.text)).at(-1)!.seq, "+33612345677", PURPOSE);
  assert.match(check("Ne leur dis surtout pas que nous fêtons la signature du contrat.") ?? "", /conversation privée/, "the rest of what the owner wrote is still not said");
  ws.send(JSON.stringify({ event: "stop" }));
  await new Promise((r) => ws.on("close", r));
});

test("approval by phone: only on the call we placed, one-time token, 1 = yes; never for an irreversible card", async () => {
  const b = bots.byId(botId)!;
  const mk = (irreversible: boolean) => {
    const id = "apr_tel" + Math.random().toString(36).slice(2, 8);
    const row = rows.append(b, { kind: "card", card: { type: "approval", approvalId: id, tool: "routine_create", title: "Créer la routine du matin", status: "pending", ...(irreversible ? { irreversible: { kind: "send", reason: "x" } } : {}) } } as any, 0);
    approvals.create(b.id, lea.id, b.generation, row.seq, "routine_create", id);
    return id;
  };
  const decided: [string, boolean][] = [];
  approvalCallDeps.decide = (_u, id, allow) => { decided.push([id, allow]); return true; };
  await assert.rejects(callOwnerForApproval(lea.id, mk(true)), /screen/);
  const id = mk(false);
  const before = twilioSeen.length;
  await callOwnerForApproval(lea.id, id);
  const req = twilioSeen.slice(before).find((s) => s.url.endsWith("/Calls.json"))!;
  const f = formOf(req);
  assert.equal(f.get("To"), "+33600000001", "the owner's own number");
  const twimlText = f.get("Twiml")!;
  assert.match(twimlText, /<Gather input="dtmf speech" numDigits="1"/);
  assert.match(twimlText, /Créer la routine du matin/);
  const token = /approval\?t=([\w-]+)/.exec(twimlText)![1];
  const sid = "CA" + String(twilioSeen.indexOf(req) + 1).padStart(32, "0");
  await assert.rejects(callOwnerForApproval(lea.id, id), /already called/);
  // Another call id with the right token: not the call we placed.
  const wrong = await hook(`twilio/approval?t=${token}`, { CallSid: "CA" + "5".repeat(32), Digits: "1", AccountSid: SID });
  assert.match(wrong.text, /déjà une réponse/);
  assert.deepEqual(decided, []);
  const unclear = await hook(`twilio/approval?t=${token}`, { CallSid: sid, SpeechResult: "oui mais attends", AccountSid: SID });
  assert.match(unclear.text, /<Gather/, `an unclear answer is asked once more: ${unclear.text}`);
  const yes = await hook(`twilio/approval?t=${token}`, { CallSid: sid, Digits: "1", AccountSid: SID });
  assert.match(yes.text, /approuvé/);
  assert.deepEqual(decided, [[id, true]]);
  const replay = await hook(`twilio/approval?t=${token}`, { CallSid: sid, Digits: "2", AccountSid: SID });
  assert.match(replay.text, /déjà une réponse/, "used once");
  assert.equal(decided.length, 1);
  const pos = twilioSeen.length;
  await callOwnerForApproval(lea.id, mk(false));
  const amended = twilioSeen.slice(pos).find(s => s.url.endsWith("/Calls.json"))!;
  const token2 = /approval\?t=([\w-]+)/.exec(formOf(amended).get("Twiml")!)![1];
  const sid2 = "CA" + String(twilioSeen.indexOf(amended) + 1).padStart(32, "0");
  const changed = await hook(`twilio/approval?t=${token2}`, { CallSid: sid2, SpeechResult: "oui, 2000", AccountSid: SID });
  assert.doesNotMatch(changed.text, /<Gather/);
  await hook(`twilio/approval?t=${token2}`, { CallSid: sid2, Digits: "1", AccountSid: SID });
  assert.equal(decided.length, 1, "an amended quantity invalidates the voice ticket");
});

test("the call log lists calls and SMS, per account", async () => {
  const log = (await call("GET", "/telephony/log")).json.log;
  assert.ok(log.some((e: any) => e.channel === "call" && e.direction === "out"));
  assert.ok(log.some((e: any) => e.channel === "sms" && e.direction === "in"));
  assert.deepEqual((await call("GET", "/telephony/log", undefined, maxCookie)).json.log, []);
  // A signature made with Twilio's algorithm matches the server's check.
  assert.ok(validTwilioSignature("t", "https://x.example/a?b=1", { B: "2", A: "1" }, sign("https://x.example/a?b=1", { B: "2", A: "1" }, "t")));
});
