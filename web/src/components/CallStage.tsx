import { useEffect, useRef, type RefObject } from "react";
import "./CallStage.css";
import { useT } from "../i18n";
import { useStore } from "../store";
import { bargeIn, endCall, setMuted } from "../lib/call";
import { callClock } from "../lib/format";
import { accentStyle } from "../lib/colors";
import { getMicLevel, getVoiceLevel } from "../lib/voiceLevel";
import type { Bot } from "../types";
import { BotAvatar } from "./Avatar";
import { MicPicker } from "./MicPicker";
import { IconButton, useDialogFocus } from "./ui";

/**
 * The call in full screen (« mode appel »): the companion in large, its halo showing whether it listens, thinks or
 * speaks (the same states as the call bar, CallBar.tsx callView), the last captions, and the controls. Esc or
 * « Réduire » goes back to the bar; nothing about the call changes. Only the words are kept, never the sound.
 * The aura breathes with the real sound: the user's microphone while the companion listens, the companion's own
 * voice while it speaks, a slow turning arc while it thinks. The level is written as a CSS variable on each frame
 * (no React render), and stays still under « réduire les animations ».
 */
function useAuraLevel(ref: RefObject<HTMLDivElement | null>, mode: "listen" | "speak" | "think" | "idle") {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { el.style.setProperty("--lvl", "0"); return; }
    let raf = 0, smooth = 0;
    const tick = () => {
      const raw = mode === "speak" ? getVoiceLevel() : mode === "listen" ? getMicLevel() : 0;
      smooth += (raw - smooth) * (raw > smooth ? 0.45 : 0.12);
      el.style.setProperty("--lvl", smooth.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ref, mode]);
}

export function CallStage({ bot, status, shimmer, halo, barged, now, canInterrupt, onClose }: {
  bot: Bot; status: string; shimmer: boolean; halo: string; barged: boolean; now: number; canInterrupt: boolean; onClose: () => void;
}) {
  const t = useT();
  const call = useStore((s) => s.call);
  const root = useRef<HTMLDivElement>(null);
  const aura = useRef<HTMLDivElement>(null);
  const captions = useRef<HTMLDivElement>(null);
  const lastText = useStore((s) => s.call?.lines.at(-1)?.text ?? "");
  // The newest words always stay in view (a long answer scrolls the older lines away).
  useEffect(() => { const el = captions.current; if (el) el.scrollTop = el.scrollHeight; }, [lastText]);
  const mode = halo === "is-speaking" ? "speak" : halo === "is-working" ? "think" : halo === "is-listening" ? "listen" : "idle";
  useAuraLevel(aura, mode);
  useDialogFocus(root); // once, on « Réduire »: the clock renders this again every second
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!call) return null;
  const isLive = call.status === "live";
  const tail = call.lines.slice(-3);
  return (
    <div ref={root} className={`call-stage is-${mode}`} style={accentStyle(bot.color, bot.character?.customColor)} role="dialog" aria-modal="true" tabIndex={-1} aria-label={t("call.stage.aria", { name: bot.name })}>
      <header className="call-stage-head">
        <span className="call-stage-clock">{isLive && call.startedAt ? callClock(now - call.startedAt) : ""}</span>
        <button type="button" data-autofocus className="btn btn-small btn-ghost" onClick={onClose}>{t("call.stage.close")}</button>
      </header>
      <div className="call-stage-body">
        <div ref={aura} className={`call-aura ${halo}`}>
          <span className="call-aura-glow" aria-hidden="true" />
          <span className="call-aura-ring r1" aria-hidden="true" />
          <span className="call-aura-ring r2" aria-hidden="true" />
          <span className="call-aura-ring r3" aria-hidden="true" />
          <span className="call-aura-arc" aria-hidden="true" />
          <span className="call-aura-companion"><BotAvatar bot={bot} size={176} named /></span>
        </div>
        <h2 className="call-stage-name">{bot.name}</h2>
        <p className={`call-stage-status ${shimmer ? "shimmer" : ""} ${barged ? "is-barge" : ""}`} role="status">{status}</p>
        <div ref={captions} className="call-stage-captions" aria-live="polite">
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
