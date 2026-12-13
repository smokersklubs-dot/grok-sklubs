import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Stage, Layer as KLayer, Rect, Ellipse, Text, Image as KImage, Transformer } from "react-konva";
import type Konva from "konva";
import { useStore } from "../store";
import { Modal } from "./ui";
import { apply, assertDoc, commit, createDoc, history, parseDoc, redo, serializeDoc, undo, type Cmd, type GraphicDoc, type History, type Layer } from "../lib/creative-graphics/document";
import { snapGraphic } from "../lib/creative-graphics/snap";
import "./DesignStudio.css";

const STORE_KEY = "sklubs.design.draft.v1";
const PALETTE = ["--bot-bleu-nuit", "--bot-violet", "--bot-rose", "--bot-orange", "--bot-jaune-soleil", "--bot-emeraude", "--bot-turquoise", "--bot-blanc-perle", "--bot-charbon"];
const rid = () => "l" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
// Konva paints real colours: resolve a brand token (var(--x)) to its computed value.
const css = (v: string | undefined) => { const m = v?.match(/^var\((--[\w-]+)\)$/); return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || "#888" : v ?? "#888"; };

function PlacedImage({ layer, common }: { layer: Layer; common: Record<string, unknown> }) {
  const [img, setImg] = useState<HTMLImageElement>();
  useEffect(() => { const i = new window.Image(); i.onload = () => setImg(i); i.src = layer.src ?? ""; }, [layer.src]);
  return <KImage {...common} image={img} width={layer.width} height={layer.height} />;
}

