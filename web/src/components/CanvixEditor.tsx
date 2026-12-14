import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { api, apiUpload, enc } from "../api";
import { saveCreationVersion } from "../lib/workApi";
import {
  addTextLayer,
  createDoc,
  layerBounds,
  moveLayer,
  parseDoc,
  removeLayer,
  serializeDoc,
  setRetouch,
  updateLayer,
  type EditorDoc,
  type GuideLine,
} from "../lib/creative-graphics/editor";
import "./CanvixEditor.css";

/**
 * Canvix editor (CG01 branché ; REA-CG08 retouche, REA-CG15 export) : l'image générée ouverte depuis
 * l'Atelier reste immuable — textes déplaçables (avec le snapping CG01) et retouche vivent dans un
 * document typé (lib/creative-graphics/editor.ts) rendu sur canvas. L'export télécharge le PNG aplati
 * (ce que l'on voit) et le JSON du projet (ids stables + révision, ré-importable). « Enregistrer dans
 * Sklubot » téléverse le PNG aplati (rendu propre, sans guides) dans la bibliothèque du bot et l'ajoute
 * comme nouvelle version de la création (409 si la création a changé entre-temps).
 */
interface ImageGenStatus { configured: boolean; model: string | null; ownKey: boolean; cost: { usd: number; known: boolean; free: boolean } }

function loadImageEl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load"));
    img.src = src;
  });
}

