import { coaching, coachingLine } from "../agent/coaching.js";
import { styleLine } from "../botstyle.js";
import { voiceBudgetBlock } from "./budget.js";
import { subscribe } from "../bus.js";
import type { BotRecord, UserRecord } from "../store.js";
import { isXaiModel, openUpstream, RealtimeBridge, realtimeKeyFor, realtimeStatus, recordRealtimeCost, XAI_MINUTE_USD, type Upstream } from "./realtime.js";

/**
 * L167 — a call over the real-time voice model (voice/realtime.ts), wired to the bot: `post` writes the delegated request in
 * the bot's chat (the same function as the classic call's, so secrets spoken aloud are masked and a workspace member's
 * words are theirs), and the bot's next finished answer in the main chat is handed back to the voice model. An approval
 * card the bot asks for meanwhile is announced (answered on the screen only: a voice model never answers an approval). A
 * question card ends the bot's turn: it is the answer to the delegated request, and the person's next words answer it.
 */
export const DELEGATE_TIMEOUT_MS = () => (Number(process.env.REALTIME_DELEGATE_MS) > 0 ? Number(process.env.REALTIME_DELEGATE_MS) : 4 * 60_000);

export interface RealtimeCall { bridge: RealtimeBridge; cancelDelegations(): void; close(): void }

export function startRealtimeCall(o: {
  bot: BotRecord; user: UserRecord; send: (d: string | Buffer) => void;
  /** Posts the words in the bot's chat as the caller's voice message; returns the row's seq. */
  post: (said: string) => number;
  onUserTranscript?: (said: string) => boolean;
  onPartial?: (text: string) => void;
  authorized?: () => boolean;
  /** Tests: a fake upstream instead of OpenAI's socket. */
  upstream?: Upstream;
}): RealtimeCall | null {
  // Effective settings: the account's own choice, or the internal engine (operator Grok key, realtime.ts).
  if (o.authorized?.() === false || voiceBudgetBlock(o.bot.userId, o.bot.id)) return null;
  const s = realtimeStatus(o.bot.userId);
  const key = realtimeKeyFor(s.model, o.bot.userId);
  if (!key && !o.upstream) return null;
  const startedAt = Date.now();
  const upstream: Upstream = o.upstream ?? openUpstream(key!.key, s.model);
  const waiting: { after: number; done: (text: string) => void }[] = [];
  const announced = new Set<string>();
  let closed = false;
  const cancelDelegations = () => {
    for (const w of waiting.splice(0)) w.done("Interrupted. Check the chat before any repeat.");
  };
  const bridge = new RealtimeBridge({
    upstream, send: o.send, requireUserSpeech: true, onUserTranscript: o.onUserTranscript, model: s.model, voice: s.voice, botName: o.bot.name, locale: o.user.locale,
    delivery: [styleLine(o.bot.id), coachingLine(coaching(o.bot.id))].filter(Boolean).join(" "),
    onPartial: text => { if (!closed && o.authorized?.() !== false) o.onPartial?.(text); },
    cost: (usd) => recordRealtimeCost(o.bot.userId, o.bot.id, s.model, usd, key?.payer ?? ""),
    delegate: (request) => new Promise<string>((resolve) => {
      if (closed || o.authorized?.() === false) { resolve("Call access ended."); return; }
      // The next confirmed owner utterance reaches the active turn through submitUserMessage's native
      // steering queue. Its answer belongs to this new listener, never to an abandoned earlier request.
      cancelDelegations();
      const after = o.post(request);
      const entry = { after, done: (text: string) => { clearTimeout(timer); resolve(text); } };
      const timer = setTimeout(() => {
        const i = waiting.indexOf(entry);
        if (i >= 0) waiting.splice(i, 1);
        resolve("The teammate is still working on it; its answer will appear in the chat.");
      }, DELEGATE_TIMEOUT_MS());
      waiting.push(entry);
    }),
  });
  const off = subscribe(o.user.id, (e) => {
    if (closed || bridge.closed || e.type !== "rows" || e.botId !== o.bot.id || o.authorized?.() === false) return;
    for (const r of e.rows) {
      if ((r.thread ?? 0) !== 0) continue;
      if (r.body.kind === "card" && r.body.card.type === "approval" && r.body.card.status === "pending" && !announced.has(r.body.card.approvalId)) {
        announced.add(r.body.card.approvalId);
        bridge.tell("The teammate needs the user's approval on screen. Ask them to review the card there.");
        continue;
      }
      if (r.body.kind === "card" && r.body.card.type === "question" && r.body.card.status === "pending" && r.createdAt >= startedAt && !announced.has(`q${r.seq}`)) {
        const c = r.body.card, w = waiting.find((x) => r.seq > x.after);
        announced.add(`q${r.seq}`);
        const onScreen = "The teammate has a question to read and answer on the screen. Ask them to look at the card there.";
        if (!w) { bridge.tell(onScreen); continue; }
        waiting.splice(waiting.indexOf(w), 1);
        w.done(c.irreversible || c.plan || c.questions?.length ? onScreen : `The teammate asks the user: ${c.question}${c.options.length ? ` Choices: ${c.options.join(", ")}.` : ""} Ask them, then pass on their answer.`);
        continue;
      }
      if (r.body.kind !== "message" || r.body.role !== "assistant" || r.body.streaming || !r.body.text.trim()) continue;
      const w = waiting.find((x) => r.seq > x.after);
      if (!w) continue;
      waiting.splice(waiting.indexOf(w), 1);
      w.done(r.body.text.slice(0, 4000));
    }
  });
  upstream.on("open", () => bridge.start());
  if (o.upstream) bridge.start();
  const call: RealtimeCall = { bridge, cancelDelegations, close: () => {
    if (closed) return; closed = true;
    off(); bridge.close(); for (const w of waiting.splice(0)) w.done("");
    // xAI bills Grok Voice per minute of session (not per token): charge the elapsed time once, at hang-up.
    if (isXaiModel(s.model)) recordRealtimeCost(o.bot.userId, o.bot.id, s.model, Math.max(0, (Date.now() - startedAt) / 60_000) * XAI_MINUTE_USD, key?.payer ?? "");
  } };
  upstream.on("close", () => {
    if (!bridge.closed) o.send(JSON.stringify({ type: "error", message: "realtime: the voice service closed the call" }));
    call.close();
  });
  return call;
}
