import { useEffect, useRef } from "react";
import "./CallStage.css";
import { useT } from "../i18n";
import { useStore } from "../store";
import { bargeIn, endCall, setMuted } from "../lib/call";
import { callClock } from "../lib/format";
import type { Bot } from "../types";
import { BotAvatar } from "./Avatar";
import { MicPicker } from "./MicPicker";
import { IconButton } from "./ui";

/**
 * The call in full screen (« mode appel »): the companion in large, its halo showing whether it listens, thinks or
 * speaks (the same states as the call bar, CallBar.tsx callView), the last captions, and the controls. Esc or
 * « Réduire » goes back to the bar; nothing about the call changes. Only the words are kept, never the sound.
 */
export function CallStage({ bot, status, shimmer, halo, barged, now, canInterrupt, onClose }: {
  bot: Bot; status: string; shimmer: boolean; halo: string; barged: boolean; now: number; canInterrupt: boolean; onClose: () => void;
}) {
  const t = useT();
  const call = useStore((s) => s.call);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!call) return null;
  const isLive = call.status === "live";
  const tail = call.lines.slice(-3);
  return (
    <div className="call-stage" role="dialog" aria-modal="true" aria-label={t("call.stage.aria", { name: bot.name })}>
      <header className="call-stage-head">
        <span className="call-stage-clock">{isLive && call.startedAt ? callClock(now - call.startedAt) : ""}</span>
        <button ref={close} type="button" className="btn btn-small btn-ghost" onClick={onClose}>{t("call.stage.close")}</button>
      </header>
      <div className="call-stage-body">
        <span className={`halo call-stage-halo ${halo}`}>
          <BotAvatar bot={bot} size={168} named />
        </span>
        <h2 className="call-stage-name">{bot.name}</h2>
        <p className={`call-stage-status ${shimmer ? "shimmer" : ""} ${barged ? "is-barge" : ""}`} role="status">{status}</p>
        <div className="call-stage-captions" aria-live="polite">
          {tail.length === 0
            ? <p className="caption is-placeholder">{call.muted ? t("call.mutedHint") : t("call.sayHi", { name: bot.name })}</p>
            : tail.map((l) => (
              <p key={l.id} className={`caption ${l.final ? "" : "is-partial"} is-${l.role}`}>
                <b>{l.role === "user" ? t("common.you") : bot.name}</b> {l.text}{l.cut && <span className="caption-cut"> — {t("call.cut")}</span>}
              </p>
            ))}
        </div>
      </div>
      <footer className="call-stage-controls">
        {canInterrupt && <button type="button" className="btn" onClick={bargeIn} title={t("call.interruptTitle")}>{t("call.interrupt")}</button>}
        <IconButton icon={call.muted ? "micOff" : "mic"} label={t(call.muted ? "call.unmute" : "call.mute")} active={call.muted} onClick={() => setMuted(!call.muted)} />
        {call.pipeline === "server" && <MicPicker />}
        <IconButton icon="phoneOff" label={t("call.hangUp")} className="is-hangup" onClick={() => { onClose(); endCall(); }} />
      </footer>
      <p className="call-privacy call-stage-privacy">{t("call.privacy")}</p>
    </div>
  );
}