export function CanvixEditor({ imageUrl, title, botId, creationId, baseVersionId, onClose, onSaved }: { imageUrl: string; title: string; botId: string; creationId: string; baseVersionId: string | null; onClose: () => void; onSaved?: () => void }) {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const [doc, setDoc] = useState<EditorDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [guides, setGuides] = useState<GuideLine[]>([]);
  const [draft, setDraft] = useState("");
  const [fontSize, setFontSize] = useState(36);
  const [color, setColor] = useState("#ffffff");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [genPrompt, setGenPrompt] = useState("");
  const [genBusy, setGenBusy] = useState(false);
  const [genConfirm, setGenConfirm] = useState(false);
  const [genStatus, setGenStatus] = useState<ImageGenStatus | null>(null);

  useEffect(() => {
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (!live) return;
      imgRef.current = img;
      const scale = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
      setDoc(createDoc(Math.max(1, Math.round(img.naturalWidth * scale)), Math.max(1, Math.round(img.naturalHeight * scale))));
    };
    img.onerror = () => {
      if (live) setError(t("canvix.loadError"));
    };
    img.src = imageUrl;
    return () => {
      live = false;
    };
  }, [imageUrl, t]);

  useEffect(() => {
    let live = true;
    api<ImageGenStatus>("GET", "/design/image/status").then((s) => { if (live) setGenStatus(s); }).catch(() => { if (live) setGenStatus(null); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const draw = useCallback((clean = false) => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !doc) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { brightness: b, contrast: c, saturation: s } = doc.retouch;
    ctx.filter = `brightness(${1 + b / 100}) contrast(${1 + c / 100}) saturate(${1 + s / 100})`;
    ctx.drawImage(img, 0, 0, doc.width, doc.height);
    ctx.filter = "none";
    ctx.textBaseline = "top";
    const lw = Math.max(1, doc.width / 800);
    for (const l of doc.layers) {
      ctx.font = `600 ${l.fontSize}px system-ui, sans-serif`;
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, l.x, l.y);
      if (l.id === selectedId && !clean) {
        const bb = layerBounds(l);
        ctx.strokeStyle = "#e91e63";
        ctx.lineWidth = lw;
        ctx.strokeRect(bb.x, bb.y, bb.width, bb.height);
      }
    }
    if (guides.length && !clean) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#e91e63";
      ctx.lineWidth = lw;
      for (const g of guides) {
        ctx.beginPath();
        if (g.axis === "x") {
          ctx.moveTo(g.position, 0);
          ctx.lineTo(g.position, doc.height);
        } else {
          ctx.moveTo(0, g.position);
          ctx.lineTo(doc.width, g.position);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [doc, guides, selectedId]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    setSaved(false);
  }, [doc]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!doc) return;
    const p = point(e);
    const hit = [...doc.layers].reverse().find((l) => {
      const b = layerBounds(l);
      return p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
    });
    if (hit) {
      setSelectedId(hit.id);
      dragRef.current = { id: hit.id, dx: p.x - hit.x, dy: p.y - hit.y };
      canvasRef.current?.setPointerCapture(e.pointerId);
    } else {
      setSelectedId(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || !doc) return;
    const p = point(e);
    const r = moveLayer(doc, d.id, p.x - d.dx, p.y - d.dy);
    setDoc(r.doc);
    setGuides(r.guides);
  };

  const endDrag = () => {
    dragRef.current = null;
    setGuides([]);
  };

  const selected = doc?.layers.find((l) => l.id === selectedId) ?? null;
  const base = (title.replace(/\.[^.]+$/, "") || "image").replace(/[^\w-]+/g, "-");

  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const exportPng = () => {
    draw(true);
    canvasRef.current?.toBlob((b) => { if (b) download(b, `${base}-canvix.png`); draw(); }, "image/png");
  };
  const exportJson = () => {
    if (doc) download(new Blob([serializeDoc(doc)], { type: "application/json" }), `${base}.canvix.json`);
  };
  const saveVersion = async () => {
    if (!doc || saving) return;
    setSaving(true);
    setError(null);
    try {
      draw(true);
      const blob = await new Promise<Blob | null>((ok) => canvasRef.current?.toBlob(ok, "image/png"));
      draw();
      if (!blob) throw new Error("png");
      const file = new File([blob], `${base}-canvix.png`, { type: "image/png" });
      const { attachment } = await apiUpload<{ attachment: { path: string } }>(`/bots/${enc(botId)}/uploads`, file);
      await saveCreationVersion(creationId, { baseVersionId, summary: t("canvix.saveSummary"), files: [{ path: attachment.path }], sources: [] });
      setSaved(true);
      onSaved?.();
    } catch {
      setError(t("canvix.saveError"));
    } finally {
      setSaving(false);
    }
  };
  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = parseDoc(await file.text());
      setDoc(parsed);
      setSelectedId(null);
      setError(null);
    } catch {
      setError(t("canvix.loadError"));
    }
  };

  const generate = async () => {
    if (genBusy || !genStatus?.configured) return;
    const cost = genStatus.cost;
    if (cost.known && cost.usd > 0 && !genConfirm) {
      setGenConfirm(true);
      return;
    }
    setGenBusy(true);
    setError(null);
    try {
      const r = await api<{ src: string }>("POST", "/design/image", {
        prompt: genPrompt.trim() || t("canvix.genPrompt"),
        botId,
        confirm: true,
        acceptUsd: cost.usd,
        nonce: crypto.randomUUID(),
      });
      const img = await loadImageEl(r.src);
      imgRef.current = img;
      const scale = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
      setDoc(createDoc(Math.max(1, Math.round(img.naturalWidth * scale)), Math.max(1, Math.round(img.naturalHeight * scale))));
      setSelectedId(null);
      setGuides([]);
      setGenConfirm(false);
    } catch {
      setError(t("canvix.genFailed"));
      setGenConfirm(false);
    } finally {
      setGenBusy(false);
    }
  };

  const addLayer = () => {
    if (!doc) return;
    const next = addTextLayer(doc, draft.trim() || t("canvix.textLabel"), { fontSize, color });
    setDoc(next);
    setSelectedId(next.layers[next.layers.length - 1]?.id ?? null);
  };

  return (
    <div className="canvix-overlay" role="dialog" aria-modal="true" aria-label={t("canvix.title")}>
      <div className="canvix-panel">
        <header className="canvix-head">
          <div>
            <h3>{t("canvix.title")}</h3>
            <p className="canvix-sub">{title}</p>
          </div>
          <button type="button" className="btn btn-small btn-ghost" onClick={onClose}>{t("canvix.close")}</button>
        </header>
        <div className="canvix-canvas-wrap">
          {error ? <p className="canvix-error">{error}</p> : doc && (
            <canvas
              ref={canvasRef}
              width={doc.width}
              height={doc.height}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          )}
        </div>
        <aside className="canvix-side">
          <div className="canvix-gen">
            <label>
              {t("canvix.genPrompt")}
              <textarea rows={3} value={genPrompt} disabled={!genStatus?.configured || genBusy} placeholder={t("canvix.genPrompt")} onChange={(e) => setGenPrompt(e.target.value)} />
            </label>
            <p className="canvix-hint">{t("canvix.genHint")}</p>
            {genStatus && !genStatus.configured ? (
              <p className="canvix-hint">{t("canvix.genUnavailable")}</p>
            ) : (
              <button type="button" className="btn btn-small" disabled={!genStatus?.configured || genBusy} onClick={() => { void generate(); }}>
                {genBusy ? t("canvix.generating") : genConfirm && genStatus ? `${t("canvix.genConfirm")} (${genStatus.cost.usd} $)` : t("canvix.generate")}
              </button>
            )}
          </div>
          <p className="canvix-hint">{t("canvix.hint")}</p>
          <label>
            {t("canvix.textLabel")}
            <input
              type="text"
              value={selected ? selected.text : draft}
              disabled={!doc}
              onChange={(e) => {
                if (selected && doc) setDoc(updateLayer(doc, selected.id, { text: e.target.value }));
                else setDraft(e.target.value);
              }}
            />
          </label>
          <label>
            {t("canvix.fontSize")} : {selected ? selected.fontSize : fontSize}
            <input
              type="range" min={8} max={200} step={1}
              value={selected ? selected.fontSize : fontSize}
              disabled={!doc}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (selected && doc) setDoc(updateLayer(doc, selected.id, { fontSize: v }));
                else setFontSize(v);
              }}
            />
          </label>
          <label>
            {t("canvix.color")}
            <input
              type="color"
              value={selected ? selected.color : color}
              disabled={!doc}
              onChange={(e) => {
                if (selected && doc) setDoc(updateLayer(doc, selected.id, { color: e.target.value }));
                else setColor(e.target.value);
              }}
            />
          </label>
          <div className="canvix-row">
            <button type="button" className="btn btn-small" disabled={!doc} onClick={addLayer}>{t("canvix.addText")}</button>
            {selected && (
              <button
                type="button" className="btn btn-small btn-ghost"
                onClick={() => {
                  if (doc) setDoc(removeLayer(doc, selected.id));
                  setSelectedId(null);
                }}
              >
                {t("canvix.deleteLayer")}
              </button>
            )}
          </div>
          <label>
            {t("canvix.brightness")} : {doc?.retouch.brightness ?? 0}
            <input type="range" min={-100} max={100} step={1} value={doc?.retouch.brightness ?? 0} disabled={!doc} onChange={(e) => doc && setDoc(setRetouch(doc, { brightness: Number(e.target.value) }))} />
          </label>
          <label>
            {t("canvix.contrast")} : {doc?.retouch.contrast ?? 0}
            <input type="range" min={-100} max={100} step={1} value={doc?.retouch.contrast ?? 0} disabled={!doc} onChange={(e) => doc && setDoc(setRetouch(doc, { contrast: Number(e.target.value) }))} />
          </label>
          <label>
            {t("canvix.saturation")} : {doc?.retouch.saturation ?? 0}
            <input type="range" min={-100} max={100} step={1} value={doc?.retouch.saturation ?? 0} disabled={!doc} onChange={(e) => doc && setDoc(setRetouch(doc, { saturation: Number(e.target.value) }))} />
          </label>
          <div className="canvix-row">
            <button type="button" className="btn btn-small" disabled={!doc} onClick={exportPng}>{t("canvix.exportPng")}</button>
            <button type="button" className="btn btn-small btn-ghost" disabled={!doc} onClick={exportJson}>{t("canvix.exportJson")}</button>
            <button type="button" className="btn btn-small btn-ghost" disabled={!doc || saving} onClick={() => { void saveVersion(); }}>{t("canvix.save")}</button>
          </div>
          {saved && <p className="canvix-hint">{t("canvix.saved")}</p>}
          <label className="canvix-import">
            {t("canvix.importJson")}
            <input
              type="file" accept="application/json,.json" disabled={!doc}
              onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ""; }}
            />
          </label>
        </aside>
      </div>
    </div>
  );
}
