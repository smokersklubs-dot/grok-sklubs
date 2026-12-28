import { useCallback, useEffect, useRef, useState } from "react";
import { MicPicker } from "./MicPicker"; // L154
import { useT } from "../i18n";
import { IDLE_LIVE, useStore } from "../store";
import { bargeIn, endCall, relayCanInterrupt, setMuted, startCall } from "../lib/call";
import { api } from "../api";
import { cardWaiting } from "../lib/cardKeys";
import { callClock } from "../lib/format";
import { BotAvatar } from "./Avatar";
import { activityPhrase } from "./Transcript";
import { IconButton, useTick } from "./ui";
import { CallStage } from "./CallStage";
import type { CallState } from "../store";
import type { Live, Row } from "../types";

/** Shown above the composer while a voice call with this bot is connecting, live, or has just failed. */
export function CallBar({ botId }: { botId: string }) {
  const call = useStore((s) => s.call);
  const bot = useStore((s) => s.bots[botId]);
  const live = useStore((s) => s.live[botId] ?? IDLE_LIVE);
  const controlling = useStore((s) => relayCanInterrupt(s.relay, botId));
  const rows = useStore((s) => s.threads[botId]?.rows);
  const [expanded, setExpanded] = useState(false);
  const [stage, setStage] = useState(false);
  // A call that starts opens in full screen, like a phone call; « Réduire » brings it back to the bar.
  const ours = !!call && call.botId === botId;
  // A card that arrives during the call (a question, an approval) is answered in the chat: the full screen gives way to
  // it once, and opens again only when the person asks. One that was already there when they called is no surprise.
  const waiting = cardWaiting(rows ?? []);
  const seen = useRef<number | null>(null);
  useEffect(() => { setStage(ours); seen.current = cardWaiting(useStore.getState().threads[botId]?.rows ?? []); }, [ours, botId]);
  useEffect(() => { if (waiting !== null && waiting !== seen.current) { seen.current = waiting; setStage(false); } }, [waiting]);
  const reduce = useCallback(() => setStage(false), []);
  const t = useT();
  const now = useTick(call?.bargedAt ? 250 : 1000, !!call && call.status === "live");
  const log = useRef<HTMLDivElement>(null);
  const lineCount = call?.lines.length ?? 0;

  useEffect(() => {
    if (expanded && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [expanded, lineCount]);

  if (!call || call.botId !== botId || !bot) return null;

  const isLive = call.status === "live";
  const { status, shimmer, barged, halo } = callView(call, live, rows ?? [], now, t, bot.name);
  if (stage && call.status !== "error") {
    return <CallStage bot={bot} status={status} shimmer={shimmer} halo={halo} barged={barged} now={now}
      canInterrupt={call.speaking || (isLive && call.pipeline === "server" && (live.running || controlling))} onClose={reduce} />;
  }
  const finals = call.lines;
  const tail = finals.slice(-1); // Appel épuré : une seule ligne de transcription, la dernière.

  return (
    <section className={`callbar ${call.status === "error" ? "is-error" : ""}`} aria-label={t("call.aria")}>
      <div className="callbar-main">
        <span className={`halo ${halo}`}>
          <BotAvatar bot={bot} size={34} interactive named />
        </span>
        <div className="callbar-text">
          <span className="callbar-name">
            {bot.name}
            {isLive && call.startedAt && <span className="callbar-clock">{callClock(now - call.startedAt)}</span>}
            {barged && <span className="callbar-barge" role="status"><span className="barge-dot" aria-hidden="true" />{t("call.bargeChip")}</span>}
          </span>
          <span className={`callbar-status ${shimmer ? "shimmer" : ""}`} role="status">{status}</span>
        </div>
        {call.status === "error" ? (
          <div className="callbar-actions">
            {call.voiceSettings === "ollobu-consent"
              ? <button type="button" className="btn btn-small btn-primary" onClick={() => { void api("POST", "/voice/ollobu/consentement", { accord: true }).then(() => startCall(botId), () => endCall()); }}>J'accepte, appeler</button>
              : call.voiceSettings === "models"
              ? <button type="button" className="btn btn-small" onClick={() => { endCall(); useStore.getState().openAppSettings("models"); }}>{t("call.openModels")}</button>
              : call.voiceSettings && <button type="button" className="btn btn-small" onClick={() => { endCall(); useStore.getState().openAppSettings("voice"); }}>{t("mic.openVoiceSettings")}</button>}
            <button type="button" className="btn btn-small" onClick={endCall}>{t("common.dismiss")}</button>
          </div>
        ) : (
          <div className="callbar-actions">
            {(call.speaking || (isLive && call.pipeline === "server" && (live.running || controlling))) && (
              <button type="button" className="btn btn-small" onClick={bargeIn} title={t("call.interruptTitle")}>
                {t("call.interrupt")}
              </button>
            )}
            <IconButton icon={call.muted ? "micOff" : "mic"} label={t(call.muted ? "call.unmute" : "call.mute")} active={call.muted} onClick={() => setMuted(!call.muted)} />
            {call.pipeline === "server" && <MicPicker />}
            {isLive && <IconButton icon="fullscreen" label={t("call.stage.open")} onClick={() => setStage(true)} />}
            <IconButton icon="phoneOff" label={t("call.hangUp")} className="is-hangup" onClick={endCall} />
          </div>
        )}
      </div>
      {isLive &&
        (expanded ? (
          <div className="captions is-open">
            <div className="captions-log" ref={log}>
              {finals.length === 0 && <p className="caption is-placeholder">{t("call.nothingSaid")}</p>}
              {finals.map((l) => (
                <p key={l.id} className={`caption ${l.final ? "" : "is-partial"}`}>
                  <b>{l.role === "user" ? t("common.you") : bot.name}</b> {l.text}{l.cut && <span className="caption-cut"> — {t("call.cut")}</span>}
                </p>
              ))}
            </div>
            <p className="call-privacy">{t("call.privacy")}</p>
            <button type="button" className="link" onClick={() => setExpanded(false)}>{t("event.hideTranscript")}</button>
          </div>
        ) : (
          <button type="button" className="captions" onClick={() => setExpanded(true)} title={t("call.showFull")}>
            {tail.length === 0 ? (
              <span className="caption is-placeholder">{call.muted ? t("call.mutedHint") : t("call.sayHi", { name: bot.name })}</span>
            ) : (
              tail.map((l) => (
                <span key={l.id} className={`caption ${l.final ? "" : "is-partial"}`}>
                  <b>{l.role === "user" ? t("common.you") : bot.name}</b> {l.text}{l.cut && <span className="caption-cut"> — {t("call.cut")}</span>}
                </span>
              ))
            )}
          </button>
        ))}
    </section>
  );
}

/** What the call is doing now, in words, and the avatar's halo: shared by the bar and the full-screen call (CallStage). */
export function callView(call: CallState, live: Live, rows: Row[], now: number, t: ReturnType<typeof useT>, name: string) {
  const isLive = call.status === "live";
  let status: string;
  let shimmer = false;
  if (call.status === "connecting") status = t("common.connecting");
  else if (call.status === "error") status = call.error ?? t("call.ended");
  else if (call.speaking) status = t("call.speaking");
  else if (cardWaiting(rows) !== null) status = t("thinking.waitingDot");
  else if (live.awaiting && !live.thread) status = t("sidebar.waitingReason", { reason: live.awaiting.reason });
  else if (live.running) {
    status = `${activityPhrase(live, rows, now)}…`;
    shimmer = true;
  } else if (call.muted) status = t("call.muted");
  else status = t("call.listening");

  // Wave 6: the user just cut the bot off (barge-in) — shown for a few seconds.
  const barged = !!call.bargedAt && now - call.bargedAt < 3000;
  if (isLive && barged) status = t("call.bargedIn", { name: name });
  else if (isLive && call.hearing && !call.speaking && !call.muted) status = t("call.hearing");
  const halo = call.status === "error" ? "is-error" : barged ? "is-barge" : call.speaking ? "is-speaking" : live.running ? "is-working" : call.muted ? "" : isLive ? "is-listening" : "";
  return { status, shimmer, barged, halo };
}
