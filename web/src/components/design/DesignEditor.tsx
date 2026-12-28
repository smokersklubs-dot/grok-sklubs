/**
 * Design Studio (DS02) — the editor of one design: tools and layers on the left, the canvas (or the live preview) in
 * the middle, and on the right the properties, the agent's proposals, the versions, the verified exports and the
 * optional AI picture. Undo/redo (Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y), Delete, arrows (Shift: 10 px), Ctrl+D duplicate,
 * Ctrl+A select all, Ctrl+S save, Escape clears the selection, [ and ] change the layer order. Saving makes a new
 * version on the server (a « Création » render when a bot is linked); an older editor cannot overwrite a newer version.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../../store";
import { registerDesignLeave } from "../../lib/designRoute";
import type { ApiError } from "../../api";
import { tn, useT, type Key } from "../../i18n";
import { DesignCanvas } from "./DesignCanvas";
import { DesignCompare } from "./DesignCompare";
import { duplicateVariant } from "./designCompareModel.ts";
import { DesignProps } from "./DesignProps";
import { DesignSidebar } from "./DesignSidebar";
import { DesignPanels, type PanelId } from "./DesignPanels";
import { DesignMascot } from "./DesignMascot";
import { useDesignApi, errText, type DesignFull, type DesignSystem } from "./designApi";
import { addNode, commit, duplicate, historyOf, moveBy, pageOf, redo, removeNodes, reorder, undo, type DesignDocData, type DesignNode, type History } from "./designModel.ts";
import { pageSvg } from "./designSvg.ts";
import { HOUSE_TOKENS, STUDIOS } from "./designTemplates.ts";

export function DesignEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const designApi=useDesignApi();
  const account=useStore(s=>s.user?.id);
  const t = useT();
  const [design, setDesign] = useState<DesignFull | null>(null);
  const [hist, setHist] = useState<History | null>(null);
  const [live, setLive] = useState<DesignDocData | null>(null);
  const [pageId, setPageId] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [zoom, setZoom] = useState(0);
  const [preview, setPreview] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [panel, setPanel] = useState<PanelId>("props");
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");
  const sectionId = useStore((s) => design?.botId ? s.bots[design.botId]?.sectionId : null);
  const [catalog, setCatalog] = useState<{ sectionId: string | null; systems: DesignSystem[] } | null>(null);
  const systems = catalog && catalog.sectionId === sectionId ? catalog.systems : [];
  const [title, setTitle] = useState("");
  const [focusText, setFocusText] = useState(0);
  const [savedDoc, setSavedDoc] = useState<DesignDocData | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await designApi.get(id);
      setDesign(d); setHist(historyOf(d.doc)); setLive(null); setSavedDoc(d.doc); setTitle(d.title);
      setPageId((p) => (d.doc.pages.some((x) => x.id === p) ? p : d.doc.pages[0].id));
    } catch (e) { setMessage(errText(t, e)); }
  }, [id, t, designApi]);
  useEffect(() => { void load(); }, [load]);
  // The editor and the assistant use the linked companion's project. Do not retain the previous palette on a move.
  const loaded = design?.id === id;
  useEffect(() => {
    if (!loaded || sectionId === undefined) return;
    let active = true;
    designApi.systems(sectionId).then((systems) => { if (active) setCatalog({ sectionId, systems }); })
      .catch(() => { if (active) setCatalog(null); });
    return () => { active = false; };
  }, [loaded, designApi, sectionId]);

  const doc = live ?? hist?.present ?? null;
  const dirty = !!doc && (doc !== savedDoc || title !== design?.title);
  useEffect(() => account ? registerDesignLeave(account,id,()=>!dirty || window.confirm(t("design.leave.confirm"))) : undefined,[account,id,dirty,t]);
  const studio = STUDIOS.find((s) => s.id === design?.studio) ?? STUDIOS[0];
  const system = systems.find((s) => s.id === design?.systemId);
  const tokens = system?.tokens ?? HOUSE_TOKENS;

  // Fit the canvas to the room the first time (and when the page size changes).
  const stageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!doc) return;
    const fit = () => {
      const el = stageRef.current;
      const room = el ? el.clientWidth - 52 : window.innerWidth - 64;
      setZoom(Math.max(0.05, Math.min(1, room / doc.width, (window.innerHeight * 0.66) / doc.height)));
    };
    fit();
    // Once the layout has settled (fonts, panels), fit again.
    const id = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(id);
  }, [doc?.width, doc?.height, !!design, comparing]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = useCallback((next: DesignDocData, done = true) => {
    if (!done) { setLive(next); return; }
    setLive(null);
    setHist((h) => (h ? commit(h, next) : h));
  }, []);

  const save = useCallback(async () => {
    if (!design || !doc) return;
    setSaving("saving"); setMessage("");
    try {
      const r = await designApi.save(design.id, { doc, expected: design.version, title });
      setDesign(r.design); setSavedDoc(doc); setSaving("saved");
      if (r.creation && "creationId" in r.creation) setMessage(t("design.save.creation", { n: r.design.version }));
      else if (r.creation && "error" in r.creation) setMessage(t(r.creation.error as Key));
    } catch (e) {
      setSaving("error");
      setMessage((e as ApiError).status === 409 ? t("design.err.conflict") : errText(t, e));
    }
  }, [design, doc, title, t, designApi]);

  const page = doc ? pageOf(doc, pageId) : null;
  const add = (node: DesignNode) => { if (!doc) return; change(addNode(doc, page!.id, node)); setSelection([node.id]); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!doc || !page || preview || comparing) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable=true]")) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z") { e.preventDefault(); setLive(null); setHist((h) => (h ? (e.shiftKey ? redo(h) : undo(h)) : h)); return; }
      if (mod && key === "y") { e.preventDefault(); setLive(null); setHist((h) => (h ? redo(h) : h)); return; }
      if (mod && key === "s") { e.preventDefault(); void save(); return; }
      if (mod && key === "a" && el.closest(".ds-editor")) { e.preventDefault(); setSelection(page.nodes.filter((n) => !n.locked && !n.hidden).map((n) => n.id)); return; }
      if (mod && key === "d" && selection.length) { e.preventDefault(); const r = duplicate(doc, page.id, selection); change(r.doc); setSelection(r.ids); return; }
      if (!el.closest(".ds-editor")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selection.length) { e.preventDefault(); change(removeNodes(doc, page.id, selection)); setSelection([]); return; }
      if (e.key === "Escape") { setSelection([]); return; }
      const step = e.shiftKey ? 10 : 1;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (arrows[e.key] && selection.length) { e.preventDefault(); change(moveBy(doc, page.id, selection, ...arrows[e.key])); return; }
      if ((e.key === "]" || e.key === "[") && selection.length === 1) { change(reorder(doc, page.id, selection[0], e.key === "]" ? "up" : "down")); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc, page, selection, preview, comparing, change, save]);

  // Leaving with unsaved work asks first (the browser's own prompt).
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const previewSrc = useMemo(() => (preview && doc ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pageSvg(doc, doc.pages.indexOf(page!), { animate: true }))}` : ""), [preview, doc, page]);

  if (!design || !doc || !hist || !page) {
    return <div className="ds-editor ds-loading"><button type="button" className="ds-btn" onClick={onClose}>{t("design.back")}</button><p role={message ? "alert" : "status"}>{message || t("design.loading")}</p></div>;
  }

  const close = () => { if (!dirty || window.confirm(t("design.leave.confirm"))) onClose(); };
  const selectVariant = (chosen: string, mode: "edit" | "export") => {
    if (useStore.getState().user?.id !== account || !doc.pages.some(p => p.id === chosen)) return;
    setPageId(chosen); setSelection([]); setPreview(false); setComparing(false); setPanel(mode === "export" ? "export" : "props");
  };
  const copyVariant = (source: DesignDocData, chosen: string, mode: "edit" | "export") => {
    if (useStore.getState().user?.id !== account) return;
    try {
      const original = source.pages.find(p => p.id === chosen);
      if (!original) throw Error("design.err.page");
      const copy = duplicateVariant(doc, source, chosen, `${original.name} ${t("cvx.copySuffix")}`);
      change(copy.doc); setPageId(copy.id); setSelection([]); setPreview(false); setComparing(false); setPanel(mode === "export" ? "export" : "props");
    } catch (e) { setMessage(errText(t, e)); }
  };

  return (
    <div className="ds-editor">
      <header className="ds-topbar">
        <button type="button" className="ds-icon-btn" onClick={close} aria-label={t("design.back")}>←</button>
        <div className="ds-topbar-title">
          <label className="ds-sr" htmlFor="ds-title">{t("design.title.label")}</label>
          <input id="ds-title" className="ds-title-input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          <div className="ds-topbar-meta">
            <span className="ds-pill">{t(`design.studio.${studio.id}.name` as Key)}</span>
            <span className="ds-pill is-soft">{t("design.version", { n: design.version })}</span>
            <span className={`ds-pill ${dirty ? "is-warn" : "is-ok"}`} role="status">{saving === "saving" ? t("design.save.saving") : dirty ? t("design.save.dirty") : t("design.save.saved")}</span>
          </div>
        </div>
        <div className="ds-topbar-actions">
          <button type="button" className="ds-btn" onClick={() => { setLive(null); setHist(undo(hist)); }} disabled={!hist.past.length} aria-keyshortcuts="Control+Z">{t("design.undo")}</button>
          <button type="button" className="ds-btn" onClick={() => { setLive(null); setHist(redo(hist)); }} disabled={!hist.future.length} aria-keyshortcuts="Control+Shift+Z">{t("design.redo")}</button>
          <button type="button" className={`ds-btn${comparing ? " is-on" : ""}`} aria-pressed={comparing} onClick={() => {setComparing(!comparing); setPreview(false);}}>{t("trajectory.compare")}</button>
          <button type="button" className={`ds-btn${preview ? " is-on" : ""}`} aria-pressed={preview} disabled={comparing} onClick={() => setPreview(!preview)}>{t("design.preview")}</button>
          <button type="button" className="ds-btn is-primary" onClick={() => void save()} disabled={!dirty || saving === "saving"} aria-keyshortcuts="Control+S">{t("design.save")}</button>
        </div>
      </header>
      {message && <p className="ds-message" role="status">{message}</p>}
      {comparing ? <DesignCompare key={design.id} design={design} doc={doc} pageId={page.id} dirty={dirty} onOpen={selectVariant} onCopy={copyVariant} /> : <div className="ds-workspace">
        <DesignSidebar doc={doc} pageId={page.id} selection={selection} tokens={tokens} studio={studio.id} onPage={(p) => { setPageId(p); setSelection([]); }} onSelect={setSelection} onChange={change} onAdd={add} />
        <section className="ds-stage" aria-label={t("design.stage")}>
          <div className="ds-stage-bar">
            <span dir="ltr">{doc.width} × {doc.height}</span>
            <label className="ds-zoom">{t("design.zoom")}
              <input type="range" min={0.05} max={2} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
              <output>{Math.round(zoom * 100)} %</output>
            </label>
          </div>
          <div className="ds-stage-scroll" ref={stageRef}>
            {preview
              ? <img className="ds-preview" src={previewSrc} width={doc.width * zoom} height={doc.height * zoom} alt={t("design.preview.alt", { name: page.name })} />
              : <DesignCanvas doc={doc} pageId={page.id} selection={selection} zoom={zoom} onSelect={setSelection} onChange={change} onEditText={(nid) => { setSelection([nid]); setPanel("props"); setFocusText((n) => n + 1); }} />}
          </div>
          <DesignMascot mood={saving === "saving" ? "working" : selection.length ? "listening" : "idle"} text={selection.length ? tn("design.mascot.selected", selection.length) : t("design.mascot.hint")} />
        </section>
        <aside className="ds-right" aria-label={t("design.panels")}>
          <div className="ds-tabs" role="tablist" aria-label={t("design.panels")}>
            {(["props", "agent", "versions", "export", "image"] as PanelId[]).map((p) => (
              <button key={p} type="button" role="tab" id={`ds-tab-${p}`} aria-controls={`ds-panel-${p}`} aria-selected={panel === p} className="ds-tab" onClick={() => setPanel(p)}>{t(`design.tab.${p}` as Key)}</button>
            ))}
          </div>
          <div className="ds-panel" role="tabpanel" id={`ds-panel-${panel}`} aria-labelledby={`ds-tab-${panel}`}>
            {panel === "props"
              ? <DesignProps doc={doc} pageId={page.id} selection={selection} tokens={tokens} systems={systems} systemId={design.systemId} focusText={focusText} onChange={change} onAssistSystem={() => setPanel("agent")} />
              : <DesignPanels panel={panel} design={design} doc={doc} pageId={page.id} dirty={dirty} studio={studio} tokens={tokens} onSave={save} onAdd={add} onReplaced={(d) => { setDesign(d); setHist(historyOf(d.doc)); setSavedDoc(d.doc); setLive(null); }} onBot={(botId) => setDesign({ ...design, botId })} />}
          </div>
        </aside>
      </div>}
    </div>
  );
}
