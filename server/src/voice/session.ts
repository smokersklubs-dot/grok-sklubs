import { noteCall } from "../notifyrules.js";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { originAllowed, parseCookies, SESSION_COOKIE, userForToken } from "../auth.js";
import { privateViewOf } from "../memberchats.js";
import { getLive, subscribe } from "../bus.js";
import { callEnded, callProgress, callStarted } from "../calls.js";
import { decideApproval, interrupt, isPaused, runningThreads, submitMemberMessage, submitUserMessage } from "../agent/loop.js"; import { relayToHelpers } from "../agent/helperrelay.js";
import { holdAndOffer, screen as screenSecrets } from "../pastedsecrets.js";
import { audit, bots, laneKey, rows, type BotRecord, type UserRecord } from "../store.js";
import { botAccess } from "../workspaces.js";
import { Vad, wavDurationMs, wavOf } from "./vad.js";
import { localVisemeAligner } from "./visemeAligner.js";
import { sttFor, ttsFor, usesPrivateVoice, voiceSettings, voiceStatus, type Stt, type Tts } from "./providers.js";
import { emailGateBlocks } from "../publicsignup.js";
import { realtimeStatus } from "./realtime.js"; import { startRealtimeCall, type RealtimeCall } from "./realtimecall.js"; // L167
import { ACK_AFTER_MS, callPhrases, amendedAnswer, clearYesNo, voiceApprovable, shortUtterance, SPOKEN_CHARS, SPOKEN_SENTENCES, STILL_WORKING_MS, type CallPhrases } from "./callflow.js";
import { CallWatch, CLOSE_NO_AUDIO, CLOSE_SILENCE } from "./callwatch.js";
import { SpeechQueue } from "./speechqueue.js";
import { CLOSE_TOO_MANY_CALLS, takeCallSlot } from "./callslots.js";
import { latencyLine, TurnTimer, type TurnLatency } from "./latency.js";
import { voiceBudgetBlock } from "./budget.js";
import { cancelPendingStarts, listDevices, stopSession } from "../relay.js";
import { stopCommand } from "../agent/stopcommand.js";
import { plainVoiceReply, stopVoiceControl, trackOwnerSpeech } from "./control-stop.js";
import { previewSpokenTarget } from "../relay-scene.js";

/**
 * Server-mediated voice calls (wave 6). The browser streams the microphone as 16 kHz 16-bit mono PCM (from an
 * AudioWorklet) over a WebSocket; the server detects speech (vad.ts), transcribes each utterance (speech-to-text),
 * posts it to the bot as a voice message, and reads the bot's reply out sentence by sentence while it is still being
 * written (text-to-speech), so the first words play before the reply is finished.
 *
 * Barge-in: when the user starts speaking while the bot talks (or is still working on its answer to the call), the
 * server tells the browser to stop playback at once (`barge_in`) and drops every sentence not yet played. On the
 * owner's call a plain spoken answer can stop generating immediately. Ongoing work waits for a confirmed Stop or
 * correction. The browser also stops playback as soon as it hears the user.
 *
 * Protocol (`GET /api/voice/:botId`, WebSocket, same-site Origin and the session cookie; docs/API.md):
 *  client → server  text  {"type":"hello","sampleRate":16000,"lang":"fr-FR"}   then binary PCM frames (Int16 LE)
 *                   text  {"type":"played","id":N} · {"type":"interrupt"} · {"type":"mute","on":bool} · {"type":"bye"}
 *  server → client  text  {"type":"ready","callId","stt","tts","voice"?} · {"type":"vad","speaking":bool} · {"type":"partial","text"}
 *                         {"type":"final","text"} · {"type":"barge_in"} · {"type":"audio","id","text","mime","ms"} (followed by
 *                         one binary message: the WAV) · {"type":"notice","key"} (a web i18n key: call.sttFailed, call.ttsFailed…)
 */

export const VOICE_PATH = /^\/api\/voice\/([\w-]{1,80})$/;
export const SAMPLE_RATE = 16000;
const MIN_UTTERANCE_MS = 250;
const MAX_CALL_MS = 60 * 60_000;

/** What can be read out: no code, links, markdown or ids — the words only. */
export function speakableText(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_~|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Complete sentences at the start of `buf` (all of it when `final`), and what is left to wait for. */
export function takeSentences(buf: string, final: boolean): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;
  for (let i = 0; i < buf.length; i++) {
    const ch = buf[i];
    let end = -1;
    if (ch === "\n") end = i;
    else if (".!?…:;".includes(ch)) {
      let j = i + 1;
      while (j < buf.length && "\"»”')".includes(buf[j])) j++;
      // A sentence ends at its punctuation only once a space follows (so "3.5" or "e.g." mid-stream wait).
      if (j < buf.length && /\s/.test(buf[j])) end = j;
    }
    if (end < 0) continue;
    const piece = buf.slice(start, end).trim();
    if (piece) sentences.push(piece);
    start = end + 1;
    i = end;
  }
  let rest = buf.slice(start);
  if (final && rest.trim()) { sentences.push(rest.trim()); rest = ""; }
  return { sentences, rest: final ? "" : rest.replace(/^\s+/, "") };
}

/** The first clause of `buf` once it is at least `min` characters long (cut at « , » or « — »), and what follows. */
export function firstClause(buf: string, min = 40): { piece: string; rest: string } | null {
  for (const m of buf.matchAll(/(,|\s[—–])\s/g)) {
    if (m.index! < min) continue;
    return { piece: buf.slice(0, m.index! + (m[1] === "," ? 1 : 0)).trim(), rest: buf.slice(m.index! + m[0].length) };
  }
  return null;
}

