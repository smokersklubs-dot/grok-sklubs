import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Stage, Layer as KLayer, Rect, Ellipse, Text, Image as KImage, Transformer } from "react-konva";
import type Konva from "konva";
import { useT } from "../i18n";
import { Modal } from "./ui";
import { useStore } from "../store";
import { DesignLicences } from "./DesignLicences";
import { apply, assertDoc, commit, createDoc, history, parseDoc, redo, serializeDoc, undo, type Cmd, type GraphicDoc, type History, type Layer } from "../lib/creative-graphics/document";
import { magicSplit } from "../lib/creative-graphics/magiclayers-dom";
import { MAX_ZONES, MIN_ZONES, placeZone } from "../lib/creative-graphics/magiclayers";
import { snapGraphic } from "../lib/creative-graphics/snap";
import { useDesignSync, type SyncStatus } from "../lib/creative-graphics/useDesignSync";
import "./DesignStudio.css";

const STORE_KEY = "sklubs.design.draft.v1";
type Panel = "text" | "shapes" | "image" | "layers" | "team";
type Pop = "download" | "colour" | "background" | "opacity" | "position" | "edit" | "magic";
const RAIL: [Panel, "text" | "shapes" | "image" | "layers" | "team", string][] = [["text", "text", "cvx.text"], ["shapes", "shapes", "cvx.shapes"], ["image", "image", "cvx.image"], ["layers", "layers", "cvx.layers"], ["team", "team", "cvx.team"]];
const TEXT_KINDS = [["title", 0.08, "cvx.kind.title"], ["subtitle", 0.05, "cvx.kind.subtitle"], ["body", 0.035, "cvx.kind.body"]] as const;
const PALETTE = ["--bot-bleu-nuit", "--bot-violet", "--bot-rose", "--bot-orange", "--bot-jaune-soleil", "--bot-emeraude", "--bot-turquoise", "--bot-blanc-perle", "--bot-charbon"];
const NAMES: Record<string, string> = { "--bot-bleu-nuit": "cvx.color.bleu_nuit", "--bot-violet": "cvx.color.violet", "--bot-rose": "cvx.color.rose", "--bot-orange": "cvx.color.orange", "--bot-jaune-soleil": "cvx.color.jaune_soleil", "--bot-emeraude": "cvx.color.emeraude", "--bot-turquoise": "cvx.color.turquoise", "--bot-blanc-perle": "cvx.color.blanc_perle", "--bot-charbon": "cvx.color.charbon" };
const FORMATS: [string, number, number][] = [["cvx.format.square", 1080, 1080], ["cvx.format.story", 1080, 1920], ["cvx.format.landscape", 1920, 1080], ["cvx.format.portrait", 1080, 1350]];
const Ic = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const ICON = { text: "M5 6V4h14v2M12 4v16M9 20h6", rect: "M4 6h16v12H4z", ellipse: "M12 5c4.4 0 8 3.1 8 7s-3.6 7-8 7-8-3.1-8-7 3.6-7 8-7z", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9.5h.01", undo: "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3", redo: "M15 14l5-5-5-5M20 9H9a5 5 0 000 10h3", eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z", eyeoff: "M3 3l18 18M10.6 6.1A9.7 9.7 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.7M6.6 6.6C3.8 8.4 2 12 2 12s4 6 10 6c1.6 0 3-.4 4.3-1", lock: "M6 11h12v9H6zM8 11V8a4 4 0 118 0v3", unlock: "M6 11h12v9H6zM8 11V8a4 4 0 017.5-2", up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6", trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", download: "M12 4v11M7 11l5 5 5-5M5 20h14", open: "M4 8V5h6l2 2h8v12H4z", code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", plus: "M12 5v14M5 12h14", minus: "M5 12h14", fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", shapes: "M4 12.5h7.5V20H4zM16.5 4a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM16.5 13.5l4 6.5h-8z", layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5", team: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14.5a6.5 6.5 0 013.5 5.5", move: "M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3", edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4", magic: "M5 19L16 8M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1zM19 12l.7 1.3L21 14l-1.3.7L19 16l-.7-1.3L17 14l1.3-.7z", opacity: "M12 3a9 9 0 100 18zM12 3a9 9 0 010 18" };
const ERR: [RegExp, string][] = [[/layer bounds/, "cvx.err.bounds"], [/layer transform/, "cvx.err.transform"], [/image source/, "cvx.err.image"], [/too many layers/i, "cvx.err.layers"], [/schema/, "cvx.err.schema"], [/too large/, "cvx.err.large"], [/page size/, "cvx.err.page"], [/JSON|Unexpected|token/i, "cvx.err.json"], [/conflict/, "cvx.err.conflict"]];
const STATUS: Record<SyncStatus, string> = { loading: "cvx.status.loading", local: "cvx.status.local", saving: "cvx.status.saving", saved: "cvx.status.saved", conflict: "cvx.status.conflict", offline: "cvx.status.offline" };
const rid = () => "l" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
// Konva paints real colours: resolve a brand token (var(--x)) to its computed value.
const css = (v: string | undefined) => { const m = v?.match(/^var\((--[\w-]+)\)$/); return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || "#888" : v ?? "#888"; };

function PlacedImage({ layer, common }: { layer: Layer; common: Record<string, unknown> }) {
  const [img, setImg] = useState<HTMLImageElement>();
  useEffect(() => { const i = new window.Image(); i.onload = () => setImg(i); i.src = layer.src ?? ""; }, [layer.src]);
  return <KImage {...common} image={img} width={layer.width} height={layer.height} />;
}

export function DesignStudio({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [h, setH] = useState<History>(() => {
    try { const raw = localStorage.getItem(STORE_KEY); if (raw) return history(parseDoc(raw)); } catch { /* corrupt draft: start clean */ }
    return history(createDoc(1080, 1080, "var(--bot-blanc-perle)"));
  });
  const hr = useRef(h); hr.current = h;
  const doc = h.present;
  const load = useCallback((d: GraphicDoc) => { const n = history(d); hr.current = n; setH(n); setSel(null); setZoom(1); }, []);
  const sync = useDesignSync(doc, load);
  const botMap = useStore((s) => s.bots);
  const myBots = useMemo(() => Object.values(botMap).filter((b) => b && typeof b.id === "string"), [botMap]);
  const info = sync.list.find((d) => d.id === sync.currentId);
  const granted = info?.bots ?? [];
  const botName = (id: string) => botMap[id]?.name ?? t("cvx.aCompanion");
  const [armed, setArmed] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [guides, setGuides] = useState<{ axis: string; position: number }[]>([]);
  const [error, setError] = useState(""), [licences, setLicences] = useState(false);
  const [zoneCount, setZoneCount] = useState(5), [magicBusy, setMagicBusy] = useState(false);
  const stageRef = useRef<Konva.Stage>(null), trRef = useRef<Konva.Transformer>(null), wrap = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 600, h: 600 });
  const [zoom, setZoom] = useState(1);
  // Maquette du 16/12/2026 : un panneau à la fois depuis le rail (fermé sur petit écran), une bulle de réglage à la fois.
  const [panel, setPanel] = useState<Panel | null>(() => (typeof window !== "undefined" && window.innerWidth < 900 ? null : "layers"));
  const [pop, setPop] = useState<Pop | null>(null), [pngScale, setPngScale] = useState(1);
  const fileRef = useRef<HTMLInputElement>(null), importRef = useRef<HTMLInputElement>(null);

  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); return () => ro.disconnect(); }, []);
  const fit = Math.max(0.05, Math.min((box.w - 48) / doc.width, (box.h - 48) / doc.height));
  const scale = fit * zoom;

  // Validate BEFORE touching state: an invalid command must show a message, never throw during render.
  const run = useCallback((cmd: Cmd) => {
    try { const next = commit(hr.current, apply(hr.current.present, cmd)); hr.current = next; setH(next); setError(""); }
    catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(""), 7000); return () => clearTimeout(t); }, [error]);
  // Autosave to a private local draft (server-side storage is a later tranche).
  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(STORE_KEY, serializeDoc(doc)); } catch { /* quota */ } }, 600); return () => clearTimeout(t); }, [doc]);
  useEffect(() => { const n = stageRef.current?.findOne("#" + sel); trRef.current?.nodes(n && !doc.layers.find((l) => l.id === sel)?.locked ? [n] : []); trRef.current?.getLayer()?.batchDraw(); }, [sel, doc]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setPop(null); return; }
      if ((e.target as HTMLElement).closest("input,textarea")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); setH((p) => (e.shiftKey ? redo(p) : undo(p))); }
      else if (e.key === "Delete" || e.key === "Backspace") { if (sel) { run({ op: "remove", id: sel }); setSel(null); } }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [sel, run]);

  const base = { visible: true, locked: false, rotation: 0, opacity: 1, provenance: { source: "manual" as const } };
  const add = (layer: Layer) => { run({ op: "add", layer }); setSel(layer.id); };
  const addText = (size = 0.08, label = t("cvx.yourText")) => add({ ...base, id: rid(), type: "text", name: t("cvx.text"), x: doc.width * 0.1, y: doc.height * 0.4, width: doc.width * 0.8, height: Math.round(doc.width * size * 1.5), text: label, fontSize: Math.round(doc.width * size), fill: "var(--bot-bleu-nuit)" });
  const addShape = (type: "rect" | "ellipse") => add({ ...base, id: rid(), type, name: type === "rect" ? t("cvx.rectangle") : t("cvx.ellipse"), x: doc.width * 0.25, y: doc.height * 0.25, width: doc.width * 0.5, height: doc.height * 0.5, fill: type === "rect" ? "var(--bot-violet)" : "var(--bot-turquoise)" });
  const addImage = (file: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 4_000_000) { setError(t("cvx.pngJpegOrWebpImage")); return; }
    const r = new FileReader();
    r.onload = () => { const src = String(r.result), i = new window.Image(); i.onload = () => { const k = Math.min(1, (doc.width * 0.6) / i.width, (doc.height * 0.6) / i.height); add({ ...base, id: rid(), type: "image", name: file.name.slice(0, 80), x: 40, y: 40, width: Math.max(1, Math.round(i.width * k)), height: Math.max(1, Math.round(i.height * k)), src, provenance: { source: "import" } }); }; i.src = src; };
    r.readAsDataURL(file);
  };
  /** Magic Layers: the selected image becomes one image layer per colour zone, in ONE undo step, at the same place. */
  const magic = async (l: Layer) => {
    if (!l.src || magicBusy) return;
    setMagicBusy(true); setError("");
    try {
      const { w, h, zones } = await magicSplit(l.src, zoneCount);
      if (zones.length < 2) { setError(t("cvx.magicSingle")); return; }
      const at = hr.current.present.layers.findIndex((x) => x.id === l.id); if (at < 0) return;
      let next = apply(hr.current.present, { op: "remove", id: l.id }); const ids: string[] = [];
      zones.forEach((z, i) => {
        const id = rid(); ids.push(id);
        next = apply(next, { op: "add", layer: { ...base, id, type: "image", name: t("cvx.zoneName", { n: i + 1, color: z.color }), ...placeZone(l, z, w, h), opacity: l.opacity, visible: l.visible, src: z.src, provenance: { source: "manual", note: "magic-layers" } } });
        next = apply(next, { op: "move", id, to: at + i });
      });
      assertDoc(next); const h2 = commit(hr.current, next); hr.current = h2; setH(h2); setSel(ids[0]);
    } catch (e) { setError(e instanceof Error && e.message ? e.message : t("cvx.magicFailed")); } finally { setMagicBusy(false); }
  };
  const exportPng = (mult = 1) => { const st = stageRef.current; if (!st) return; setSel(null); setTimeout(() => { const a = document.createElement("a"); a.href = st.toDataURL({ pixelRatio: mult / scale }); a.download = mult > 1 ? `sklubs-design@${mult}x.png` : "sklubs-design.png"; a.click(); }, 50); };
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
    onDblClick: () => { setSel(l.id); if (l.type === "text") setPop("edit"); }, onDblTap: () => { setSel(l.id); if (l.type === "text") setPop("edit"); },
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => { setGuides([]); run({ op: "update", id: l.id, patch: { x: Math.round(e.target.x()), y: Math.round(e.target.y()) } }); },
    onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
      const n = e.target; const sx = n.scaleX(), sy = n.scaleY(); n.scaleX(1); n.scaleY(1);
      run({ op: "update", id: l.id, patch: { x: Math.round(n.x()), y: Math.round(n.y()), width: Math.max(1, Math.round(l.width * sx)), height: Math.max(1, Math.round(l.height * sy)), rotation: Math.round(n.rotation()) } });
    },
  });

  const idx = cur ? doc.layers.findIndex((l) => l.id === cur.id) : -1;
  const icon = (key: keyof typeof ICON, label: string, onClick: () => void, o: { disabled?: boolean; pressed?: boolean } = {}) => <button className="ds-ico" onClick={onClick} aria-label={label} title={label} disabled={o.disabled} aria-pressed={o.pressed}><Ic d={ICON[key]} /></button>;
  const togglePop = (p: Pop) => setPop((x) => (x === p ? null : p));
  // A bubble closes on a click outside it (Escape is in the keyboard handler).
  useEffect(() => {
    if (!pop) return;
    const out = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest(".ds-pop-wrap")) setPop(null); };
    document.addEventListener("pointerdown", out); return () => document.removeEventListener("pointerdown", out);
  }, [pop]);
  useEffect(() => { setPop((p) => (p === "download" || p === "background" ? p : null)); }, [sel]);
  return (
    <Modal title={t("cvx.sklubsDesignStudio")} onClose={onClose} size="xl" className="ds-modal">
      <div className="ds" data-testid="design-studio">
        <div className="ds-top">
          <input className="ds-title" aria-label={t("cvx.designTitle")} placeholder={t("cvx.untitled")} maxLength={120} value={sync.title} onChange={(e) => sync.setTitle(e.target.value)} />
          <select className="ds-format" aria-label={t("cvx.myDesigns")} value={sync.currentId} onChange={(e) => { if (e.target.value) void sync.open(e.target.value); }} disabled={!sync.list.length}>
            {!sync.currentId && <option value="">{sync.list.length ? t("cvx.myDesigns2") : t("cvx.noSavedDesign")}</option>}
            {sync.list.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
          <button className="btn" onClick={() => sync.fresh()}><Ic d={ICON.plus} />{t("cvx.new")}</button>
          {sync.currentId && <button className={`btn ${armed ? "is-armed" : "btn-ghost-danger compact"}`} title={t("cvx.deleteThisDesign")} onClick={() => { if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 4000); } else { setArmed(false); void sync.remove(); } }}><Ic d={ICON.trash} />{armed ? t("cvx.confirmDelete") : <span className="lbl">{t("cvx.delete")}</span>}</button>}
          <select className="ds-format" aria-label={t("cvx.pageFormat")} value={`${doc.width}x${doc.height}`} onChange={(e) => { const [w, hh] = e.target.value.split("x").map(Number); run({ op: "page", width: w, height: hh }); setZoom(1); }}>
            {FORMATS.map(([n, w, hh]) => <option key={n} value={`${w}x${hh}`}>{t(n as never)} · {w}×{hh}</option>)}
            {!FORMATS.some(([, w, hh]) => w === doc.width && hh === doc.height) && <option value={`${doc.width}x${doc.height}`}>{doc.width}×{doc.height}</option>}
          </select>
          <span className={`ds-chip ${sync.status === "saved" ? "ok" : sync.status === "conflict" || sync.status === "offline" ? "bad" : ""}`} role="status">{t(STATUS[sync.status] as never)}</span>
          <span className="ds-sp" />
          {icon("undo", t("cvx.undo"), () => setH(undo), { disabled: !h.past.length })}
          {icon("redo", t("cvx.redo"), () => setH(redo), { disabled: !h.future.length })}
          <div className="ds-pop-wrap">
            <button className="btn btn-accent" aria-expanded={pop === "download"} aria-controls="ds-pop-download" onClick={() => togglePop("download")}><Ic d={ICON.download} />{t("cvx.download")}</button>
            {pop === "download" && (
              <div className="ds-pop ds-pop-end ds-dl" id="ds-pop-download" role="group" aria-label={t("cvx.download")}>
                <span className="ds-lbl">{t("cvx.pngSize")}</span>
                <div className="ds-seg" role="group" aria-label={t("cvx.pngSize")}>
                  {[1, 2, 3].map((k) => <button key={k} aria-pressed={pngScale === k} onClick={() => setPngScale(k)}><strong>×{k}</strong><small>{doc.width * k}×{doc.height * k}</small></button>)}
                </div>
                <button className="btn btn-accent" onClick={() => exportPng(pngScale)}><Ic d={ICON.download} />{t("cvx.exportPng")}</button>
                <div className="ds-row">
                  <button className="btn" title={t("cvx.exportAsJson")} onClick={exportJson}><Ic d={ICON.code} />JSON</button>
                  <button className="btn" title={t("cvx.openAJsonFile")} onClick={() => importRef.current?.click()}><Ic d={ICON.open} />{t("cvx.open")}</button>
                </div>
                <p className="ds-hint">{t("cvx.jsonHint")}</p>
              </div>
            )}
          </div>
          <input ref={importRef} type="file" hidden accept="application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ""; }} />
        </div>
        {sync.status === "conflict" && (
          <div className="ds-err" role="alert">
            {t("cvx.thisDesignWasChangedElsewhere")}
            <span className="ds-row"><button className="btn" onClick={() => sync.reload()}>{t("cvx.useTheSavedVersion")}</button><button className="btn" onClick={() => void sync.keepAsCopy()}>{t("cvx.keepMineAsACopy")}</button></span>
          </div>
        )}
        {error && <div className="ds-err" role="alert">{ERR.find(([r]) => r.test(error)) ? t(ERR.find(([r]) => r.test(error))![1] as never) : error}</div>}
        {licences ? <DesignLicences onBack={() => setLicences(false)} /> : <>
        <div className={`ds-body${panel ? " has-panel" : ""}`}>
          <nav className="ds-rail" aria-label={t("cvx.tools")}>
            {RAIL.map(([id, ic, label]) => (
              <button key={id} className="ds-tool" aria-pressed={panel === id} aria-controls="ds-panel" onClick={() => setPanel((x) => (x === id ? null : id))}>
                <Ic d={ICON[ic]} /><span>{t(label as never)}{id === "layers" && doc.layers.length > 0 && <em className="ds-count"><span className="sr-only"> </span>{doc.layers.length}</em>}</span>
              </button>
            ))}
            <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) addImage(f); e.target.value = ""; }} />
          </nav>
          {panel && (
            <aside className="ds-panel" id="ds-panel" aria-label={t(RAIL.find(([id]) => id === panel)![2] as never)}>
              <h3 className="ds-panel-title">{t(RAIL.find(([id]) => id === panel)![2] as never)}</h3>
              {panel === "text" && (
                <div className="ds-stack">
                  <p className="ds-hint">{t("cvx.addHint")}</p>
                  {TEXT_KINDS.map(([k, size, key]) => <button key={k} className={`ds-add is-${k}`} onClick={() => addText(size, t(key as never))}>{t(key as never)}</button>)}
                </div>
              )}
              {panel === "shapes" && (
                <div className="ds-tiles">
                  <button className="ds-tile" onClick={() => addShape("rect")}><span className="ds-tile-art is-rect" aria-hidden="true" />{t("cvx.rectangle")}</button>
                  <button className="ds-tile" onClick={() => addShape("ellipse")}><span className="ds-tile-art is-ellipse" aria-hidden="true" />{t("cvx.ellipse")}</button>
                </div>
              )}
              {panel === "image" && (
                <div className="ds-stack">
                  <button className="btn btn-accent" onClick={() => fileRef.current?.click()}><Ic d={ICON.image} />{t("cvx.importImage")}</button>
                  <p className="ds-hint">{t("cvx.importHint")}</p>
                </div>
              )}
              {panel === "layers" && (
                <ul className="ds-layers">
                  {layers.map((l) => (
                    <li key={l.id} className={l.id === sel ? "on" : ""}>
                      <span className="ds-dot" style={{ background: l.type === "image" ? "var(--surface-3)" : l.fill }}><Ic d={ICON[l.type]} /></span>
                      <button className="ds-name" onClick={() => { setSel(l.id); }}>{l.name}</button>
                      {icon(l.visible ? "eye" : "eyeoff", t("cvx.showHide") + " · " + l.name, () => run({ op: "update", id: l.id, patch: { visible: !l.visible } }), { pressed: l.visible })}
                      {icon(l.locked ? "lock" : "unlock", t("cvx.lock") + " · " + l.name, () => run({ op: "update", id: l.id, patch: { locked: !l.locked } }), { pressed: l.locked })}
                    </li>
                  ))}
                  {!layers.length && <li className="ds-empty">{t("cvx.noLayersYet")}</li>}
                </ul>
              )}
              {panel === "team" && (
              <div className="ds-team" data-testid="design-team">
                <p className="ds-hint">{sync.currentId ? t("cvx.teamHint") : t("cvx.teamSaveFirst")}</p>
                {sync.currentId && myBots.length === 0 && <p className="ds-hint">{t("cvx.teamNone")}</p>}
                {sync.currentId && myBots.map((b) => {
                  const on = granted.includes(b.id);
                  return <label key={b.id} className="ds-grant"><input type="checkbox" checked={on} onChange={() => void sync.share(on ? granted.filter((x) => x !== b.id) : [...granted, b.id])} /><span>{b.name}</span></label>;
                })}
                {sync.currentId && info?.updatedBy?.startsWith("bot:") && <p className="ds-hint">{t("cvx.lastEditBy", { name: botName(info.updatedBy.slice(4)) })}</p>}
              </div>
              )}
            </aside>
          )}
          <div className="ds-main">
            <div className="ds-ctx" role="toolbar" aria-label={t("cvx.selectionSettings")}>
              {!cur ? (<>
                <span className="ds-ctx-meta">{doc.width}×{doc.height} px</span>
                <div className="ds-pop-wrap">
                  <button className="ds-pill" aria-expanded={pop === "background"} onClick={() => togglePop("background")}><span className="ds-swatch" style={{ background: doc.background }} />{t("cvx.background")}</button>
                  {pop === "background" && <div className="ds-pop" role="group" aria-label={t("cvx.background")}><div className="ds-sw" role="group" aria-label={t("cvx.colour")}>{PALETTE.map((p) => <button key={p} className={doc.background === `var(${p})` ? "on" : ""} style={{ background: `var(${p})` }} aria-label={t(NAMES[p] as never)} aria-pressed={doc.background === `var(${p})`} onClick={() => run({ op: "page", background: `var(${p})` })} />)}</div></div>}
                </div>
                <span className="ds-ctx-hint">{t("cvx.selectHint")}</span>
              </>) : (<>
                {cur.type === "text" && (<>
                  <div className="ds-size" role="group" aria-label={t("cvx.textSize")}>
                    {icon("minus", t("cvx.smaller"), () => run({ op: "update", id: cur.id, patch: { fontSize: Math.max(4, Math.round((cur.fontSize ?? 40) - Math.max(2, (cur.fontSize ?? 40) * 0.1))) } }), { disabled: cur.locked })}
                    <input type="number" inputMode="numeric" aria-label={t("cvx.textSize")} min={4} max={1000} value={Math.round(cur.fontSize ?? 40)} disabled={cur.locked}
                      onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 4 && v <= 1000) run({ op: "update", id: cur.id, patch: { fontSize: v } }); }} />
                    {icon("plus", t("cvx.bigger"), () => run({ op: "update", id: cur.id, patch: { fontSize: Math.min(1000, Math.round((cur.fontSize ?? 40) + Math.max(2, (cur.fontSize ?? 40) * 0.1))) } }), { disabled: cur.locked })}
                  </div>
                  <div className="ds-pop-wrap">
                    <button className="ds-pill" aria-expanded={pop === "edit"} disabled={cur.locked} onClick={() => togglePop("edit")}><Ic d={ICON.edit} />{t("cvx.editText")}</button>
                    {pop === "edit" && <div className="ds-pop ds-pop-wide" role="group" aria-label={t("cvx.editText")}><textarea autoFocus value={cur.text} maxLength={5000} aria-label={t("cvx.text")} onChange={(e) => run({ op: "update", id: cur.id, patch: { text: e.target.value } })} /></div>}
                  </div>
                </>)}
                {cur.type !== "image" && (
                  <div className="ds-pop-wrap">
                    <button className="ds-pill" aria-expanded={pop === "colour"} disabled={cur.locked} onClick={() => togglePop("colour")}><span className="ds-swatch" style={{ background: cur.fill }} />{t("cvx.colour")}</button>
                    {pop === "colour" && <div className="ds-pop" role="group" aria-label={t("cvx.colour")}><div className="ds-sw" role="group" aria-label={t("cvx.colour")}>{PALETTE.map((p) => <button key={p} className={cur.fill === `var(${p})` ? "on" : ""} style={{ background: `var(${p})` }} aria-label={t(NAMES[p] as never)} aria-pressed={cur.fill === `var(${p})`} onClick={() => run({ op: "update", id: cur.id, patch: { fill: `var(${p})` } })} />)}</div></div>}
                  </div>
                )}
                {cur.type === "image" && (
                  <div className="ds-pop-wrap">
                    <button className="ds-pill" aria-expanded={pop === "magic"} disabled={cur.locked} onClick={() => togglePop("magic")}><Ic d={ICON.magic} />{t("cvx.magicTitle")}</button>
                    {pop === "magic" && <div className="ds-pop ds-pop-wide">
                    <div className="ds-magic" data-testid="design-magic">
                    <span className="ds-lbl">{t("cvx.magicTitle")}</span>
                    <p className="ds-hint">{t("cvx.magicHint")}</p>
                    <label><span className="ds-lbl">{t("cvx.magicZones", { n: zoneCount })}</span><input type="range" min={MIN_ZONES} max={MAX_ZONES} step={1} value={zoneCount} onChange={(e) => setZoneCount(Number(e.target.value))} /></label>
                    <button className="btn" disabled={magicBusy} onClick={() => void magic(cur)}>{magicBusy ? t("cvx.magicBusy") : t("cvx.magicRun")}</button>
                  </div>
                    </div>}
                  </div>
                )}
                <span className="ds-ctx-sep" aria-hidden="true" />
                <div className="ds-pop-wrap">
                  <button className="ds-pill" aria-expanded={pop === "opacity"} disabled={cur.locked} onClick={() => togglePop("opacity")}><Ic d={ICON.opacity} />{t("cvx.opacity")}</button>
                  {pop === "opacity" && <div className="ds-pop" role="group" aria-label={t("cvx.opacity")}>
                    <label className="ds-range"><span className="ds-lbl">{t("cvx.opacity")} · {Math.round(cur.opacity * 100)}%</span>
                      <input type="range" min={0} max={1} step={0.05} value={cur.opacity} onChange={(e) => run({ op: "update", id: cur.id, patch: { opacity: Number(e.target.value) } })} /></label>
                  </div>}
                </div>
                <div className="ds-pop-wrap">
                  <button className="ds-pill" aria-expanded={pop === "position"} onClick={() => togglePop("position")}><Ic d={ICON.move} />{t("cvx.position")}</button>
                  {pop === "position" && <div className="ds-pop ds-pop-wide" role="group" aria-label={t("cvx.positionAndSize")}>
                    <div className="ds-num" role="group" aria-label={t("cvx.positionAndSize")}>
                  {([["x", "X"], ["y", "Y"], ["width", t("cvx.w")], ["height", t("cvx.h")]] as const).map(([k, lab]) => (
                    <label key={k}><span className="ds-lbl">{lab}</span><input type="number" inputMode="numeric" value={Math.round(cur[k])} min={k === "width" || k === "height" ? 1 : -100000} max={100000} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) run({ op: "update", id: cur.id, patch: { [k]: Math.round(v) } }); }} /></label>
                  ))}
                </div>
                  </div>}
                </div>
                {icon("up", t("cvx.up"), () => run({ op: "move", id: cur.id, to: idx + 1 }), { disabled: idx >= doc.layers.length - 1 })}
                {icon("down", t("cvx.down"), () => run({ op: "move", id: cur.id, to: idx - 1 }), { disabled: idx <= 0 })}
                {icon(cur.locked ? "lock" : "unlock", t("cvx.lock") + " · " + cur.name, () => run({ op: "update", id: cur.id, patch: { locked: !cur.locked } }), { pressed: cur.locked })}
                {icon("trash", t("cvx.deleteLayer"), () => { run({ op: "remove", id: cur.id }); setSel(null); setPop(null); }, { disabled: cur.locked })}
              </>)}
            </div>
          <div className="ds-stage" ref={wrap}>
            <div className="ds-canvas">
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
                  <Transformer ref={trRef} rotateEnabled keepRatio={false} borderStroke={css("var(--bot-violet)")} anchorStroke={css("var(--bot-violet)")} anchorFill={css("var(--bot-blanc-perle)")} anchorSize={12} anchorCornerRadius={6} />
                  {guides.map((g, i) => <Rect key={i} listening={false} fill={css("var(--bot-rose)")} {...(g.axis === "x" ? { x: g.position, y: 0, width: 1 / scale, height: doc.height } : { x: 0, y: g.position, width: doc.width, height: 1 / scale })} />)}
                </KLayer>
              </Stage>
            </div>
            {!doc.layers.length && (
              <div className="ds-empty-hero">
                <img src="/companions/256/boule-violet.webp" alt="" width={96} height={96} />
                <strong>{t("cvx.aBlankPageYourMove")}</strong>
                <span>{t("cvx.startWithATitleThen")}</span>
                <button className="btn btn-accent" onClick={() => addText()}><Ic d={ICON.text} />{t("cvx.addATitle")}</button>
              </div>
            )}
            <div className="ds-zoom" role="group" aria-label="Zoom">
              {icon("minus", t("cvx.zoomOut"), () => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2))))}
              <button className="ds-zval" onClick={() => setZoom(1)} aria-label={t("cvx.fitToScreen")}>{Math.round(scale * 100)}%</button>
              {icon("plus", t("cvx.zoomIn"), () => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2))))}
              {icon("fit", t("cvx.fit"), () => setZoom(1))}
            </div>
          </div>
          </div>
        </div>
        <div className="ds-foot">{doc.width}×{doc.height} px · r{doc.revision} · {t("cvx.ctrlZUndoDelRemove")} · <button className="ds-link" onClick={() => setLicences(true)}>{t("cvx.licences")}</button></div>
        </>}
      </div>
    </Modal>
  );
}
export default DesignStudio;
