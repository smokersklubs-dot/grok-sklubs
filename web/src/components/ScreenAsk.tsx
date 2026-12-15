import { useEffect, useRef, useState } from "react";
import { api, apiUpload, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { sendKeysFor } from "../../../mobile/shared/sendKey";
import { clampRect, normalizeRect, toCropSpace, translatePoints, type Pt, type Rect } from "../lib/screenAskGeom";
import type { Row } from "../types";
import { Icon } from "./Icon";
import { ErrorNote, Modal } from "./ui";
import "./ScreenAsk.css";

/**
 * Screen-ask: capture your screen (browser picker), select a zone, optionally hide parts or
 * annotate, ask — only the selected zone (masks applied) is sent to the bot as a picture.
 * The capture is a single frame frozen at pick time; the original screen is never touched again.
 */
export function ScreenAsk({ botId, onClose }: { botId: string; onClose: () => void }) {
  const t = useT();
  const showToast = useStore((s) => s.showToast);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Pt[][]>([]);
  const dragRef = useRef<{ mode: "select" | "mask" | "pen"; start: Pt; current: Pt } | null>(null);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [sel, setSel] = useState<Rect | null>(null);
  const [masks, setMasks] = useState<Rect[]>([]);
  const [liveRect, setLiveRect] = useState<Rect | null>(null);
  const [tick, setTick] = useState(0);
  const [mode, setMode] = useState<"select" | "mask" | "pen">("select");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unsupported = typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia;

  const capture = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      try {
        const video = document.createElement("video");
        video.srcObject = stream;
        await Promise.race([
          video.play(),
          new Promise((_, reject) => setTimeout(() => reject(new Error("frame timeout")), 6000)),
        ]);
        if (!video.videoWidth || !video.videoHeight) throw new Error("no frame");
        const scale = Math.min(1, 2560 / Math.max(video.videoWidth, video.videoHeight));
        const w = Math.max(1, Math.round(video.videoWidth * scale));
        const h = Math.max(1, Math.round(video.videoHeight * scale));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d");
        if (!g) throw new Error("canvas");
        g.drawImage(video, 0, 0, w, h);
        frameRef.current = c;
        strokesRef.current = [];
        setSel(null);
        setMasks([]);
        setLiveRect(null);
        setFrameUrl(c.toDataURL("image/png"));
      } finally {
        stream.getTracks().forEach((tr) => tr.stop());
      }
    } catch (e) {
      setError(e instanceof Error && e.name === "NotAllowedError" ? t("screenask.cancelled") : errText(e));
    }
  };

  useEffect(() => {
    const overlay = overlayRef.current;
    const frame = frameRef.current;
    if (!overlay || !frame) return;
    if (overlay.width !== frame.width || overlay.height !== frame.height) {
      overlay.width = frame.width;
      overlay.height = frame.height;
    }
    const g = overlay.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, overlay.width, overlay.height);
    const lw = Math.max(2, Math.round(frame.width / 400));
    const effectiveSel = liveRect && dragRef.current?.mode === "select" ? liveRect : sel;
    if (effectiveSel) {
      g.fillStyle = "rgba(0,0,0,0.45)";
      g.beginPath();
      g.rect(0, 0, frame.width, frame.height);
      g.rect(effectiveSel.x, effectiveSel.y, effectiveSel.w, effectiveSel.h);
      g.fill("evenodd");
    }
    g.strokeStyle = "#e91e63";
    g.lineWidth = lw;
    if (effectiveSel) g.strokeRect(effectiveSel.x, effectiveSel.y, effectiveSel.w, effectiveSel.h);
    g.fillStyle = "#000";
    for (const m of masks) g.fillRect(m.x, m.y, m.w, m.h);
    if (liveRect && dragRef.current?.mode === "mask") {
      g.fillStyle = "rgba(0,0,0,0.85)";
      g.fillRect(liveRect.x, liveRect.y, liveRect.w, liveRect.h);
    }
    g.strokeStyle = "#e91e63";
    g.lineWidth = Math.max(2, lw * 1.5);
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const stroke of strokesRef.current) {
      if (stroke.length < 2) continue;
      g.beginPath();
      g.moveTo(stroke[0].x, stroke[0].y);
      for (const p of stroke.slice(1)) g.lineTo(p.x, p.y);
      g.stroke();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameUrl, sel, masks, liveRect, tick]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const c = overlayRef.current as HTMLCanvasElement;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!frameUrl) return;
    const p = point(e);
    dragRef.current = { mode, start: p, current: p };
    if (mode === "pen") strokesRef.current.push([p]);
    setLiveRect({ x: p.x, y: p.y, w: 0, h: 0 });
    overlayRef.current?.setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const p = point(e);
    d.current = p;
    if (d.mode === "pen") {
      const last = strokesRef.current[strokesRef.current.length - 1];
      if (last) last.push(p);
      setTick((n) => n + 1);
    } else {
      setLiveRect(normalizeRect(d.start, p));
    }
  };

  const onUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    const frame = frameRef.current;
    if (!frame) return;
    const r = clampRect(normalizeRect(d.start, d.current), frame.width, frame.height);
    if (d.mode === "select" && r.w >= 8 && r.h >= 8) setSel(r);
    if (d.mode === "mask" && r.w >= 4 && r.h >= 4) setMasks((m) => [...m, r]);
    setLiveRect(null);
  };

  const send = async () => {
    const frame = frameRef.current;
    if (!frame || busy) return;
    setBusy(true);
    setError(null);
    try {
      const crop = sel ? clampRect(sel, frame.width, frame.height) : { x: 0, y: 0, w: frame.width, h: frame.height };
      if (crop.w < 8 || crop.h < 8) throw new Error("empty selection");
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(crop.w));
      out.height = Math.max(1, Math.round(crop.h));
      const g = out.getContext("2d");
      if (!g) throw new Error("canvas");
      g.drawImage(frame, crop.x, crop.y, crop.w, crop.h, 0, 0, out.width, out.height);
      g.fillStyle = "#000";
      for (const m of toCropSpace(masks, crop)) g.fillRect(m.x, m.y, m.w, m.h);
      g.strokeStyle = "#e91e63";
      g.lineWidth = Math.max(2, Math.round(frame.width / 300));
      g.lineCap = "round";
      g.lineJoin = "round";
      for (const stroke of strokesRef.current) {
        const pts = translatePoints(stroke, -crop.x, -crop.y);
        if (pts.length < 2) continue;
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
        g.stroke();
      }
      const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, "image/png"));
      if (!blob) throw new Error("png");
      const file = new File([blob], `ecran-${new Date().toISOString().replace(/[:.]/g, "-")}.png`, { type: "image/png" });
      const { attachment } = await apiUpload<{ attachment: { path: string } }>(`/bots/${enc(botId)}/uploads`, file);
      const text = question.trim() || t("screenask.defaultQuestion");
      const keys = sendKeysFor(botId);
      const r = await api<{ row: Row }>("POST", `/bots/${enc(botId)}/messages`, { text, attachments: [attachment.path], clientKey: keys.keyFor(JSON.stringify([text, [attachment.path], false])) });
      keys.done();
      useStore.getState().addRows(botId, [r.row]);
      showToast(t("passage.sent"));
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t("screenask.title")} onClose={onClose} size="xl" className="screenask">
      <p className="muted small">{t("screenask.intro")}</p>
      {unsupported ? (
        <p className="muted">{t("screenask.unsupported")}</p>
      ) : !frameUrl ? (
        <button type="button" className="btn btn-primary" onClick={() => void capture()}>
          <Icon name="monitor" size={16} /> {t("screenask.capture")}
        </button>
      ) : (
        <>
          <div className="screenask-stage">
            <img src={frameUrl} alt="" />
            <canvas ref={overlayRef} className="screenask-overlay" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
          </div>
          <div className="screenask-tools" role="toolbar" aria-label={t("screenask.title")}>
            <button type="button" className={`btn btn-small ${mode === "select" ? "btn-accent" : ""}`} aria-pressed={mode === "select"} onClick={() => setMode("select")}>
              <Icon name="fullscreen" size={14} /> {t("screenask.select")}
            </button>
            <button type="button" className={`btn btn-small ${mode === "mask" ? "btn-accent" : ""}`} aria-pressed={mode === "mask"} onClick={() => setMode("mask")}>
              <Icon name="eyeOff" size={14} /> {t("screenask.hide")}
            </button>
            <button type="button" className={`btn btn-small ${mode === "pen" ? "btn-accent" : ""}`} aria-pressed={mode === "pen"} onClick={() => setMode("pen")}>
              <Icon name="edit" size={14} /> {t("screenask.pen")}
            </button>
          </div>
          <label className="sr-only" htmlFor="screenask-q">{t("screenask.question")}</label>
          <input id="screenask-q" className="input screenask-q" type="text" value={question} placeholder={t("screenask.question")} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void send(); } }} />
          <div className="screenask-row">
            <button type="button" className="btn btn-small btn-ghost" onClick={() => void capture()}>{t("screenask.recapture")}</button>
            <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => void send()}>
              {t(busy ? "common.working" : "screenask.send")}
            </button>
          </div>
        </>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </Modal>
  );
}