/**
 * The call's acknowledgements are always the same few words: with a whole-file voice (Piper…) each is synthesized once per
 * call, then replayed, so it no longer takes the voice's CPU from the answer's first sentence. Streaming voices are unchanged.
 */
export function rememberAcks(tts: Tts, phrases?: CallPhrases): Tts {
  const acks = new Set(phrases ? [0, 1, 2, 3, 4, 5].map((n) => phrases.ack(n)) : []);
  if (!acks.size || tts.stream) return tts;
  const memo = new Map<string, Promise<Buffer>>();
  return (text, signal) => {
    if (!acks.has(text)) return tts(text, signal);
    let wav = memo.get(text);
    if (!wav) {
      wav = tts(text, signal);
      memo.set(text, wav);
      wav.catch(() => { if (memo.get(text) === wav) memo.delete(text); });
    }
    return wav;
  };
}

export interface SessionDeps {
  send(data: string | Buffer): void;
  /** A measured turn (voice/latency.ts): logged by the transport. */
  latency?(t: TurnLatency): void;
  stt: Stt;
  tts: Tts;
  /** Posts what the user said to the bot. */
  submit(text: string): void;
  /** A direct spoken Stop is consumed before any pending approval can interpret it. */
  onUserTranscript?(text: string): boolean;
  /** Opt-in read-only preview. An interim transcription is never a chat message or an approval. */
  onPartial?(text: string): void;
  /** Keep the active lane so submitUserMessage can steer it on the next confirmed utterance. */
  steerOnSpeech?: boolean;
  /** May this call cut off a plain answer while the model is still writing it? */
  canInterruptReply?(): boolean;
  /** Cancels the bot's current generation. */
  interrupt(): void;
  /** Whether the bot is working on something right now. */
  botBusy(): boolean;
  partials: boolean;
  bargeIn: { enabled: boolean; minSpeechMs: number };
  /**
   * L154 (voice/callflow.ts): the call's own short sentences — an acknowledgement when the bot has not started answering
   * after ACK_AFTER_MS, « je travaille encore » every STILL_WORKING_MS while it works, the rest of a long answer left in the
   * chat. Absent: none of that (the bare protocol, as in the oldest tests).
   */
  phrases?: CallPhrases;
  /** L154: answers an approval card from a clear spoken « oui » / « non » (only cards voiceApprovable allowed). */
  decide?(approvalId: string, allow: boolean): void;
}

/** An approval card the call is waiting on: `voice`: it may be answered by voice; `tries`: unclear answers so far. `question`: a question card, answered by the next words like any message. */
interface PendingApproval { id: string; voice: boolean; tries: number; announcement?: string; question?: boolean }

export interface TranscriptLine { role: "user" | "assistant"; text: string }

/** One call: VAD, transcription, the reply read out, and barge-in. Transport-free, so tests drive it directly. */
export class VoiceSession {
  private detector = new Vad({ sampleRate: SAMPLE_RATE });
  get vad() { return this.detector; }
  readonly transcript: TranscriptLine[] = [];
  /** Bumped by each barge-in: speech prepared for an older epoch is dropped. */
  epoch = 0;
  muted = false;
  private readonly speech: SpeechQueue;
  /** Per assistant row: how much of its text was already handled, and rows cut off by a barge-in (never read further). */
  private cursor = new Map<number, number>();
  private silenced = new Set<number>();
  private buffers = new Map<number, string>();
  /** The user said something and the bot's answer to it has not finished being read out. */
  private awaitingReply = false;
  private partialTimer: ReturnType<typeof setInterval> | null = null;
  private previewRequest?: AbortController;
  private utterance = 0;
  // STT can complete out of order. On the owner's call an earlier final may still be a Stop.
  private readonly pendingFinals = new Set<number>();
  /** The words of each segment of the sentence being said (a pause cuts it), joined once every segment is transcribed. */
  private readonly heldFinals = new Map<number, { text: string; approval: PendingApproval | null }>();
  private failedFinal = false;
  /** Gives up the segments of the current group still waiting for the speech service (voice/sttqueue.ts). */
  private finalsGroup = new AbortController();
  private finalDeadline?: ReturnType<typeof setTimeout>;
  closed = false;
  bargeIns = 0;
  /** L154 timing: when the last request was posted, whether the bot's answer (or an acknowledgement) was heard since. */
  private askedAt = 0;
  private answered = true;
  private lastSpokeAt = 0;
  private said = 0;
  /** Per assistant row: sentences and characters already read (a long answer stops after SPOKEN_SENTENCES). */
  private spoken = new Map<number, { n: number; chars: number }>();
  approval: PendingApproval | null = null;
  /** Question cards already said out loud. */
  private readonly asked = new Set<string>();
  private approvalAtStart: PendingApproval | null = null;
  /** Latency of each turn, step by step (voice/latency.ts). */
  readonly timer: TurnTimer;

