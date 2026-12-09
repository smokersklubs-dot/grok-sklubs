/**
 * Workflow Studio — one workflow open: toolbar (name, save, undo / redo, auto-layout, versions, import / export, run,
 * activate), the node palette (drag or click to add), the canvas, the inspector, and the runs (live view while a run
 * moves, history, approvals, logs). Draft ≠ active: « Activer » pins the saved version the triggers will run; saving
 * again changes nothing that runs until the owner activates again.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NODE_DEFS, WORKFLOW_CATEGORIES } from "../../../../server/src/clientshared/workflownodes.ts";
import { errText } from "../../api";
import { intlTag, useLocale, useT, type Key } from "../../i18n";
import { useStore } from "../../store";
import { Icon } from "../Icon";
import { addNode, autoLayout, commit, exportJson, fromDraft, importJson, issuesOf, nodeStatuses, redo, startHistory, toDraft, undo, type EditorGraph, type History } from "./graph";
import { DRAG_TYPE, WorkflowCanvas } from "./WorkflowCanvas";
import { WorkflowInspector } from "./WorkflowInspector";
import { isFinalRun, WorkflowRuns } from "./WorkflowRuns";
import { CATEGORY_ICON, Icon3D } from "./WfIcon";
import { wfApi, type Activation, type AppTool, type RunView, type StoredDraft } from "./wfApi";

export function WorkflowEditor({ initial, onBack, onChanged }: { initial: StoredDraft; onBack(): void; onChanged(): void }) {
  const t = useT();
  const locale = useLocale();
  const bots = useStore((s) => s.bots);
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  const [stored, setStored] = useState(initial);
  const [hist, setHist] = useState<History>(() => startHistory(fromDraft(initial.draft)));
  const [savedGraph, setSavedGraph] = useState<EditorGraph>(hist.present);
  const [selected, setSelected] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(() => typeof matchMedia === "undefined" || matchMedia("(min-width: 901px)").matches);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [activation, setActivation] = useState<Activation | null>(null);
  const [apps, setApps] = useState<AppTool[] | null>(null);
  const [runs, setRuns] = useState<RunView[]>([]);
  const [run, setRun] = useState<RunView | null>(null);
  const [versions, setVersions] = useState<{ revision: number; savedAt: number }[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const graph = hist.present;
  const dirty = graph !== savedGraph;
  const issues = useMemo(() => issuesOf(graph), [graph]);
  const statuses = useMemo(() => nodeStatuses(run?.steps ?? []), [run]);
  const id = stored.draft.id;
  const botList = useMemo(() => Object.values(bots), [bots]);

  const change = useCallback((g: EditorGraph, c = true) => setHist((h) => (c ? commit(h, g) : { ...h, present: g })), []);
  const say = (key: Key, vars?: Record<string, string | number>) => { setNotice(t(key, vars)); setError(""); };

  const loadRuns = useCallback(async (pick?: string) => {
    try {
      const r = await wfApi.runs(id);
      setRuns(r.runs);
      const target = pick ?? r.runs[0]?.id;
      if (target) setRun((await wfApi.getRun(target)).run);
    } catch (e) { setError(errText(e)); }
  }, [id]);
  useEffect(() => {
    void loadRuns();
    wfApi.activation(id).then((j) => setActivation(j.activation)).catch(() => {});
    wfApi.apps().then((r) => setApps(r.tools)).catch(() => setApps([]));
  }, [id, loadRuns]);
  // Live view: the open run is followed while it is not finished.
  useEffect(() => {
    if (!run || isFinalRun(run.status)) return;
    const timer = window.setInterval(() => { wfApi.getRun(run.id).then((r) => { setRun(r.run); if (r.run.status !== run.status) onChanged(); if (isFinalRun(r.run.status)) void loadRuns(r.run.id); }).catch(() => {}); }, 1200);
    return () => window.clearInterval(timer);
  }, [run, loadRuns, onChanged]);

  async function save(): Promise<StoredDraft | null> {
    setBusy(true); setError("");
    try {
      const r = await wfApi.save(id, toDraft(graph, stored.draft) as StoredDraft["draft"], stored.revision);
      setStored(r.item); setSavedGraph(graph);
      say(r.revoked ? "wf.editor.savedRevoked" : "wf.editor.saved", { v: r.item.revision, n: r.revoked });
      onChanged();
      if (r.revoked) void loadRuns();
      return r.item;
    } catch (e) { setError(errText(e)); return null; } finally { setBusy(false); }
  }
  async function runNow() {
    if (issues.length) { setError(t("wf.editor.notReady")); return; }
    const ok = dirty ? await save() : stored;
    if (!ok) return;
    setBusy(true); setError("");
    try {
      const r = await wfApi.run(id, { request: graph.name });
      setRun(r.run); setRuns((x) => [r.run, ...x]); say("wf.editor.runStarted"); onChanged();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function toggleActive() {
    setBusy(true); setError("");
    try {
      if (activation) { await wfApi.deactivate(id); setActivation(null); say("wf.editor.deactivated"); }
      else {
        if (dirty) { setError(t("wf.editor.saveFirst")); return; }
        const r = await wfApi.activate(id); setActivation(r.activation); say("wf.editor.activated", { v: r.activation.revision });
      }
      onChanged();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function showVersions() {
    try { const r = await wfApi.history(id); setVersions(r.history.map((h) => ({ revision: h.revision, savedAt: h.savedAt }))); } catch (e) { setError(errText(e)); }
  }
  async function restore(revision: number) {
    try {
      const r = await wfApi.history(id);
      const v = r.history.find((h) => h.revision === revision);
      if (v) { change(fromDraft(v.draft)); say("wf.editor.restored", { v: revision }); setVersions(null); }
    } catch (e) { setError(errText(e)); }
  }
  function exportFile() {
    const blob = new Blob([exportJson(graph)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `${(graph.name || "workflow").replace(/[^\p{L}\p{N}-]+/gu, "-").slice(0, 60)}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function importFile(f: File) {
    const r = importJson(await f.text());
    if ("error" in r) { setError(t(`wf.import.${r.error}` as Key)); return; }
    change(r.graph); say("wf.editor.imported");
  }
  const add = (type: string, position?: { x: number; y: number }) => {
    const r = addNode(graph, type, { label: t(`wf.node.${type}.label` as Key), position, after: position ? undefined : selected ?? undefined });
    if (r.error) { setError(t(`wf.add.${r.error}` as Key)); return; }
    change(r.graph); setSelected(r.id!); setInspectorOpen(true);
  };

  return (
    <div className="wf-editor">
      <div className="wf-toolbar" role="toolbar" aria-label={t("wf.editor.toolbar")}>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => { if (!dirty || window.confirm(t("wf.editor.leaveUnsaved"))) onBack(); }}><Icon name="arrowLeft" size={15} /> {t("wf.editor.back")}</button>
        <label className="sr-only" htmlFor="wf-name">{t("wf.editor.name")}</label>
        <input id="wf-name" className="input wf-name" value={graph.name} maxLength={120} onChange={(e) => change({ ...graph, name: e.target.value }, false)} onBlur={() => change({ ...graph }, true)} />
        <span className={`wf-pill ${activation ? "is-mint" : "is-lavender"}`}>{activation ? t("wf.state.active", { v: activation.revision }) : t("wf.state.draft")}</span>
        <span className="wf-save-state" aria-live="polite">{dirty ? t("wf.editor.unsaved") : t("wf.editor.savedV", { v: stored.revision })}</span>
        <span className="wf-grow" />
        <button type="button" className="btn btn-icon btn-ghost" onClick={() => setHist(undo)} disabled={!hist.past.length} aria-label={t("wf.editor.undo")} title={t("wf.editor.undo")}><Icon name="undo" size={16} /></button>
        <button type="button" className="btn btn-icon btn-ghost" onClick={() => setHist(redo)} disabled={!hist.future.length} aria-label={t("wf.editor.redo")} title={t("wf.editor.redo")}><Icon name="redo" size={16} /></button>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => change(autoLayout(graph))}><Icon name="tidy" size={15} /> {t("wf.editor.layout")}</button>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => void showVersions()}><Icon name="history" size={15} /> {t("wf.editor.versions")}</button>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => fileRef.current?.click()}><Icon name="upload" size={15} /> {t("wf.editor.import")}</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ""; }} />
        <button type="button" className="btn btn-small btn-ghost" onClick={exportFile}><Icon name="download" size={15} /> {t("wf.editor.export")}</button>
        <button type="button" className="btn btn-small" onClick={() => void save()} disabled={!dirty || busy}>{t("wf.editor.save")}</button>
        <button type="button" className="btn btn-small" onClick={() => void runNow()} disabled={busy}><Icon name="play" size={15} /> {t("wf.editor.run")}</button>
        <button type="button" className={`btn btn-small ${activation ? "" : "btn-primary"}`} onClick={() => void toggleActive()} disabled={busy} aria-pressed={!!activation}>
          <Icon name="bolt" size={15} /> {activation ? t("wf.editor.deactivate") : t("wf.editor.activate")}
        </button>
      </div>
      {(notice || error) && <p className={error ? "wf-alert" : "wf-success"} role={error ? "alert" : "status"}>{error || notice}</p>}
      {activation?.webhookPath && <p className="wf-note"><Icon name="external" size={14} /> {t("wf.editor.webhook")} <code>{location.origin}{activation.webhookPath}</code></p>}
      {activation && activation.revision !== stored.revision && <p className="wf-note is-amber">{t("wf.editor.activeOlder", { a: activation.revision, d: stored.revision })}</p>}
      {issues.length > 0 && <p className="wf-note is-amber"><Icon name="alert" size={14} /> {t("wf.editor.issues", { n: issues.length })}</p>}
      {versions && <section className="wf-versions" aria-label={t("wf.editor.versions")}>
        <ul>{versions.map((v) => <li key={v.revision}><span>{t("wf.editor.version", { v: v.revision })} · {new Date(v.savedAt).toLocaleString(intlTag(locale))}</span>{v.revision !== stored.revision && <button type="button" className="btn btn-small" onClick={() => void restore(v.revision)}>{t("wf.editor.restore")}</button>}</li>)}</ul>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => setVersions(null)}>{t("wf.inspector.close")}</button>
      </section>}
      <div className={`wf-work${inspectorOpen && selected ? " has-inspector" : ""}${paletteOpen ? " has-palette" : ""}`}>
        <aside className="wf-palette" aria-labelledby="wf-palette-title">
          <button type="button" className="wf-palette-toggle" aria-expanded={paletteOpen} onClick={() => setPaletteOpen((o) => !o)}>
            <Icon name="plus" size={15} /> <span id="wf-palette-title">{t("wf.palette.title")}</span>
          </button>
          {paletteOpen && <div className="wf-palette-body">
            <p className="wf-field-help">{t("wf.palette.help")}</p>
            {WORKFLOW_CATEGORIES.map((cat) => (
              <section key={cat} className="wf-palette-group" aria-label={t(`wf.cat.${cat}` as Key)}>
                <h4><Icon3D name={CATEGORY_ICON[cat]} size={22} /> {t(`wf.cat.${cat}` as Key)}</h4>
                {NODE_DEFS.filter((d) => d.category === cat).map((d) => (
                  <button key={d.type} type="button" className="wf-palette-item" draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, d.type); e.dataTransfer.effectAllowed = "copy"; }}
                    onClick={() => add(d.type)} title={t(`wf.node.${d.type}.desc` as Key)}>
                    {t(`wf.node.${d.type}.label` as Key)}
                  </button>
                ))}
              </section>
            ))}
          </div>}
        </aside>
        <WorkflowCanvas graph={graph} statuses={statuses} issues={issues} bots={bots} selected={selected} rtl={rtl}
          onSelect={(x) => { setSelected(x); if (x) setInspectorOpen(true); }} onChange={change} onDropType={(type, p) => add(type, p)}
          onNotice={(k) => setError(t(k))} onUndo={() => setHist(undo)} onRedo={() => setHist(redo)} />
        {selected && inspectorOpen && <WorkflowInspector graph={graph} nodeId={selected} issues={issues} bots={botList} apps={apps} onChange={(g) => change(g)} onClose={() => setInspectorOpen(false)} />}
      </div>
      <WorkflowRuns graph={graph} run={run} runs={runs} onPick={(rid) => void loadRuns(rid)} onChanged={() => { if (run) void loadRuns(run.id); onChanged(); }} />
    </div>
  );
}
