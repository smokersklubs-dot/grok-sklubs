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
const PALETTE = ["--bot-bleu-nuit", "--bot-violet", "--bot-rose", "--bot-orange", "--bot-jaune-soleil", "--bot-emeraude", "--bot-turquoise", "--bot-blanc-perle", "--bot-charbon"];
const NAMES: Record<string, string> = { "--bot-bleu-nuit": "design.color.bleu_nuit", "--bot-violet": "design.color.violet", "--bot-rose": "design.color.rose", "--bot-orange": "design.color.orange", "--bot-jaune-soleil": "design.color.jaune_soleil", "--bot-emeraude": "design.color.emeraude", "--bot-turquoise": "design.color.turquoise", "--bot-blanc-perle": "design.color.blanc_perle", "--bot-charbon": "design.color.charbon" };
const FORMATS: [string, number, number][] = [["design.format.square", 1080, 1080], ["design.format.story", 1080, 1920], ["design.format.landscape", 1920, 1080], ["design.format.portrait", 1080, 1350]];
const Ic = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const ICON = { text: "M5 6V4h14v2M12 4v16M9 20h6", rect: "M4 6h16v12H4z", ellipse: "M12 5c4.4 0 8 3.1 8 7s-3.6 7-8 7-8-3.1-8-7 3.6-7 8-7z", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9.5h.01", undo: "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3", redo: "M15 14l5-5-5-5M20 9H9a5 5 0 000 10h3", eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z", eyeoff: "M3 3l18 18M10.6 6.1A9.7 9.7 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.7M6.6 6.6C3.8 8.4 2 12 2 12s4 6 10 6c1.6 0 3-.4 4.3-1", lock: "M6 11h12v9H6zM8 11V8a4 4 0 118 0v3", unlock: "M6 11h12v9H6zM8 11V8a4 4 0 017.5-2", up: "M12 19V5M6 11l6-6 6 6", down: "M12 5v14M6 13l6 6 6-6", trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", download: "M12 4v11M7 11l5 5 5-5M5 20h14", open: "M4 8V5h6l2 2h8v12H4z", code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", plus: "M12 5v14M5 12h14", minus: "M5 12h14", fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" };
const ERR: [RegExp, string][] = [[/layer bounds/, "design.err.bounds"], [/layer transform/, "design.err.transform"], [/image source/, "design.err.image"], [/too many layers/i, "design.err.layers"], [/schema/, "design.err.schema"], [/too large/, "design.err.large"], [/page size/, "design.err.page"], [/JSON|Unexpected|token/i, "design.err.json"], [/conflict/, "design.err.conflict"]];
const STATUS: Record<SyncStatus, string> = { loading: "design.status.loading", local: "design.status.local", saving: "design.status.saving", saved: "design.status.saved", conflict: "design.status.conflict", offline: "design.status.offline" };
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
  const botName = (id: string) => botMap[id]?.name ?? t("design.aCompanion");
  const [armed, setArmed] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [guides, setGuides] = useState<{ axis: string; position: number }[]>([]);
  const [error, setError] = useState(""), [licences, setLicences] = useState(false);
  const [zoneCount, setZoneCount] = useState(5), [magicBusy, setMagicBusy] = useState(false);
  const stageRef = useRef<Konva.Stage>(null), trRef = useRef<Konva.Transformer>(null), wrap = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 600, h: 600 });
  const [zoom, setZoom] = useState(1), [tab, setTab] = useState<"layers" | "props" | "team">("layers");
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
      if ((e.target as HTMLElement).closest("input,textarea")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); setH((p) => (e.shiftKey ? redo(p) : undo(p))); }
      else if (e.key === "Delete" || e.key === "Backspace") { if (sel) { run({ op: "remove", id: sel }); setSel(null); } }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [sel, run]);

  const base = { visible: true, locked: false, rotation: 0, opacity: 1, provenance: { source: "manual" as const } };
  const add = (layer: Layer) => { run({ op: "add", layer }); setSel(layer.id); };
  const addText = () => add({ ...base, id: rid(), type: "text", name: t("design.text"), x: doc.width * 0.1, y: doc.height * 0.4, width: doc.width * 0.8, height: doc.width * 0.12, text: t("design.yourText"), fontSize: Math.round(doc.width * 0.08), fill: "var(--bot-bleu-nuit)" });
  const addShape = (type: "rect" | "ellipse") => add({ ...base, id: rid(), type, name: type === "rect" ? t("design.rectangle") : t("design.ellipse"), x: doc.width * 0.25, y: doc.height * 0.25, width: doc.width * 0.5, height: doc.height * 0.5, fill: type === "rect" ? "var(--bot-violet)" : "var(--bot-turquoise)" });
  const addImage = (file: File) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 4_000_000) { setError(t("design.pngJpegOrWebpImage")); return; }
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
      if (zones.length < 2) { setError(t("design.magicSingle")); return; }
      const at = hr.current.present.layers.findIndex((x) => x.id === l.id); if (at < 0) return;
      let next = apply(hr.current.present, { op: "remove", id: l.id }); const ids: string[] = [];
      zones.forEach((z, i) => {
        const id = rid(); ids.push(id);
        next = apply(next, { op: "add", layer: { ...base, id, type: "image", name: t("design.zoneName", { n: i + 1, color: z.color }), ...placeZone(l, z, w, h), opacity: l.opacity, visible: l.visible, src: z.src, provenance: { source: "manual", note: "magic-layers" } } });
        next = apply(next, { op: "move", id, to: at + i });
      });
      assertDoc(next); const h2 = commit(hr.current, next); hr.current = h2; setH(h2); setSel(ids[0]);
    } catch (e) { setError(e instanceof Error && e.message ? e.message : t("design.magicFailed")); } finally { setMagicBusy(false); }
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

  const idx = cur ? doc.layers.findIndex((l) => l.id === cur.id) : -1;
  const tool = (key: keyof typeof ICON, label: string, onClick: () => void) => <button className="ds-tool" onClick={onClick} aria-label={label}><Ic d={ICON[key]} /><span>{label}</span></button>;
  const icon = (key: keyof typeof ICON, label: string, onClick: () => void, o: { disabled?: boolean; pressed?: boolean } = {}) => <button className="ds-ico" onClick={onClick} aria-label={label} title={label} disabled={o.disabled} aria-pressed={o.pressed}><Ic d={ICON[key]} /></button>;
  return (
    <Modal title={t("design.sklubsDesignStudio")} onClose={onClose} size="xl" className="ds-modal">
      <div className="ds" data-testid="design-studio">
        <div className="ds-top">
          <input className="ds-title" aria-label={t("design.designTitle")} placeholder={t("design.untitled")} maxLength={120} value={sync.title} onChange={(e) => sync.setTitle(e.target.value)} />
          <select className="ds-format" aria-label={t("design.myDesigns")} value={sync.currentId} onChange={(e) => { if (e.target.value) void sync.open(e.target.value); }} disabled={!sync.list.length}>
            {!sync.currentId && <option value="">{sync.list.length ? t("design.myDesigns2") : t("design.noSavedDesign")}</option>}
            {sync.list.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
          <button className="btn" onClick={() => sync.fresh()}><Ic d={ICON.plus} />{t("design.new")}</button>
          {sync.currentId && <button className={`btn ${armed ? "is-armed" : "btn-ghost-danger compact"}`} title={t("design.deleteThisDesign")} onClick={() => { if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 4000); } else { setArmed(false); void sync.remove(); } }}><Ic d={ICON.trash} />{armed ? t("design.confirmDelete") : <span className="lbl">{t("design.delete")}</span>}</button>}
          <select className="ds-format" aria-label={t("design.pageFormat")} value={`${doc.width}x${doc.height}`} onChange={(e) => { const [w, hh] = e.target.value.split("x").map(Number); run({ op: "page", width: w, height: hh }); setZoom(1); }}>
            {FORMATS.map(([n, w, hh]) => <option key={n} value={`${w}x${hh}`}>{t(n as never)} · {w}×{hh}</option>)}
            {!FORMATS.some(([, w, hh]) => w === doc.width && hh === doc.height) && <option value={`${doc.width}x${doc.height}`}>{doc.width}×{doc.height}</option>}
          </select>
          <span className={`ds-chip ${sync.status === "saved" ? "ok" : sync.status === "conflict" || sync.status === "offline" ? "bad" : ""}`} role="status">{t(STATUS[sync.status] as never)}</span>
          <span className="ds-sp" />
          {icon("undo", t("design.undo"), () => setH(undo), { disabled: !h.past.length })}
          {icon("redo", t("design.redo"), () => setH(redo), { disabled: !h.future.length })}
          <button className="btn compact" title={t("design.openAJsonFile")} onClick={() => importRef.current?.click()}><Ic d={ICON.open} /><span className="lbl">{t("design.open")}</span></button>
          <button className="btn compact" title={t("design.exportAsJson")} onClick={exportJson}><Ic d={ICON.code} /><span className="lbl">JSON</span></button>
          <button className="btn btn-accent" onClick={exportPng}><Ic d={ICON.download} />{t("design.exportPng")}</button>
          <input ref={importRef} type="file" hidden accept="application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ""; }} />
        </div>
        {sync.status === "conflict" && (
          <div className="ds-err" role="alert">
            {t("design.thisDesignWasChangedElsewhere")}
            <span className="ds-row"><button className="btn" onClick={() => sync.reload()}>{t("design.useTheSavedVersion")}</button><button className="btn" onClick={() => void sync.keepAsCopy()}>{t("design.keepMineAsACopy")}</button></span>
          </div>
        )}
        {error && <div className="ds-err" role="alert">{ERR.find(([r]) => r.test(error)) ? t(ERR.find(([r]) => r.test(error))![1] as never) : error}</div>}
        {licences ? <DesignLicences onBack={() => setLicences(false)} /> : <>
        <div className="ds-body">
          <nav className="ds-rail" role="toolbar" aria-label={t("design.tools")}>
            {tool("text", t("design.text"), addText)}
            {tool("rect", t("design.rectangle"), () => addShape("rect"))}
            {tool("ellipse", t("design.ellipse"), () => addShape("ellipse"))}
            {tool("image", t("design.image"), () => fileRef.current?.click())}
            <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) addImage(f); e.target.value = ""; }} />
          </nav>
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
                <strong>{t("design.aBlankPageYourMove")}</strong>
                <span>{t("design.startWithATitleThen")}</span>
                <button className="btn btn-accent" onClick={addText}><Ic d={ICON.text} />{t("design.addATitle")}</button>
              </div>
            )}
            <div className="ds-zoom" role="group" aria-label="Zoom">
              {icon("minus", t("design.zoomOut"), () => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2))))}
              <button className="ds-zval" onClick={() => setZoom(1)} aria-label={t("design.fitToScreen")}>{Math.round(scale * 100)}%</button>
              {icon("plus", t("design.zoomIn"), () => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2))))}
              {icon("fit", t("design.fit"), () => setZoom(1))}
            </div>
          </div>
          <aside className="ds-side" aria-label={t("design.layers")}>
            <div className="ds-tabs" role="group" aria-label={t("design.panel")}>
              <button aria-pressed={tab === "layers" || !cur} className={tab === "layers" ? "on" : ""} onClick={() => setTab("layers")}>{t("design.layers")} <em>{doc.layers.length}</em></button>
              <button aria-pressed={tab === "props" && !!cur} className={tab === "props" ? "on" : ""} onClick={() => setTab("props")} disabled={!cur}>{t("design.style")}</button>
              <button aria-pressed={tab === "team"} className={tab === "team" ? "on" : ""} onClick={() => setTab("team")}>{t("design.team")}</button>
            </div>
            {tab === "team" ? (
              <div className="ds-team" data-testid="design-team">
                <p className="ds-hint">{sync.currentId ? t("design.teamHint") : t("design.teamSaveFirst")}</p>
                {sync.currentId && myBots.length === 0 && <p className="ds-hint">{t("design.teamNone")}</p>}
                {sync.currentId && myBots.map((b) => {
                  const on = granted.includes(b.id);
                  return <label key={b.id} className="ds-grant"><input type="checkbox" checked={on} onChange={() => void sync.share(on ? granted.filter((x) => x !== b.id) : [...granted, b.id])} /><span>{b.name}</span></label>;
                })}
                {sync.currentId && info?.updatedBy?.startsWith("bot:") && <p className="ds-hint">{t("design.lastEditBy", { name: botName(info.updatedBy.slice(4)) })}</p>}
              </div>
            ) : tab === "layers" || !cur ? (
              <ul className="ds-layers">
                {layers.map((l) => (
                  <li key={l.id} className={l.id === sel ? "on" : ""}>
                    <span className="ds-dot" style={{ background: l.type === "image" ? "var(--surface-3)" : l.fill }}><Ic d={ICON[l.type]} /></span>
                    <button className="ds-name" onClick={() => { setSel(l.id); }}>{l.name}</button>
                    {icon(l.visible ? "eye" : "eyeoff", t("design.showHide") + " · " + l.name, () => run({ op: "update", id: l.id, patch: { visible: !l.visible } }), { pressed: l.visible })}
                    {icon(l.locked ? "lock" : "unlock", t("design.lock") + " · " + l.name, () => run({ op: "update", id: l.id, patch: { locked: !l.locked } }), { pressed: l.locked })}
                  </li>
                ))}
                {!layers.length && <li className="ds-empty">{t("design.noLayersYet")}</li>}
              </ul>
            ) : (
              <div className="ds-props">
                {cur.type === "text" && <label>{t("design.text")}<textarea value={cur.text} maxLength={5000} onChange={(e) => run({ op: "update", id: cur.id, patch: { text: e.target.value } })} /></label>}
                {cur.type !== "image" && (
                  <div>
                    <span className="ds-lbl">{t("design.colour")} · {(NAMES[cur.fill?.slice(4, -1) ?? ""] ? t(NAMES[cur.fill?.slice(4, -1) ?? ""] as never) : "")}</span>
                    <div className="ds-sw" role="group" aria-label={t("design.colour")}>{PALETTE.map((p) => <button key={p} className={cur.fill === `var(${p})` ? "on" : ""} style={{ background: `var(${p})` }} aria-label={t(NAMES[p] as never)} title={t(NAMES[p] as never)} onClick={() => run({ op: "update", id: cur.id, patch: { fill: `var(${p})` } })} />)}</div>
                  </div>
                )}
                <div className="ds-num" role="group" aria-label={t("design.positionAndSize")}>
                  {([["x", "X"], ["y", "Y"], ["width", t("design.w")], ["height", t("design.h")]] as const).map(([k, lab]) => (
                    <label key={k}><span className="ds-lbl">{lab}</span><input type="number" inputMode="numeric" value={Math.round(cur[k])} min={k === "width" || k === "height" ? 1 : -100000} max={100000} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) run({ op: "update", id: cur.id, patch: { [k]: Math.round(v) } }); }} /></label>
                  ))}
                </div>
                <label><span className="ds-lbl">{t("design.opacity")} · {Math.round(cur.opacity * 100)}%</span><input type="range" min={0} max={1} step={0.05} value={cur.opacity} onChange={(e) => run({ op: "update", id: cur.id, patch: { opacity: Number(e.target.value) } })} /></label>
                {cur.type === "image" && (
                  <div className="ds-magic" data-testid="design-magic">
                    <span className="ds-lbl">{t("design.magicTitle")}</span>
                    <p className="ds-hint">{t("design.magicHint")}</p>
                    <label><span className="ds-lbl">{t("design.magicZones", { n: zoneCount })}</span><input type="range" min={MIN_ZONES} max={MAX_ZONES} step={1} value={zoneCount} onChange={(e) => setZoneCount(Number(e.target.value))} /></label>
                    <button className="btn" disabled={magicBusy} onClick={() => void magic(cur)}>{magicBusy ? t("design.magicBusy") : t("design.magicRun")}</button>
                  </div>
                )}
                <div className="ds-row">
                  {icon("up", t("design.up"), () => run({ op: "move", id: cur.id, to: idx + 1 }), { disabled: idx >= doc.layers.length - 1 })}
                  {icon("down", t("design.down"), () => run({ op: "move", id: cur.id, to: idx - 1 }), { disabled: idx <= 0 })}
                  <span className="ds-sp" />
                  <button className="btn btn-ghost-danger" onClick={() => { run({ op: "remove", id: cur.id }); setSel(null); setTab("layers"); }}><Ic d={ICON.trash} />{t("design.delete")}</button>
                </div>
              </div>
            )}
          </aside>
        </div>
        <div className="ds-foot">{doc.width}×{doc.height} px · r{doc.revision} · {t("design.ctrlZUndoDelRemove")} · <button className="ds-link" onClick={() => setLicences(true)}>{t("design.licences")}</button></div>
        </>}
      </div>
    </Modal>
  );
}
export default DesignStudio;