  constructor(private d: SessionDeps) {
    this.timer = new TurnTimer((t) => { this.json({ type: "latency", ...t }); d.latency?.(t); });
    this.speech = new SpeechQueue(rememberAcks(d.tts, d.phrases), {
      audio: (id, wav, text, visemes) => {
        const epoch = this.epoch;
        // A streamed sentence carries its caption only once. Subsequent WAVs retain the existing audio/id protocol.
        if (text) {
          const last = this.transcript[this.transcript.length - 1];
          if (last?.role === "assistant") last.text = `${last.text} ${text}`; else this.transcript.push({ role: "assistant", text });
        }
        this.json({ type: "audio", id, text, mime: "audio/wav", ms: wavDurationMs(wav), ...(visemes ? { visemes } : {}) });
        if (this.awaitingReply && epoch === this.epoch) this.timer.mark("firstAudio");
        if (!this.closed && epoch === this.epoch) this.d.send(wav);
      },
      error: (err) => this.notice("call.ttsFailed", `text-to-speech: ${(err as Error).message}`),
    }, localVisemeAligner(process.env.OLLOBU_PREPROD_VISEME_BINARY));
  }

  /** The bot is talking (audio queued or playing). */
  get speaking() { return this.speech.speaking; }

  get speechPending() {
    return !this.closed && !this.muted && (this.vad.isSpeaking || this.pendingFinals.size > 0);
  }

  /** While the owner has the floor, work continues in chat but old speech must not restart. */
  private get callerTalking() {
    return this.d.steerOnSpeech && this.d.bargeIn.enabled && this.speechPending;
  }

  private json(o: Record<string, unknown>) { if (!this.closed) this.d.send(JSON.stringify(o)); }
  /** A call problem the user can act on: a translated key for the screen (web lib/voice.ts), the details in the server log. */
  private notice(key: "call.sttFailed" | "call.sttOverlap" | "call.ttsFailed", detail: string) {
    console.warn(`voice call: ${detail}`);
    this.json({ type: "notice", key });
  }

  onAudio(pcm: Int16Array) {
    if (this.closed || this.muted) return;
    // While the bot talks or works on the answer, the user must speak longer to cut it off (its own echo, a cough, a click).
    this.vad.setStartMs(this.speaking || (this.awaitingReply && this.d.botBusy()) ? this.d.bargeIn.minSpeechMs : 100);
    for (const e of this.vad.push(pcm)) {
      if (e.type === "start") {
        this.utterance++;
        // A spoken answer must refer to the same question from speech onset through final STT.
        this.approvalAtStart = this.approval?.announcement ? null : this.approval;
        this.json({ type: "vad", speaking: true });
        if (this.d.bargeIn.enabled && (this.speaking || (this.awaitingReply && this.d.botBusy()))) {
          // Don't cancel work on a syllable or discard an unresolved Stop. Only a streamed answer
          // to this call may be cut short, never the acknowledgement or question preceding it.
          const plainReply = this.awaitingReply && this.speaking && this.cursor.size > 0 && !this.approval &&
            this.pendingFinals.size === 0 && this.d.canInterruptReply?.() === true;
          this.bargeIn(!this.d.steerOnSpeech || plainReply);
        }
        this.startPartials();
      } else {
        this.stopPartials();
        this.json({ type: "vad", speaking: false });
        if (e.ms >= MIN_UTTERANCE_MS) { this.timer.speechEnded(); void this.transcribe(e.audio, this.approvalAtStart); }
        else this.releaseFinals();
        this.approvalAtStart = null;
      }
    }
  }

  /** The user cut the bot off (by voice, or with the Interrupt button). */
  bargeIn(interrupt = true) {
    if (interrupt) this.discardFinals();
    this.epoch++;
    this.bargeIns++;
    this.speech.interrupt();
    for (const seq of this.cursor.keys()) this.silenced.add(seq);
    this.cursor.clear(); this.buffers.clear(); this.spoken.clear();
    this.json({ type: "barge_in" });
    this.timer.abandon();
    if (interrupt && this.d.botBusy()) this.d.interrupt();
    this.awaitingReply = false;
  }

  /** Discard microphone preroll and work awaiting STT. The transport handles the owner-only device stop. */
  stopTurn() {
    this.discardFinals();
    this.stopPartials();
    this.detector = new Vad({ sampleRate: SAMPLE_RATE });
    this.approval = null;
    this.approvalAtStart = null;
    this.bargeIn(false);
    this.json({ type: "vad", speaking: false });
  }

  played(id: number) { this.speech.played(id); }

  setMuted(on: boolean) {
    this.muted = on;
    if (on) { this.discardFinals(); this.approvalAtStart = null; this.utterance++; this.detector = new Vad({ sampleRate: SAMPLE_RATE }); this.stopPartials(); }
  }

  private startPartials() {
    if (!this.d.partials || this.partialTimer) return;
    const fast = process.env.SKLUBOT_FAST_VOICE_STT === "1";
    this.partialTimer = setInterval(() => {
      if (this.previewRequest || this.pendingFinals.size || !this.vad.isSpeaking) return;
      const audio = this.vad.current();
      if (audio.length < SAMPLE_RATE * 0.8) return;
      // Aborting HTTP cannot preempt a decode already running in whisper.cpp.
      // During a pause reserve that worker for the final instead of queuing a duplicate. Fast mode also keeps each
      // preview short (≤ 2.5 s of audio, every 2 s), so the final never waits long behind one.
      if (fast && (this.vad.trailingSilenceMs >= 120 || audio.length > SAMPLE_RATE * 2.5)) return;
      const request = this.previewRequest = new AbortController();
      const epoch = this.epoch, utterance = this.utterance;
      this.d.stt(wavOf(audio, SAMPLE_RATE), request.signal, true).then((text) => {
        if (request.signal.aborted || !text || this.closed || this.muted || epoch !== this.epoch || this.utterance !== utterance || !this.vad.isSpeaking) return;
        const partial = text.slice(-1024);
        this.json({ type: "partial", text: partial });
        this.d.onPartial?.(partial);
      }, () => {}).finally(() => { if (this.previewRequest === request) this.previewRequest = undefined; });
    }, fast ? 2000 : 1000);
  }
  private stopPartials() {
    if (this.partialTimer) clearInterval(this.partialTimer);
    this.partialTimer = null;
    // Final transcription (including Stop) takes priority over a speculative local preview.
    this.previewRequest?.abort();
    this.previewRequest = undefined;
  }

