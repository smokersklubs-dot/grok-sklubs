import { useCallback, useEffect, useState } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { useT } from "../i18n";
import { openBoard } from "../lib/workboard";
import { Icon } from "./Icon";
import type { WorkflowDraft, WorkflowNodeKind } from "../../../server/src/workflow-draft.js";
import type { WorkflowPreview } from "../../../server/src/workflow-preview.js";
import "./WorkflowStudio.css";

type Stored = { draft: WorkflowDraft; revision: number; createdAt: number; updatedAt: number };
type Revision = { revision: number; savedAt: number; draft: WorkflowDraft };
const LABELS: Record<WorkflowNodeKind, string> = {
  trigger: "Déclencheur", condition: "Condition", agent: "Agent IA", approval: "Validation humaine",
  action: "Action externe", report: "Rapport",
};
const CREATE_KINDS: WorkflowNodeKind[] = ["condition", "agent", "approval", "action", "report"];
const uuid = () => crypto.randomUUID().replace(/-/g, "");
function newDraft(ownerId: string): WorkflowDraft {
  return {
    id: "wf_" + uuid(), ownerId, version: 1, status: "draft",
    nodes: [{ id: "start", kind: "trigger", label: "Démarrage manuel (brouillon)" }],
    edges: [],
  };
}
/** A genuine CRUD + server-side preview interface. No client-side publishing or execution endpoint exists. */
export function WorkflowStudio() {
  const t = useT();
  const accountId = useStore(s => s.user?.id || "");
  const mobile = useStore(s => s.setMobileNav);
  const [drafts, setDrafts] = useState<Stored[] | null>(null);
  const [current, setCurrent] = useState<Stored | null>(null);
  const [edited, setEdited] = useState<WorkflowDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<WorkflowPreview | null>(null);
  const [versions, setVersions] = useState<Revision[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    const data = await api<{ drafts: Stored[] }>("GET", "/workflow-drafts");
    setDrafts(data.drafts);
    return data.drafts;
  }, []);
  useEffect(() => {
    let active = true;
    api<{ drafts: Stored[] }>("GET", "/workflow-drafts").then(d => {
      if (!active) return;
      setDrafts(d.drafts);
    }).catch(e => { if (active) setError(errText(e)); });
    return () => { active = false; };
  }, []);
  const select = (item: Stored) => {
    setCurrent(item);
    setEdited(structuredClone(item.draft));
    setDirty(false); setPreview(null); setVersions([]); setError(""); setNotice("");
  };
  const canDiscard = () => !dirty || window.confirm("Abandonner les modifications non enregistrées ?");
  async function create() {
    if (!accountId || busy || !canDiscard()) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ item: Stored }>("POST", "/workflow-drafts", newDraft(accountId));
      select(result.item);
      setDrafts(prev => [...(prev ?? []).filter(x => x.draft.id !== result.item.draft.id), result.item]);
      setNotice("Brouillon créé et enregistré.");
      try { await refresh(); } catch (e) { setError(errText(e)); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  function changeLabel(nodeId: string, label: string) {
    if (!edited || busy) return;
    setEdited({ ...edited, nodes: edited.nodes.map(n => n.id === nodeId ? { ...n, label } : n) });
    setDirty(true); setPreview(null); setNotice("");
  }
  function addNode(kind: WorkflowNodeKind) {
    if (!edited || busy || edited.nodes.length >= 100) return;
    const id = "node_" + uuid();
    const previous = edited.nodes[edited.nodes.length - 1]!;
    setEdited({
      ...edited,
      nodes: [...edited.nodes, { id, kind, label: LABELS[kind] }],
      edges: [...edited.edges, { id: "edge_" + uuid(), source: previous.id, target: id }],
    });
    setDirty(true); setPreview(null); setNotice("");
  }
  function removeLast() {
    if (!edited || busy || edited.nodes.length <= 1) return;
    const removed = edited.nodes[edited.nodes.length - 1]!.id;
    setEdited({ ...edited, nodes: edited.nodes.slice(0, -1), edges: edited.edges.filter(e => e.target !== removed && e.source !== removed) });
    setDirty(true); setPreview(null); setNotice("");
  }
  async function save() {
    if (!current || !edited || !dirty || busy) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ item: Stored }>("PUT", "/workflow-drafts/" + encodeURIComponent(current.draft.id), {
        draft: edited, expectedRevision: current.revision,
      });
      setCurrent(result.item); setEdited(structuredClone(result.item.draft)); setDirty(false);
      setVersions([]); setNotice("Brouillon enregistré : version " + result.item.revision);
      setDrafts(prev => (prev ?? []).map(x => x.draft.id === result.item.draft.id ? result.item : x));
      try { await refresh(); } catch (e) { setError(errText(e)); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function simulate() {
    if (!current || dirty || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api<{ preview: WorkflowPreview }>("POST", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "/preview");
      setPreview(result.preview);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function history() {
    if (!current || busy) return;
    setBusy(true); setError("");
    try {
      const r = await api<{ history: Revision[] }>("GET", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "/history");
      setVersions(r.history);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!current || busy || !window.confirm("Supprimer définitivement ce brouillon et son historique ?")) return;
    setBusy(true); setError("");
    try {
      await api("DELETE", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "?revision=" + current.revision);
      setCurrent(null); setEdited(null); setDirty(false); setPreview(null); setVersions([]);
      setDrafts(prev => (prev ?? []).filter(x => x.draft.id !== current.draft.id));
      setNotice("Brouillon supprimé.");
      try { await refresh(); } catch (e) { setError(errText(e)); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  return <section className="main wf-studio" aria-labelledby="wf-title">
    <div className="wf-xfield" aria-hidden="true" />
    <header className="wf-header">
      <button className="btn only-mobile" onClick={() => mobile(true)} type="button" aria-label="Ouvrir le menu"><Icon name="menu" /></button>
      <div>
        <p className="wf-kicker"><Icon name="bolt" size={16}/> PRODUCTION · WF01</p>
        <h1 id="wf-title">Automatisations</h1>
        <p>Construis des workflows avec tes agents. Cette version enregistre et simule, elle ne publie rien.</p>
      </div>
      <button className="btn btn-primary" type="button" onClick={() => void create()} disabled={busy || !accountId}>
        <Icon name="plus" size={16}/> Nouveau workflow
      </button>
    </header>
    <div className="wf-runtime-links">
      <button type="button" className="btn" onClick={() => openBoard("automations")}><Icon name="bolt" size={16}/>{t("board.tab.automations")}</button>
      <button type="button" className="btn" onClick={() => openBoard("flows")}><Icon name="hook" size={16}/>{t("board.tab.flows")}</button>
    </div>
    {error && <div className="wf-alert" role="alert">{error}<button type="button" className="btn btn-small" disabled={busy} onClick={() => {setError(""); void refresh().catch(e => setError(errText(e)));}}>{t("cap.action.retry")}</button></div>}
    {notice && <div className="wf-success" role="status">{notice}</div>}
    <div className="wf-layout">
      <aside className="wf-list wf-card" aria-label="Mes workflows">
        <h2>Mes brouillons {drafts && <span>{drafts.length}</span>}</h2>
        {!drafts && !error && <p role="status">{t("common.loading")}</p>}
        {drafts?.length === 0 && <p className="wf-empty">Aucun workflow. Utilise « Nouveau workflow » pour commencer.</p>}
        {(drafts ?? []).map(item => <button key={item.draft.id} type="button"
          className={"wf-list-item" + (item.draft.id === current?.draft.id ? " is-active" : "")}
          disabled={busy} onClick={() => { if (item.draft.id !== current?.draft.id && canDiscard()) select(item); }} aria-pressed={item.draft.id === current?.draft.id}>
          <Icon name="hook" size={18}/><span><strong>{item.draft.nodes[0]?.label || "Workflow"}</strong><small>Version {item.revision} · {item.draft.nodes.length} blocs</small></span>
        </button>)}
      </aside>
      <div className="wf-editor wf-card">
        {!edited || !current ? <div className="wf-empty-state">
          <Icon name="hook" size={32}/><h2>Studio de workflows</h2>
          <p>Choisis un brouillon ou crée ton premier scénario d’automatisation.</p>
        </div> : <>
          <div className="wf-editor-head">
            <div><h2>Éditeur de scénario</h2><p>Version {current.revision}{dirty ? " · Modifications non enregistrées" : " · Enregistré"}</p></div>
            <div className="wf-actions">
              <button className="btn" type="button" onClick={() => void history()} disabled={busy}>Versions</button>
              <button className="btn" type="button" onClick={() => void simulate()} disabled={dirty || busy}><Icon name="eye" size={16}/> Simuler</button>
              <button className="btn btn-primary" type="button" onClick={() => void save()} disabled={!dirty || busy}>Enregistrer</button>
            </div>
          </div>
          <ol className="wf-steps" aria-label="Étapes du workflow">
            {edited.nodes.map((node, idx) => <li key={node.id} className="wf-step">
              <span className="wf-step-index" aria-hidden="true">{idx + 1}</span>
              <label>
                <span>{LABELS[node.kind]} {node.kind === "action" ? "· Validation obligatoire" : ""}</span>
                <input className="input" aria-label={"Nom de l'étape " + (idx + 1)} value={node.label} disabled={busy} maxLength={120} onChange={e => changeLabel(node.id, e.target.value)}/>
              </label>
              <span className="wf-step-kind">{node.kind}</span>
            </li>)}
          </ol>
          <div className="wf-add">
            <span>Ajouter un bloc :</span>
            {CREATE_KINDS.map(kind => <button key={kind} type="button" className="btn btn-small" onClick={() => addNode(kind)} disabled={busy || edited.nodes.length >= 100}>{LABELS[kind]}</button>)}
            <button type="button" className="btn btn-small" onClick={removeLast} disabled={busy || edited.nodes.length <= 1}>Retirer le dernier</button>
          </div>
          {preview && <section className="wf-preview" aria-live="polite">
            <h3>Simulation sécurisée · {preview.steps.length} étapes</h3>
            <p>Aucune API, aucun message, aucun paiement et aucune publication n’ont été déclenchés.</p>
            <ol>{preview.steps.map(s => <li key={s.nodeId}><strong>{s.label}</strong> — {s.requiresOwnerApproval ? "Accord propriétaire requis" : "Prévu"} <small>{s.advisory}</small></li>)}</ol>
          </section>}
          {versions.length > 0 && <section className="wf-history">
            <h3>Historique enregistré</h3>
            <ul>{versions.map(v => <li key={v.revision}>Version {v.revision} · {new Date(v.savedAt).toLocaleString("fr-FR")} · {v.draft.nodes.length} blocs</li>)}</ul>
          </section>}
          <button type="button" className="btn wf-danger" onClick={() => void remove()} disabled={busy}>Supprimer ce brouillon</button>
        </>}
      </div>
    </div>
    <p className="wf-disclaimer"><Icon name="shield" size={16}/> Accès réservé à ton compte. La programmation et les actions externes seront activées uniquement après qualification et autorisations explicites.</p>
  </section>;
}
