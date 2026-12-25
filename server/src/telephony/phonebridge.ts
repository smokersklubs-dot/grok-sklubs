import { tr } from "../i18n.js";
import type { Locale } from "../shared.js";
import type { CallPhrases, PhraseKey } from "../voice/callflow.js";
import type { Stt, Tts } from "../voice/providers.js";
import { VoiceSession } from "../voice/session.js";
import { phonePayloadToPcm16k, wavToPhoneFrames } from "./audio.js";

/**
 * The phone side of a call: Twilio Media Streams (https://www.twilio.com/docs/voice/media-streams/websocket-messages)
 * wired to the same voice loop as a call from the app (voice/session.ts VoiceSession: speech detection, transcription, the
 * bot's reply read out sentence by sentence in its own voice, barge-in). Transport-free, so tests drive it directly:
 *
 *  Twilio → us   {"event":"start","start":{"streamSid","callSid","customParameters":{"token"}}}
 *                {"event":"media","media":{"track":"inbound","payload":<base64 μ-law 8 kHz>}}
 *                {"event":"mark","mark":{"name":"<audio id>"}}   (the audio before that mark has been played)
 *                {"event":"stop"}
 *  us → Twilio   {"event":"media","streamSid","media":{"payload"}} · {"event":"mark","streamSid","mark":{"name"}}
 *                {"event":"clear","streamSid"}   (barge-in: drop what is queued for playback)
 *
 * The voice loop's own protocol (an {"type":"audio","id"} line, then the WAV) is turned into μ-law frames followed by a
 * mark named after the audio id; Twilio sends the mark back once played, which is the loop's "played". A barge-in becomes
 * "clear". Who may open a stream: only the holder of a one-time ticket made by the signed call webhook (issueTicket).
 */

export { bindTicket, issueTicket, takeTicket, type StreamTicket } from "./tickets.js";

/** The short sentences the call says by itself, to someone who is not the owner (formal: « vous »). */
export function phonePhrases(locale: Locale): CallPhrases {
  const ack = ["One moment, please.", "Very well, one moment.", "Let me check."];
  const waiting = ["I am still on it, thank you for waiting.", "Still on it, one more moment.", "Thank you for your patience."];
  const say: Record<PhraseKey, string> = {
    rest: "I will send you the rest in writing if needed.", ask: "One moment, please.", onScreen: "One moment, please.", question: "One moment, please.", questionOnScreen: "One moment, please.", unclear: "Sorry, I did not catch that.",
    correction: "One moment, please.", giveUp: "One moment, please.", yes: "Very well.", no: "Very well.", stillThere: "Are you still there? Without an answer, I will hang up in a few seconds.",
  };
  return { ack: (n) => tr(locale, ack[Math.abs(n) % ack.length]), waiting: (n) => tr(locale, waiting[Math.abs(n) % waiting.length]), say: (key, vars = {}) => tr(locale, say[key], vars) };
}

export interface BridgeDeps {
  /** One JSON message to Twilio. */
  send(msg: Record<string, unknown>): void;
  stt: Stt; tts: Tts;
  submit(text: string): void;
  interrupt(): void;
  botBusy(): boolean;
  phrases: CallPhrases;
}

export class PhoneBridge {
  streamSid = "";
  readonly session: VoiceSession;
  /** The id of the audio whose WAV comes next from the voice loop. */
  private nextAudio: number | null = null;
  lastHeardAt = Date.now();

  constructor(private d: BridgeDeps) {
    this.session = new VoiceSession({
      send: (data) => this.fromLoop(data), stt: d.stt, tts: d.tts, submit: d.submit, interrupt: d.interrupt, botBusy: d.botBusy,
      // A phone line echoes more than a headset: the caller must speak a little longer to cut the bot off.
      partials: false, bargeIn: { enabled: true, minSpeechMs: 300 }, phrases: d.phrases,
    });
  }

  private fromLoop(data: string | Buffer) {
    if (typeof data === "string") {
      let m: { type?: string; id?: number };
      try { m = JSON.parse(data); } catch { return; }
      if (m.type === "audio" && typeof m.id === "number") this.nextAudio = m.id;
      else if (m.type === "barge_in" && this.streamSid) this.d.send({ event: "clear", streamSid: this.streamSid });
      return;
    }
    const id = this.nextAudio;
    this.nextAudio = null;
    if (!this.streamSid) return;
    for (const payload of wavToPhoneFrames(data)) this.d.send({ event: "media", streamSid: this.streamSid, media: { payload } });
    if (id !== null) this.d.send({ event: "mark", streamSid: this.streamSid, mark: { name: String(id) } });
  }

  /** A message from Twilio (already parsed). Returns "stop" when the stream ended. */
  onTwilio(m: Record<string, any>): "stop" | void {
    if (m.event === "start") { this.streamSid = String(m.start?.streamSid ?? m.streamSid ?? ""); return; }
    if (m.event === "media") {
      const track = m.media?.track;
      if ((track && track !== "inbound") || typeof m.media?.payload !== "string") return;
      const pcm = phonePayloadToPcm16k(m.media.payload);
      let peak = 0;
      for (let i = 0; i < pcm.length; i += 4) { const v = Math.abs(pcm[i]); if (v > peak) peak = v; }
      if (peak >= 3000) this.lastHeardAt = Date.now();
      this.session.onAudio(pcm);
      return;
    }
    if (m.event === "mark") { const id = Number(m.mark?.name); if (Number.isFinite(id)) this.session.played(id); return; }
    if (m.event === "stop") return "stop";
  }

  /** A sentence the call says by itself (the greeting, the legal notice, « un instant »). */
  say(text: string) { this.session.announce(text); }
  close() { this.session.close(); }
}