  private discardFinals() {
    this.pendingFinals.clear();
    this.heldFinals.clear();
    this.failedFinal = false;
    this.finalsGroup.abort();
    this.finalsGroup = new AbortController();
    clearTimeout(this.finalDeadline);
    this.finalDeadline = undefined;
  }

  /**
   * An earlier segment could not be checked (empty, late or too many): the words held with it are not released, since it
   * may have been a Stop. Only that group is dropped. The microphone keeps listening (the sentence in progress is not
   * cut) and nothing is sent as a barge-in: the user did not talk over the bot.
   */
  private invalidOverlap() {
    const lost = this.pendingFinals.size > 0 || this.heldFinals.size > 0;
    this.discardFinals();
    this.stopPartials();
    if (lost) this.notice("call.sttOverlap", "speech-to-text: overlapping speech could not be verified");
  }

  private async transcribe(audio: Int16Array, approval: PendingApproval | null) {
    const epoch = this.epoch, utterance = this.utterance;
    const current = () => !this.closed && !this.muted && epoch === this.epoch && utterance === this.utterance;
    const owner = this.d.steerOnSpeech && !!this.d.onUserTranscript;
    if (owner) {
      // Match the realtime call's bound on unresolved earlier utterances.
      if (this.pendingFinals.size > 8) { this.invalidOverlap(); return; }
      if (this.pendingFinals.size) this.finalDeadline ??= setTimeout(() => this.invalidOverlap(), 12_000);
    }
    this.pendingFinals.add(utterance);
    let text = "";
    const group = this.finalsGroup.signal;
    try { text = (await this.d.stt(wavOf(audio, SAMPLE_RATE), AbortSignal.any([group, AbortSignal.timeout(30_000)]))).trim(); this.timer.mark("stt"); }
    catch (err) {
      if (group.aborted) return; // given up with its group (Stop, mute, too late): already said, or nothing to say
      if (owner && this.pendingFinals.has(utterance)) this.failedFinal = true;
      else if (!current()) {
        // A member's superseded segment is simply dropped: it must not stay pending and hold back every later sentence.
        if (!owner && this.pendingFinals.delete(utterance)) this.releaseFinals();
        return;
      }
      this.notice("call.sttFailed", `speech-to-text: ${(err as Error).message}`);
    }
    // Mute, close and explicit Stop retire the whole group, even after unmute.
    if (!this.pendingFinals.delete(utterance)) return;
    // whisper.cpp decodes one segment at a time: the deadline covers the next decode, not the whole queue.
    if (owner) {
      clearTimeout(this.finalDeadline);
      this.finalDeadline = this.pendingFinals.size ? setTimeout(() => this.invalidOverlap(), 12_000) : undefined;
    }
    // Whisper's usual hallucinations on silence or noise are not words.
    if (/^\[?(blank_audio|silence|music|musique|inaudible)\]?$/i.test(text) || /^[\s.…,!?-]*$/.test(text)) text = "";
    if (!owner) {
      if (text) this.heldFinals.set(utterance, { text, approval });
      this.releaseFinals();
      return;
    }
    // A confirmed Stop alone may preempt newer speech. Check access again via
    // the same owner callback, without publishing any superseded transcript.
    if (stopCommand(text)) {
      if (current()) { this.discardFinals(); this.acceptFinal(text, approval); }
      else if (this.d.onUserTranscript?.(text)) this.stopTurn();
      else this.discardFinals();
      return;
    }
    if (!text && !current() && !this.failedFinal) { this.invalidOverlap(); return; }
    if (text) this.heldFinals.set(utterance, { text, approval });
    this.releaseFinals();
  }

  /**
   * A pause in the middle of a sentence cuts it into segments: once none is still being said or transcribed, their words
   * go to the bot together, in the order spoken (the card of the latest one decides a yes / no). A failed STT drops them.
   */
  private releaseFinals() {
    if (this.pendingFinals.size || this.vad.isSpeaking) return;
    const held = this.failedFinal ? [] : [...this.heldFinals].sort((a, b) => a[0] - b[0]).map(([, h]) => h);
    this.discardFinals();
    if (held.length) this.acceptFinal(held.map((h) => h.text).join(" "), held[held.length - 1].approval);
  }

  private acceptFinal(text: string, approval: PendingApproval | null) {
    this.transcript.push({ role: "user", text });
    this.json({ type: "final", text });
    if (this.d.onUserTranscript?.(text)) { this.stopTurn(); return; }
    // A card can change while the transcription is running. An old yes/no cannot authorize another request.
    if (approval !== this.approval) {
      if (clearYesNo(text)) return;
    } else if (this.answerApproval(text)) return;
    if (this.approval?.question) this.approval = null; // these words are the answer: the bot works again
    this.awaitingReply = true;
    this.askedAt = Date.now();
    this.answered = false;
    this.d.submit(text);
  }

