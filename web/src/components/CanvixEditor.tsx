import { useCallback, useEffect, useRef, useState } from "react";
import { useT, useLocale } from "../i18n";
import { ImageCropControls } from "./ImageCropControls";
import { ApiError, api, apiUpload, enc } from "../api";
import { loadCanvix, saveCanvix, type CanvixInput, type CanvixSave } from "../lib/creative-graphics/persistence";
import { MAX_PROJECT_BYTES } from "../lib/creative-graphics/project";
import { canvixPng, paintCanvix } from "../lib/creative-graphics/render";
import { saveCreationVersion } from "../lib/workApi";
import { newUuid } from "../lib/uuid";
import {
  addTextLayer,
  layerBounds,
  moveLayer,
  parseDoc,
  removeLayer,
  serializeDoc,
  setRetouch,
  setImageCrop,
  backgroundReplaced,
  updateLayer,
  type EditorDoc,
  type GuideLine,
} from "../lib/creative-graphics/editor";
import "./CanvixEditor.css";

/**
 * Canvix editor (CG01 branché ; REA-CG08 retouche, REA-CG15 export) : l'image générée ouverte depuis
 * l'Atelier reste immuable — textes déplaçables (avec le snapping CG01) et retouche vivent dans un
 * document typé rendu sur canvas. Une version native conserve le PNG propre, le JSON des calques et
 * une copie sans retouche de la source, avec leurs empreintes. Réouvrir retrouve ce document précis,
 * jamais des calques vides posés sur son rendu aplati. Les versions existantes et les conflits restent
 * sous l'autorité de Créations ; aucun écrasement du document sur lequel quelqu'un d'autre travaille.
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

export function CanvixEditor({ input, title, botId, creationId, onClose, onSaved }: { input: CanvixInput; title: string; botId: string; creationId: string; onClose: () => void; onSaved?: () => void }) {
  const t = useT(), locale=useLocale();
  const replacementHint=({fr:"Le nouveau fond remplace seulement l’image. Tous les textes, leurs positions et les réglages restent.",en:"Only the background changes. Every text layer, position and adjustment is kept.",zh:"仅替换背景，保留所有文字图层、位置和调整。",es:"Solo cambia el fondo; se conservan los textos, sus posiciones y los ajustes.",de:"Nur der Hintergrund wird ersetzt. Texte, Positionen und Anpassungen bleiben erhalten.",it:"Cambia solo lo sfondo; testi, posizioni e regolazioni restano.",pt:"Só o fundo muda; textos, posições e ajustes são mantidos.",ja:"背景だけを置き換えます。テキスト、位置、調整は保持されます。",ar:"تتغير الخلفية فقط، وتبقى النصوص ومواضعها والإعدادات.",hi:"केवल पृष्ठभूमि बदलती है। टेक्स्ट, स्थान और समायोजन सुरक्षित रहते हैं।"} as Record<string,string>)[locale] ?? "Only the background changes. All editable layers are kept.";
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const baseRef = useRef<CanvixSave>({ baseVersionId: input.baseVersionId, preview: input.preview, source: null, project: null });
  const [doc, setDoc] = useState<EditorDoc | null>(null);
  const docRef=useRef(doc);docRef.current=doc;
  const [previousOverlay,setPreviousOverlay]=useState<EditorDoc|null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [guides, setGuides] = useState<GuideLine[]>([]);
  const [draft, setDraft] = useState("");
  const [fontSize, setFontSize] = useState(36);
  const [color, setColor] = useState("#ffffff");
  const [saving, setSaving] = useState(false);
  const [savedDoc, setSavedDoc] = useState<EditorDoc | null>(null);
  const [saved, setSaved] = useState(false);
  const [genPrompt, setGenPrompt] = useState("");
  const [genBusy, setGenBusy] = useState(false);
  const [genConfirm, setGenConfirm] = useState<string | null>(null);
  const generation = useRef(false), generationEpoch = useRef(0);
  const [previousBackground, setPreviousBackground] = useState<HTMLImageElement | null>(null);
  const [genStatus, setGenStatus] = useState<ImageGenStatus | null>(null);

  useEffect(() => {
    let live = true;
    generationEpoch.current++; setGenConfirm(null); setPreviousBackground(null);setPreviousOverlay(null);
    let dispose = () => {};
    setDoc(null); setError(null); setLoadFailed(false); setSavedDoc(null);
    loadCanvix(botId, creationId, input).then(loaded => {
      if (!live) { loaded.dispose(); return; }
      dispose = loaded.dispose;
      imgRef.current = loaded.image;
      baseRef.current = { baseVersionId: input.baseVersionId, preview: input.preview, source: loaded.source, project: loaded.project };
      setDoc(loaded.doc);
    }, () => { if (live) setLoadFailed(true); });
    return () => { live = false; generationEpoch.current++; dispose(); };
  }, [botId, creationId, input]);

  useEffect(() => {
    let live = true;
    api<ImageGenStatus>("GET", "/design/image/status").then((s) => { if (live) setGenStatus(s); }).catch(() => { if (live) setGenStatus(null); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving && !generation.current) onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose, saving]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !doc) return;
    paintCanvix(canvas, img, doc, selectedId, guides);
  }, [doc, guides, selectedId]);

  useEffect(() => {
    draw();
  }, [draw]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current as HTMLCanvasElement;
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!doc || saving) return;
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
    if (!d || !doc || saving) return;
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

  const exportPng = async () => {
    if (!doc || !imgRef.current) return;
    try { download(await canvixPng(imgRef.current, doc), `${base}-canvix.png`); }
    catch { setError(t("canvix.saveError")); }
  };
  const exportJson = () => {
    if (doc) download(new Blob([serializeDoc(doc)], { type: "application/json" }), `${base}.canvix.json`);
  };
  const saveVersion = async () => {
    if (!doc || !imgRef.current || saving || generation.current) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await saveCanvix(botId, creationId, baseRef.current, imgRef.current, doc, title, t("canvix.saveSummary"));
      baseRef.current = { baseVersionId: saved.version.id, preview: saved.preview, source: saved.source, project: saved.project };
      setSavedDoc(doc);
      onSaved?.();
    } catch (e) {
      const latest = e instanceof ApiError && e.status === 409 ? (e.details as { latest?: { n?: number } } | undefined)?.latest?.n : undefined;
      setError(latest ? t("atelier.conflict.version", { n: latest }) : t("canvix.saveError"));
    } finally {
      setSaving(false);
    }
  };
  const importJson = async (file: File | undefined) => {
    if (!file || saving || generation.current || !docRef.current) return;
    const epoch=generationEpoch.current, start=docRef.current;
    try {
      if (file.size > MAX_PROJECT_BYTES) throw new Error("Canvix project too large");
      const parsed = parseDoc(await file.text());
      if(epoch!==generationEpoch.current||generation.current||docRef.current!==start)return;
      setPreviousOverlay(start); setDoc(parsed);
      setSelectedId(null);
      setError(null);
    } catch {
      setError(t("canvix.loadError"));
    }
  };

  const intent = genStatus && genPrompt.trim() ? JSON.stringify([botId,creationId,genPrompt.trim(),genStatus.model,genStatus.cost]) : null;
  const generate = async () => {
    if (generation.current || saving || !genStatus?.configured || !doc || !intent) return;
    const cost = genStatus.cost;
    if (genConfirm !== intent) { setGenConfirm(intent); return; }
    generation.current = true;
    const epoch = generationEpoch.current;
    setGenBusy(true);
    setError(null);
    try {
      const r = await api<{ src: string }>("POST", "/design/image", {
        prompt: genPrompt.trim(),
        botId,
        confirm: true,
        acceptUsd: cost.usd,
        nonce: newUuid(),
      });
      const img = await loadImageEl(r.src);
      if (epoch !== generationEpoch.current) return;
      if (!img.naturalWidth || !img.naturalHeight) throw Error("Image unavailable");
      setPreviousBackground(imgRef.current);
      imgRef.current = img;
      setDoc(current => current ? backgroundReplaced(current) : current);
      dragRef.current = null; setGuides([]);
      setGenConfirm(null);
    } catch {
      if (epoch === generationEpoch.current) setError(t("canvix.genFailed"));
      setGenConfirm(null);
    } finally {
      generation.current = false; setGenBusy(false);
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
          <button type="button" className="btn btn-small btn-ghost" disabled={saving || genBusy} onClick={onClose}>{t("canvix.close")}</button>
        </header>
        <div className="canvix-canvas-wrap">
          {doc && (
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
          {(error || loadFailed) && <p className="canvix-error" role="alert">{error || t("canvix.loadError")}</p>}
          <div className="canvix-gen">
            <label>
              {t("canvix.genPrompt")}
              <textarea aria-label={t("canvix.genPrompt")} rows={3} value={genPrompt} disabled={!genStatus?.configured || genBusy} placeholder={t("canvix.genPrompt")} onChange={(e) => {setGenPrompt(e.target.value); setGenConfirm(null);}} />
            </label>
            <p className="canvix-hint">{replacementHint}</p>
            {genStatus?.configured && <p className="canvix-hint">{genStatus.cost.known ? genStatus.cost.free ? t("cvx.ai.free") : t("cvx.ai.price",{usd:genStatus.cost.usd}) : t("cvx.ai.priceUnknown")}</p>}
            {genStatus && !genStatus.configured ? (
              <p className="canvix-hint">{t("canvix.genUnavailable")}</p>
            ) : (
              <button type="button" className="btn btn-small" disabled={!genStatus?.configured || genBusy || saving || !doc || !intent} onClick={() => { void generate(); }}>
                {genBusy ? t("canvix.generating") : genConfirm !== null && genConfirm === intent && genStatus ? (genStatus.cost.known ? `${t("canvix.genConfirm")} (${genStatus.cost.usd} $)` : t("canvix.genConfirm")) : t("canvix.generate")}
              </button>
            )}
          </div>
          {previousBackground && <button className="btn btn-small btn-ghost" type="button" disabled={saving || genBusy} onClick={()=>{imgRef.current=previousBackground;setPreviousBackground(null);setDoc(d=>d?backgroundReplaced(d):d);}}>{t("cvx.undo")} · {t("cvx.image")}</button>}
          <p className="canvix-hint">{t("canvix.hint")}</p>
          <label>
            {t("canvix.textLabel")}
            <input
              type="text"
              value={selected ? selected.text : draft}
              disabled={!doc || saving}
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
              disabled={!doc || saving}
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
              disabled={!doc || saving}
              onChange={(e) => {
                if (selected && doc) setDoc(updateLayer(doc, selected.id, { color: e.target.value }));
                else setColor(e.target.value);
              }}
            />
          </label>
          <div className="canvix-row">
            <button type="button" className="btn btn-small" disabled={!doc || saving || doc.layers.length >= 200} onClick={addLayer}>{t("canvix.addText")}</button>
            {selected && (
              <button
                type="button" className="btn btn-small btn-ghost"
                disabled={saving}
                onClick={() => {
                  if (doc) setDoc(removeLayer(doc, selected.id));
                  setSelectedId(null);
                }}
              >
                {t("canvix.deleteLayer")}
              </button>
            )}
          </div>
          <ImageCropControls value={doc?.crop} disabled={!doc || saving || genBusy} onChange={crop => doc && setDoc(setImageCrop(doc,crop))} />
          <label>
            {t("canvix.brightness")} : {doc?.retouch.brightness ?? 0}
            <input type="range" min={-100} max={100} step={1} value={doc?.retouch.brightness ?? 0} disabled={!doc || saving} onChange={(e) => doc && setDoc(setRetouch(doc, { brightness: Number(e.target.value) }))} />
          </label>
          <label>
            {t("canvix.contrast")} : {doc?.retouch.contrast ?? 0}
            <input type="range" min={-100} max={100} step={1} value={doc?.retouch.contrast ?? 0} disabled={!doc || saving} onChange={(e) => doc && setDoc(setRetouch(doc, { contrast: Number(e.target.value) }))} />
          </label>
          <label>
            {t("canvix.saturation")} : {doc?.retouch.saturation ?? 0}
            <input type="range" min={-100} max={100} step={1} value={doc?.retouch.saturation ?? 0} disabled={!doc || saving} onChange={(e) => doc && setDoc(setRetouch(doc, { saturation: Number(e.target.value) }))} />
          </label>
          <div className="canvix-row">
            <button type="button" className="btn btn-small" disabled={!doc} onClick={() => void exportPng()}>{t("canvix.exportPng")}</button>
            <button type="button" className="btn btn-small btn-ghost" disabled={!doc} onClick={exportJson}>{t("canvix.exportJson")}</button>
            <button type="button" className="btn btn-small btn-ghost" disabled={!doc || saving || genBusy} onClick={() => { void saveVersion(); }}>{t("canvix.save")}</button>
          </div>
          {savedDoc && savedDoc === doc && <p className="canvix-hint" role="status">{t("canvix.saved")}</p>}
          {previousOverlay&&<button className="btn btn-small btn-ghost" type="button" disabled={saving||genBusy} onClick={()=>{setDoc(previousOverlay);setPreviousOverlay(null);setSelectedId(null)}}>{t("cvx.undo")} · JSON</button>}
          <label className="canvix-import">
            {t("canvix.importJson")}
            <input
              type="file" accept="application/json,.json" disabled={!doc || saving || genBusy}
              onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ""; }}
            />
          </label>
        </aside>
      </div>
    </div>
  );
}