export function DesignStudio({ onClose }: { onClose: () => void }) {
  const fr = useStore((s) => s.locale === "fr");
  const L = (a: string, b: string) => (fr ? a : b);
  const [h, setH] = useState<History>(() => {
    try { const raw = localStorage.getItem(STORE_KEY); if (raw) return history(parseDoc(raw)); } catch { /* corrupt draft: start clean */ }
    return history(createDoc(1080, 1080, "var(--bot-blanc-perle)"));
  });
  const doc = h.present;
  const [sel, setSel] = useState<string | null>(null);
  const [guides, setGuides] = useState<{ axis: string; position: number }[]>([]);
  const [error, setError] = useState(""), [saved, setSaved] = useState(true);
  const stageRef = useRef<Konva.Stage>(null), trRef = useRef<Konva.Transformer>(null), wrap = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 600, h: 600 });
  const fileRef = useRef<HTMLInputElement>(null), importRef = useRef<HTMLInputElement>(null);

  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); return () => ro.disconnect(); }, []);
  const scale = Math.max(0.05, Math.min((box.w - 24) / doc.width, (box.h - 24) / doc.height));

  const run = useCallback((cmd: Cmd) => { try { setH((p) => commit(p, apply(p.present, cmd))); setError(""); setSaved(false); } catch (e) { setError((e as Error).message); } }, []);
  // Autosave to a private local draft (server-side storage is a later tranche).
  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(STORE_KEY, serializeDoc(doc)); setSaved(true); } catch { /* quota */ } }, 600); return () => clearTimeout(t); }, [doc]);
  useEffect(() => { const n = stageRef.current?.findOne("#" + sel); trRef.current?.nodes(n && !doc.layers.find((l) => l.id === sel)?.locked ? [n] : []); trRef.current?.getLayer()?.batchDraw(); }, [sel, doc]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); setH((p) => (e.shiftKey ? redo(p) : undo(p))); }
      else if (e.key === "Delete" || e.key === "Backspace") { if (sel) { run({ op: "remove", id: sel }); setSel(null); } }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [sel, run]);

  const base = { visible: true, locked: false, rotation: 0, opacity: 1, provenance: { source: "manual" as const } };
  const add = (layer: Layer) => { run({ op: "add", layer }); setSel(layer.id); };
  const addText = () => add({ ...base, id: rid(), type: "text", name: L("Texte", "Text"), x: doc.width * 0.1, y: doc.height * 0.4, width: doc.width * 0.8, height: doc.width * 0.12, text: L("Votre texte", "Your text"), fontSize: Math.round(doc.width * 0.08), fill: "var(--bot-bleu-nuit)" });
  const addShape = (type: "rect" | "ellipse") => add({ ...base, id: rid(), type, name: type === "rect" ? L("Rectangle", "Rectangle") : L("Ellipse", "Ellipse"), x: doc.width * 0.25, y: doc.height * 0.25, width: doc.width * 0.5, height: doc.height * 0.5, fill: "var(--bot-violet)" });
  const addImage = (file: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 4_000_000) { setError(L("Image PNG, JPEG ou WebP de 4 Mo maximum.", "PNG, JPEG or WebP image up to 4 MB.")); return; }
    const r = new FileReader();
    r.onload = () => { const src = String(r.result), i = new window.Image(); i.onload = () => { const k = Math.min(1, (doc.width * 0.6) / i.width, (doc.height * 0.6) / i.height); add({ ...base, id: rid(), type: "image", name: file.name.slice(0, 80), x: 40, y: 40, width: Math.max(1, Math.round(i.width * k)), height: Math.max(1, Math.round(i.height * k)), src, provenance: { source: "import" } }); }; i.src = src; };
    r.readAsDataURL(file);
  };
  const exportPng = () => { const st = stageRef.current; if (!st) return; setSel(null); setTimeout(() => { const a = document.createElement("a"); a.href = st.toDataURL({ pixelRatio: 1 / scale }); a.download = "sklubs-design.png"; a.click(); }, 50); };
  const exportJson = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([serializeDoc(doc)], { type: "application/json" })); a.download = "sklubs-design.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const importJson = async (f: File) => { try { const d = parseDoc(await f.text()); assertDoc(d); setH((p) => commit(p, d)); setSel(null); setError(""); } catch (e) { setError((e as Error).message); } };

  const layers = useMemo(() => [...doc.layers].reverse(), [doc.layers]);
  const cur = doc.layers.find((l) => l.id === sel);
  const onDragMove = (l: Layer) => (e: Konva.KonvaEventObject<DragEvent>) => {
    const n = e.target, mv = { x: n.x(), y: n.y(), width: l.width, height: l.height };
    const r = snapGraphic(mv, doc.layers.filter((o) => o.id !== l.id && o.visible).map((o) => ({ x: o.x, y: o.y, width: o.width, height: o.height })), doc);
    n.x(mv.x + r.dx); n.y(mv.y + r.dy); setGuides(r.guides);
  };
  const common = (l: Layer) => ({
    id: l.id, x: l.x, y: l.y, rotation: l.rotation, opacity: l.opacity, visible: l.visible, draggable: !l.locked,
    onMouseDown: () => setSel(l.id), onTap: () => setSel(l.id), onDragMove: onDragMove(l),
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => { setGuides([]); run({ op: "update", id: l.id, patch: { x: Math.round(e.target.x()), y: Math.round(e.target.y()) } }); },
    onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
      const n = e.target; const sx = n.scaleX(), sy = n.scaleY(); n.scaleX(1); n.scaleY(1);
      run({ op: "update", id: l.id, patch: { x: Math.round(n.x()), y: Math.round(n.y()), width: Math.max(1, Math.round(l.width * sx)), height: Math.max(1, Math.round(l.height * sy)), rotation: Math.round(n.rotation()) } });
    },
  });

  return (
    <Modal title={L("Design Studio SKLUBS", "SKLUBS Design Studio")} onClose={onClose} size="xl" className="ds-modal">
      <div className="ds" data-testid="design-studio">
        <div className="ds-bar" role="toolbar" aria-label={L("Outils", "Tools")}>
          <button className="btn" onClick={addText}>{L("Texte", "Text")}</button>
          <button className="btn" onClick={() => addShape("rect")}>{L("Rectangle", "Rectangle")}</button>
          <button className="btn" onClick={() => addShape("ellipse")}>{L("Ellipse", "Ellipse")}</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>{L("Image", "Image")}</button>
          <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) addImage(f); e.target.value = ""; }} />
          <span className="ds-sp" />
          <button className="btn-ghost btn" disabled={!h.past.length} onClick={() => setH(undo)} aria-label={L("Annuler", "Undo")}>↶</button>
          <button className="btn-ghost btn" disabled={!h.future.length} onClick={() => setH(redo)} aria-label={L("Rétablir", "Redo")}>↷</button>
          <button className="btn" onClick={exportJson}>JSON</button>
          <button className="btn" onClick={() => importRef.current?.click()}>{L("Ouvrir", "Open")}</button>
          <input ref={importRef} type="file" hidden accept="application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ""; }} />
          <button className="btn-accent btn" onClick={exportPng}>{L("Exporter PNG", "Export PNG")}</button>
        </div>
        {error && <div className="ds-err" role="alert">{error}</div>}
        <div className="ds-body">
          <div className="ds-stage" ref={wrap}>
            <Stage ref={stageRef} width={doc.width * scale} height={doc.height * scale} scaleX={scale} scaleY={scale} onMouseDown={(e) => { if (e.target === e.target.getStage()) setSel(null); }} onTap={(e) => { if (e.target === e.target.getStage()) setSel(null); }}>
              <KLayer>
                <Rect width={doc.width} height={doc.height} fill={css(doc.background)} listening={false} />
                {doc.layers.map((l) => {
                  const c = common(l);
                  if (l.type === "rect") return <Rect key={l.id} {...c} width={l.width} height={l.height} fill={css(l.fill)} />;
                  if (l.type === "ellipse") return <Ellipse key={l.id} {...c} radiusX={l.width / 2} radiusY={l.height / 2} offsetX={-l.width / 2} offsetY={-l.height / 2} fill={css(l.fill)} />;
                  if (l.type === "text") return <Text key={l.id} {...c} width={l.width} text={l.text} fontSize={l.fontSize} fontFamily="Inter, system-ui, sans-serif" fill={css(l.fill)} />;
                  return <PlacedImage key={l.id} layer={l} common={c} />;
                })}
                <Transformer ref={trRef} rotateEnabled keepRatio={false} />
                {guides.map((g, i) => <Rect key={i} listening={false} fill={css("var(--bot-rose)")} {...(g.axis === "x" ? { x: g.position, y: 0, width: 1 / scale, height: doc.height } : { x: 0, y: g.position, width: doc.width, height: 1 / scale })} />)}
              </KLayer>
            </Stage>
          </div>
          <aside className="ds-side" aria-label={L("Calques", "Layers")}>
            <h3>{L("Calques", "Layers")}</h3>
            <ul className="ds-layers">
              {layers.map((l) => (
                <li key={l.id} className={l.id === sel ? "on" : ""}>
                  <button className="ds-name" onClick={() => setSel(l.id)}>{l.name}</button>
                  <button className="btn-ghost btn" aria-label={L("Afficher/masquer", "Show/hide")} aria-pressed={l.visible} onClick={() => run({ op: "update", id: l.id, patch: { visible: !l.visible } })}>{l.visible ? "◉" : "○"}</button>
                  <button className="btn-ghost btn" aria-label={L("Verrouiller", "Lock")} aria-pressed={l.locked} onClick={() => run({ op: "update", id: l.id, patch: { locked: !l.locked } })}>{l.locked ? "🔒" : "🔓"}</button>
                </li>
              ))}
              {!layers.length && <li className="ds-empty">{L("Ajoutez un texte, une forme ou une image.", "Add text, a shape or an image.")}</li>}
            </ul>
            {cur && (
              <div className="ds-props">
                {cur.type === "text" && <label>{L("Texte", "Text")}<textarea value={cur.text} maxLength={5000} onChange={(e) => run({ op: "update", id: cur.id, patch: { text: e.target.value } })} /></label>}
                {cur.type !== "image" && <div className="ds-sw" role="group" aria-label={L("Couleur", "Colour")}>{PALETTE.map((p) => <button key={p} className={cur.fill === `var(${p})` ? "on" : ""} style={{ background: `var(${p})` }} aria-label={p.slice(2)} onClick={() => run({ op: "update", id: cur.id, patch: { fill: `var(${p})` } })} />)}</div>}
                <label>{L("Opacité", "Opacity")}<input type="range" min={0} max={1} step={0.05} value={cur.opacity} onChange={(e) => run({ op: "update", id: cur.id, patch: { opacity: Number(e.target.value) } })} /></label>
                <div className="ds-row">
                  <button className="btn" onClick={() => run({ op: "move", id: cur.id, to: doc.layers.findIndex((l) => l.id === cur.id) + 1 })}>{L("Monter", "Up")}</button>
                  <button className="btn" onClick={() => run({ op: "move", id: cur.id, to: doc.layers.findIndex((l) => l.id === cur.id) - 1 })}>{L("Descendre", "Down")}</button>
                  <button className="btn" onClick={() => { run({ op: "remove", id: cur.id }); setSel(null); }}>{L("Supprimer", "Delete")}</button>
                </div>
              </div>
            )}
          </aside>
        </div>
        <div className="ds-foot">{doc.width}×{doc.height} · {saved ? L("Brouillon enregistré", "Draft saved") : L("Enregistrement…", "Saving…")} · r{doc.revision}</div>
      </div>
    </Modal>
  );
}
export default DesignStudio;