  /**
   * L154: an approval waits and may be answered by voice. A clear « oui » / « non » answers it (and is not sent to the
   * bot); a few unclear words are asked again (twice at most, then the card is left to the screen); anything longer is a
   * new request, sent to the bot as usual.
   */
  private answerApproval(text: string): boolean {
    const a = this.approval;
    if (!a || !a.voice || !this.d.decide || !this.d.phrases) return false;
    const yn = clearYesNo(text);
    if (yn) {
      this.approval = null;
      this.d.decide(a.id, yn === "yes");
      this.say(this.d.phrases.say(yn));
      return true;
    }
    if (amendedAnswer(text)) {
      a.voice = false;
      this.say(this.d.phrases.say("correction"));
      return false; // forward the complete correction, never decide the old card
    }
    if (!shortUtterance(text)) return false;
    a.tries++;
    if (a.tries >= 2) { a.voice = false; this.say(this.d.phrases.say("giveUp")); } else this.say(this.d.phrases.say("unclear"));
    return true;
  }

  /** L154: an approval card of this conversation is waiting (or was answered: `gone`). The call says it once. */
  approvalAsked(id: string, title: string, voice: boolean) {
    if (this.closed || this.approval?.id === id || !this.d.phrases) return;
    const byVoice = voice && !!this.d.decide;
    this.waitFor({ id, voice: byVoice, tries: 0, announcement: this.d.phrases.say(byVoice ? "ask" : "onScreen", { title: speakableText(title).slice(0, 160) }) });
  }
  /** A question card of this conversation, said once. `onScreen`: it has to be read (what cannot be undone, a plan, several questions). */
  questionAsked(id: string, question: string, onScreen: boolean) {
    if (this.closed || this.asked.has(id) || !this.d.phrases || (this.approval && !this.approval.question)) return;
    this.asked.add(id);
    this.waitFor({ id, voice: false, tries: 0, question: true, announcement: this.d.phrases.say(onScreen ? "questionOnScreen" : "question", { title: speakableText(question).slice(0, 240) }) });
  }
  private waitFor(card: PendingApproval) {
    this.approval = card;
    this.answered = true; // the bot waits for the user: no « je travaille encore » meanwhile
    this.announceApproval();
  }
  private announceApproval() {
    if (this.closed || this.callerTalking || !this.approval?.announcement) return;
    const text = this.approval.announcement;
    delete this.approval.announcement;
    this.say(text);
  }
  approvalGone(id: string) {
    if (this.approval?.id !== id) return;
    this.approval = null;
    if (this.awaitingReply) { this.answered = false; this.askedAt = Date.now(); }
  }

  /**
   * L154, called about every 400 ms by the call (and directly by tests): the acknowledgement when the bot is slow to
   * start answering, then « je travaille encore » every 30 s while it works and nothing was said.
   */
  tick(now = Date.now()) {
    const p = this.d.phrases;
    if (!p || this.closed || this.callerTalking) return;
    if (this.approval) { this.announceApproval(); return; }
    if (!this.awaitingReply || this.speaking) return;
    if (!this.answered && now - this.askedAt >= ACK_AFTER_MS) { this.answered = true; this.say(p.ack(this.said)); return; }
    if (this.answered && this.d.botBusy() && now - Math.max(this.lastSpokeAt, this.askedAt) >= STILL_WORKING_MS) this.say(p.waiting(this.said));
  }

  private say(text: string) { this.said++; this.lastSpokeAt = Date.now(); this.speak(text); }
  /** Item 5: a sentence the call says by itself (« Tu es toujours là ? », voice/callwatch.ts). */
  announce(text: string) { this.say(text); }

  /** A bot reply row was written or grew. Complete sentences go to speech as they appear. */
  botText(seq: number, text: string, streaming: boolean) {
    if (this.closed || this.silenced.has(seq)) return;
    if (this.callerTalking) {
      // Old rows remain visible in chat. Their later chunks must not resume over a correction.
      this.silenced.add(seq);
      this.buffers.delete(seq); this.cursor.delete(seq); this.spoken.delete(seq);
      return;
    }
    const done = this.cursor.get(seq) ?? 0;
    if (text.length < done) return;
    const fresh = (this.buffers.get(seq) ?? "") + text.slice(done);
    this.cursor.set(seq, text.length);
    let { sentences, rest } = takeSentences(fresh, !streaming);
    // The first words of an answer play sooner: a long first sentence is read from its first clause (whole-file voices
    // such as Piper wait for the whole piece). That clause does not count as one of the SPOKEN_SENTENCES.
    const clause = streaming && !sentences.length && !this.spoken.has(seq) ? firstClause(rest) : null;
    if (clause) { sentences = [clause.piece]; rest = clause.rest; }
    this.buffers.set(seq, rest);
    for (const s of sentences) {
      const say = speakableText(s);
      if (!say) continue;
      this.timer.mark("firstText");
      this.answered = true;
      this.lastSpokeAt = Date.now();
      // L154: a long answer is read in short; the whole of it is in the chat already.
      const done = this.spoken.get(seq) ?? { n: 0, chars: 0 };
      if (this.d.phrases && done.n > 0 && (done.n >= SPOKEN_SENTENCES || done.chars + say.length > SPOKEN_CHARS)) {
        this.say(this.d.phrases.say("rest"));
        this.silenced.add(seq);
        this.buffers.delete(seq);
        this.cursor.delete(seq);
        this.spoken.delete(seq);
        if (!streaming) this.awaitingReply = false;
        return;
      }
      this.spoken.set(seq, { n: done.n + (clause ? 0 : 1), chars: done.chars + say.length });
      this.speak(say);
    }
    if (!streaming) { this.buffers.delete(seq); this.silenced.add(seq); this.cursor.delete(seq); this.spoken.delete(seq); }
  }

