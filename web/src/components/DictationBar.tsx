import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { Icon, Spinner } from "./Icon";
import type { DictationState } from "../lib/dictation";

/** One bar every this many ms: the wave scrolls from right to left while the user talks. */
const SAMPLE_MS = 60;
const BAR_W = 3;
const GAP = 2;

/**
 * Dictation in progress, under the text being written (like the big chat apps): the live wave of the voice, the time,
 * what happens next (« j'arrête après 2 s de silence »), ✕ to drop it and ✓ to finish. One tap starts, one tap ends.
 */
export function DictationBar({ state, level, silenceMs, liveText, onCancel, onDone }: { state: DictationState; level: () => number; silenceMs: number; /** Transcription en direct, une ligne épurée (les derniers mots dits). */ liveText?: string; onCancel: () => void; onDone: () => void }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const recording = state === "recording";

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext("2d");
    if (!el || !g) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const bars: number[] = [];
    let raf = 0;
    let last = 0;
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      if (ts - last < SAMPLE_MS) return;
      last = ts;
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      const max = Math.max(1, Math.floor(w / (BAR_W + GAP)));
      const v = recording ? Math.min(1, Math.max(0, level()) * 9) : 0;
      bars.push(reduced ? Math.min(v, 0.5) : v);
      while (bars.length > max) bars.shift();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.fillStyle = getComputedStyle(el).color;
      const x0 = w - bars.length * (BAR_W + GAP);
      bars.forEach((b, i) => {
        const bh = Math.max(2, b * (h - 2));
        g.globalAlpha = 0.35 + 0.65 * Math.min(1, b * 2 + 0.2);
        g.beginPath();
        g.roundRect?.(x0 + i * (BAR_W + GAP), (h - bh) / 2, BAR_W, bh, 1.5);
        if (!g.roundRect) g.rect(x0 + i * (BAR_W + GAP), (h - bh) / 2, BAR_W, bh);
        g.fill();
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [level, recording]);

  const secs = Math.max(0, Math.floor((now - since) / 1000));
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  const hint = !recording
    ? t("dictation.bar.writing")
    : silenceMs > 0
      ? t("dictation.bar.hint", { s: String(silenceMs / 1000).replace(".", ",") })
      : t("dictation.bar.hintManual");

  return (
    <div className={`dictation-bar is-${state}`} role="group" aria-label={t("dictation.bar.label")}>
      <button type="button" className="icon-btn dictation-bar-cancel" aria-label={t("dictation.bar.cancel")} title={t("dictation.bar.cancel")} onClick={onCancel}>
        <Icon name="close" size={18} />
      </button>
      <div className="dictation-bar-mid">
        <canvas ref={canvas} className="dictation-bar-wave" aria-hidden="true" />
        <div className="dictation-bar-info" aria-live="polite">
          {recording ? <span className="dictation-bar-dot" aria-hidden="true" /> : <Spinner size={12} />}
          <span className="dictation-bar-clock">{clock}</span>
          <span className="dictation-bar-hint">{liveText ? liveText.slice(-90) : hint}</span>
        </div>
      </div>
      <button type="button" className="dictation-bar-done" aria-label={t("dictation.bar.done")} title={t("dictation.bar.done")} onClick={onDone} disabled={!recording}>
        <Icon name="check" size={19} />
      </button>
    </div>
  );
}