  /** The rest of this reply is not read out (telephony/phoneline.ts: it quotes something private); what was said stays said. */
  hush(seq: number) {
    this.silenced.add(seq);
    this.buffers.delete(seq); this.cursor.delete(seq); this.spoken.delete(seq);
    this.awaitingReply = false;
  }

  /** One native queue handles streamed pieces and whole-file providers in sentence order. */
  private speak(text: string) { this.speech.enqueue(text); }

  /** Resolves once every sentence queued so far has been turned into audio (tests). */
  idle() { return this.speech.idle(); }

  close() {
    this.timer.abandon();
    this.closed = true;
    this.approvalAtStart = this.approval = null;
    this.discardFinals();
    this.speech.close();
    this.stopPartials();
  }
}

// ── The WebSocket ───────────────────────────────────────────────────────────
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
const refuse = (socket: Duplex, code: number, text: string) => { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };

/** Upgrade route for `/api/voice/:botId` (registered with the server's single upgrade listener). */
export function voiceUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
  const m = VOICE_PATH.exec(new URL(req.url ?? "/", "http://local").pathname);
  if (!m) return false;
  if (!originAllowed(req.headers.origin, req.headers.host)) { refuse(socket, 403, "Forbidden"); return true; }
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const user = userForToken(token);
  if (!user) { refuse(socket, 401, "Unauthorized"); return true; }
  if (emailGateBlocks(user.id)) { refuse(socket, 403, "Forbidden"); return true; }
  // The owner, or someone of the workspace whose role lets them talk to this bot (wave 6).
  const access = botAccess(user.id, m[1]);
  if (!access || !access.canTalk || access.bot.kind !== "agent") { refuse(socket, 404, "Not Found"); return true; }
  if (privateViewOf(access.bot, user.id, access.owner) !== null) { refuse(socket, 403, "Forbidden"); return true; }
  if (voiceBudgetBlock(access.bot.userId, access.bot.id)) { refuse(socket, 429, "Voice Budget Reached"); return true; }
  if (voiceStatus(access.bot.userId, access.bot.id).mode !== "server") { refuse(socket, 409, "Conflict"); return true; }
  const release = takeCallSlot(user.id);
  socket.once("close", () => release?.()); // an upgrade that fails never opens the call: its place is freed too
  if (!release) { wss.handleUpgrade(req, socket, head, (ws) => ws.close(CLOSE_TOO_MANY_CALLS, "too many calls")); return true; }
  wss.handleUpgrade(req, socket, head, (ws) => { ws.once("close", release); runCall(ws, access.bot, user, () => userForToken(token)?.id === user.id, access.owner ? null : { role: access.role!, workspace: access.share!.workspaceName }); });
  return true;
}

function runCall(ws: WebSocket, bot: BotRecord, user: UserRecord, authenticated: () => boolean, member: { role: string; workspace: string } | null) {
  // The services and settings are the bot owner's: they pay for them and chose them.
  const settings = voiceSettings(bot.userId);
  let stt: Stt | null = null;
  let tts: Tts | null = null;
  let session: VoiceSession | null = null;
  let rt: RealtimeCall | null = null;
  let rtMuted = false;
  const untrack = !member && user.id === bot.userId
    ? trackOwnerSpeech(user.id, bot.id, () => !!(session?.speechPending || rt?.bridge.speechPending))
    : undefined;
  // Authorization can be withdrawn or changed during a long call, including while transcription is running.
  const currentAccess = () => {
    if (ws.readyState !== ws.OPEN || !authenticated()) return null;
    const access = botAccess(user.id, bot.id);
    if (!access?.canTalk || access.bot.kind !== "agent" || access.bot.userId !== bot.userId || access.owner !== !member ||
        (member && (access.role !== member.role || access.share?.workspaceName !== member.workspace)) ||
        privateViewOf(access.bot, user.id, access.owner) !== null) return null;
    return access;
  };
  // Only a signed-in owner can preview words in an already opted-in view. No call to an agent, chat write,
  // consent decision or device input occurs here. Closing a call can only remove its highlight.
  const clearPreview = () => { if (!member && bot.userId === user.id) previewSpokenTarget(user.id, bot.id, ""); };
  const preview = (text: string) => {
    if (member || rtMuted || !currentAccess()?.owner || voiceBudgetBlock(bot.userId, bot.id)) return;
    if (!text || stopCommand(text) || screenSecrets(text, user.locale).secrets.length) { clearPreview(); return; }
    previewSpokenTarget(user.id, bot.id, text);
  };
  // Recheck the actual bot owner at the time of a direct caller Stop; members cannot stop owner devices.
  const stopOwnerControl = () => {
    const current = currentAccess()?.bot; if (member || !current || current.userId !== user.id) return false;
    clearPreview();
    cancelPendingStarts(user.id, bot.id);
    return stopVoiceControl({ actorId: user.id, ownerId: current.userId, botId: bot.id, devices: () => listDevices(user.id), interrupt: () => interrupt(laneKey(bot.id, 0)), stopDevice: (id) => stopSession(user.id, id) }).accepted;
  };
  const spokenStop = (said: string): boolean => {
    // Stop a live interaction even for "stop all". Clearing queued work requires the existing explicit UI control.
    // Short commands can reach final STT without a partial. Offer only the matched
    // on-screen word to the same owner's existing, consented live reader.
    if (!stopCommand(said)) { preview(said); return false; }
    stopOwnerControl();
    rt?.cancelDelegations();
    return true;
  };
  let callId = "";
  /** The owner's own call is counted (notifyrules.ts noteCall): the bot's replies do not buzz the phone meanwhile. */
  let onCall = false;
  const startSeq = (bots.byId(bot.id)?.nextSeq ?? 1) - 1;
  let frames = 0;
  let windowAt = Date.now();
  const send = (data: string | Buffer) => {
    if (ws.readyState !== ws.OPEN) { session?.close(); return; }
    // Playback credit bounds normal clients; a forged played message must not bypass the transport byte bound.
    if (ws.bufferedAmount + Buffer.byteLength(data) > 8 * 1024 * 1024) { session?.close(); ws.close(4008, "audio client too slow"); return; }
    ws.send(data);
  };
  const off = subscribe(user.id, (e) => {
    if (!session || e.type !== "rows" || e.botId !== bot.id || !currentAccess()) return;
    for (const r of e.rows) {
      if ((r.thread ?? 0) !== 0) continue;
      // L154: an approval card of the main chat is said out loud (and answered by voice when voiceApprovable allows it).
      if (r.body.kind === "card" && r.body.card.type === "approval") {
        const c = r.body.card;
        if (c.status === "pending") session.approvalAsked(c.approvalId, c.title, voiceApprovable(c, !member));
        else session.approvalGone(c.approvalId);
        continue;
      }
      if (r.body.kind === "card" && r.body.card.type === "question" && r.seq > startSeq) {
        const c = r.body.card;
        if (c.status === "pending") session.questionAsked(`q${r.seq}`, c.question, !!(c.irreversible || c.plan || c.questions?.length));
        else session.approvalGone(`q${r.seq}`);
        continue;
      }
      if (r.seq <= startSeq || r.body.kind !== "message" || r.body.role !== "assistant") continue;
      watch.botActive(); // item 5: the bot answering counts as activity
      session.botText(r.seq, r.body.text, !!r.body.streaming);
    }
  });
  const limit = setTimeout(() => ws.close(4000, "call too long"), MAX_CALL_MS);
  // Item 5 (voice/callwatch.ts): hang up after a long silence (warned first) or when the audio never connects.
  const watch = new CallWatch({
    warn: () => { send(JSON.stringify({ type: "notice", key: "call.silenceWarn" })); if (session) session.announce(callPhrases(user.locale).say("stillThere")); else rt?.bridge.tell("The line has been silent for a long time. Ask the user, in one short sentence, whether they are still there, and say the call ends in 30 seconds otherwise."); },
    hangUp: (why) => ws.close(why === "silence" ? CLOSE_SILENCE : CLOSE_NO_AUDIO, why),
  });
  const ticker = setInterval(() => {
    if (!currentAccess()) { session?.close(); rt?.close(); ws.close(4403, "access revoked"); return; }
    if (voiceBudgetBlock(bot.userId, bot.id)) { session?.close(); rt?.close(); ws.close(4029, "voice budget reached"); return; }
    if (getLive(bot.id).running || session?.speaking) watch.botActive();
    watch.tick(); session?.tick();
    if (callId) callProgress(callId, session?.transcript ?? rt?.bridge.transcript ?? []);
  }, 400); // L154: kept across a restart (calls.ts)
  const finish = () => {
    untrack?.();
    clearTimeout(limit);
    clearInterval(ticker);
    off();
    session?.close();
    rt?.close();
    clearPreview();
    const fresh = bots.byId(bot.id);
    if (callId && fresh && fresh.userId === bot.userId) callEnded(fresh, callId, session?.transcript ?? rt?.bridge.transcript ?? [], user.locale);
    callId = "";
    if (onCall) { noteCall(bot.id, false); onCall = false; }
  };
  ws.on("close", finish);
  ws.on("error", () => ws.terminate());
  let captureAcknowledged = false;
  ws.on("message", (data, isBinary) => {
    // Flood guard: 16 kHz audio comes in about 50 frames a second (20 ms each); far more is a flood.
    frames++;
    if (Date.now() - windowAt > 1000) { windowAt = Date.now(); frames = 0; }
    if (frames > 400) { ws.close(4008, "too fast"); return; }
    if (isBinary) {
      if (!session && !rt) return;
      const buf = data as Buffer;
      if (!buf.length || buf.length % 2 || buf.length > 32 * 1024) return;
      const pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
      watch.audio(pcm);
      if (!captureAcknowledged) {
        captureAcknowledged = true;
        send(JSON.stringify({ type: "capture_ready" }));
      }
      if (rt) { if (!rtMuted) rt.bridge.onAudio(pcm); } else session!.onAudio(pcm);
      return;
    }
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(String(data)); } catch { ws.close(4400, "bad message"); return; }
    if (!msg || typeof msg.type !== "string") { ws.close(4400, "bad message"); return; }
    if (msg.type === "interrupt" || msg.type === "mute" || msg.type === "played") watch.botActive();
    // The words the caller said, posted in the bot's chat as their voice message (classic call and real-time delegation).
    const post = (said: string): number => {
      const b = currentAccess()?.bot;
      if (!b) { ws.close(4403, "call unavailable"); return Number.MAX_SAFE_INTEGER; }
      // The budget ran out mid-call: same code as the periodic check, so the screen says "budget" and not "access".
      if (voiceBudgetBlock(bot.userId, bot.id)) { ws.close(4029, "voice budget reached"); return Number.MAX_SAFE_INTEGER; }
      // A secret spoken aloud (a password read out) is masked like a typed one; only the owner is offered the vault.
      const screened = screenSecrets(said, user.locale);
      const text = screened.text;
      if (member) {
        const row = rows.append(b, { kind: "message", role: "user", text, origin: { kind: "member", id: user.id, name: user.name } });
        submitMemberMessage(b, text, { id: user.id, name: user.name, role: member.role, workspace: member.workspace }, true);
        return row.seq;
      }
      const row = rows.append(b, { kind: "message", role: "user", text, origin: { kind: "voice", id: "", name: "Voice" } });
      if (screened.secrets.length) holdAndOffer(b, user.id, screened.secrets);
      relayToHelpers(b, text, runningThreads, isPaused); // L25: spoken words reach a helper at work too (helperrelay.ts)
      submitUserMessage(b, text, true);
      return row.seq;
    };
    if (msg.type === "hello" && !session && !rt) {
      if (!currentAccess()) { ws.close(4403, "access revoked"); return; }
      if (Number(msg.sampleRate) !== SAMPLE_RATE) { ws.close(4400, "16 kHz PCM only"); return; }
      // L167: the real-time voice model, when the owner turned it on and has a key for it (voice/realtime.ts).
      const live = realtimeStatus(bot.userId);
      if (live.available && !usesPrivateVoice(bot.userId, bot.id)) {
        rt = startRealtimeCall({ bot, user, send, post, onUserTranscript: spokenStop, onPartial: preview, authorized: () => !rtMuted && !!currentAccess() });
        if (rt) {
          callId = callStarted(bots.byId(bot.id)!, user.locale, "server");
          if (!member) { noteCall(bot.id, true); onCall = true; }
          send(JSON.stringify({ type: "ready", captureAck: true, callId, stt: "realtime", tts: "realtime", realtime: live.model, voice: `${live.model} · ${live.voice}` }));
          return;
        }
      }
      stt = sttFor(bot.userId, typeof msg.lang === "string" ? msg.lang : undefined, bot.id, "call");
      // The bot speaks with its own voice when it has one (voice/botvoice.ts), else the account's.
      tts = ttsFor(bot.userId, { botId: bot.id, attended: true });
      if (!stt || !tts) { ws.close(4409, "voice services unavailable"); return; }
      const current = bots.byId(bot.id)!;
      session = new VoiceSession({
        send, stt, tts, partials: settings.stt.provider === "whisper-cpp", bargeIn: settings.bargeIn,
        latency: (t) => console.info(latencyLine(callId || "call", t)),
        submit: (said) => { post(said); }, onUserTranscript: spokenStop, onPartial: preview, steerOnSpeech: !member,
        canInterruptReply: () => !member && !!currentAccess()?.owner && plainVoiceReply(getLive(bot.id), bot.id, listDevices(user.id)),
        interrupt: () => { if (!member && currentAccess()?.owner) interrupt(laneKey(bot.id, 0)); }, // a voice call is the main chat: only its turn stops (lanes.ts)
        botBusy: () => getLive(bot.id).running,
        phrases: callPhrases(user.locale),
        // Only the owner's own call answers by voice (voiceApprovable checks it again); the card is updated as from the app.
        decide: member ? undefined : (approvalId, allow) => {
          if (currentAccess()?.owner && decideApproval(bot.userId, approvalId, allow ? "allow" : "deny")) audit(bot.userId, "channel", `${bot.name}: approval answered by voice during a call (${allow ? "yes" : "no"})`, bot.id);
        },
      });
      callId = callStarted(current, user.locale, "server");
      if (!member) { noteCall(bot.id, true); onCall = true; }
      const st = voiceStatus(bot.userId, bot.id);
      // `voice`: the name of the voice the bot speaks with (its own, or the free one it was given), shown in the call bar.
      send(JSON.stringify({ type: "ready", captureAck: true, callId, stt: settings.stt.provider, tts: st.tts ?? settings.tts.provider, ...(st.voice ? { voice: st.voice } : {}) }));
      return;
    }
    if (rt) {
      if (msg.type === "played") rt.bridge.played(Number(msg.id));
      else if (msg.type === "interrupt") { rt.bridge.stopTurn(); stopOwnerControl(); rt.cancelDelegations(); }
      else if (msg.type === "mute") {
        rtMuted = msg.on === true;
        rt.bridge.setMuted(rtMuted);
        if (rtMuted) { rt.cancelDelegations(); clearPreview(); }
      }
      else if (msg.type === "bye") { rt.close(); ws.close(1000, "bye"); }
      return;
    }
    if (!session) return;
    if (msg.type === "played") session.played(Number(msg.id));
    else if (msg.type === "interrupt") { session.stopTurn(); stopOwnerControl(); }
    else if (msg.type === "mute") { session.setMuted(msg.on === true); if (msg.on === true) clearPreview(); }
    else if (msg.type === "bye") { session.close(); ws.close(1000, "bye"); }
  });
}
