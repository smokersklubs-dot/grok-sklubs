import { DestinationHeader } from "./DestinationNav";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { workflowEntryGate, workflowSelection, selectedWorkflow } from "../lib/workflowEntry";
import { directWorkflowLimit, workflowStageText, type WorkflowStage } from "../lib/workflowStage";
import { invalidStableWorkflowMappings, workflowHasStableMappings } from "../../../server/src/workflow-reference.ts";
import { Icon } from "./Icon";
import { WorkflowFlowCanvas, type RunMark } from "./WorkflowFlowCanvas";
import { WorkflowCompanionPanel } from "./WorkflowCompanionPanel";
import { workflowCompanionText } from "../lib/workflowCompanionText";
import { sameCompanionBase } from "../../../server/src/workflow-companion-proposal.ts";
import { WorkflowHttpEditor, NEW_HTTP_OPERATION, type WorkflowKey } from "./WorkflowHttpEditor";
import { WorkflowKeys } from "./WorkflowKeys";
import { WorkflowNodeInspector } from "./WorkflowNodeInspector";
import { WorkflowRunPanel, type WorkflowRun, type WorkflowTestTarget } from "./WorkflowRunPanel";
import { WorkflowWriteApprovals } from "./WorkflowWriteApprovals";
import { WorkflowTemplates } from "./WorkflowTemplates";
import { FlowPreview, RecentRuns } from "./WorkflowOverview";
import { WorkflowConditionEditor } from "./WorkflowConditionEditor";
import { WorkflowFileImportEditor } from "./WorkflowFileImportEditor";
import { WorkflowDataEditor } from "./WorkflowDataEditor";
import { WorkflowArtifactRecordEditor, NEW_ARTIFACT_RECORD } from "./WorkflowArtifactRecordEditor";
import { workflowUpstream, workflowRunStep } from "./workflowUpstream";
import { WorkflowBlockSettings } from "./WorkflowBlockSettings";
import { WorkflowConnectorInspector } from "./WorkflowConnectorInspector";
import { WorkflowRoutineBinding } from "./WorkflowRoutineBinding";
import { WorkflowResultHistory } from "./WorkflowResultHistory";
import { openChantiers } from "../lib/chantiers";
import { openBoard } from "../lib/workboard";
import { intlLocale, useLocale, useT } from "../i18n";
import { runtimeFor, preparedChantierId } from "../lib/workflowObservation";
import { kindLabels } from "./workflowLabels";
import { addDraftConnection, removeDraftConnection, moveDraftNode, assignDraftAgent, validateWorkflowDraft, workflowExecutionMode, type WorkflowPosition, type WorkflowDraft, type WorkflowNodeKind } from "../../../server/src/workflow-draft.js";
import type { WorkflowRuntimeStatus } from "../../../server/src/workflow-runtime-status.js";
import type { WorkflowPreview } from "../../../server/src/workflow-preview.js";
import type { PaletteKind } from "./WorkflowNodePalette";
import { arrangeWorkflowDraft } from "../lib/workflowCanvasLayout";
import { workspaceText } from "../lib/workflowCanvasText";
import "./WorkflowStudio.css";
import { newUuid } from "../lib/uuid";

type Stored = { draft: WorkflowDraft; revision: number; createdAt: number; updatedAt: number };
type Revision = { revision: number; savedAt: number; draft: WorkflowDraft };
const HISTORY = 60;
const isRead = (n: WorkflowDraft["nodes"][number]) => n.kind === "action" && (n.config?.operation as Record<string, unknown> | undefined)?.kind === "connector_read";
const settingsOf = (c?: Record<string, unknown>) => { const o: Record<string, unknown> = {}; if (c?.onError !== undefined) o.onError = c.onError; if (c?.each !== undefined) o.each = c.each; if (c?.pinned !== undefined) o.pinned = c.pinned; if (c?.disabled !== undefined) o.disabled = c.disabled; if (c?.note !== undefined) o.note = c.note; return o; };
const isFile = (n: WorkflowDraft["nodes"][number]) => n.kind === "action" && (n.config?.operation as Record<string, unknown> | undefined)?.kind === "file_import";
const isSub = (n: WorkflowDraft["nodes"][number]) => n.kind === "action" && (n.config?.operation as Record<string, unknown> | undefined)?.kind === "subworkflow";
const isRecord = (n: WorkflowDraft["nodes"][number]) => n.kind === "action" && (n.config?.operation as Record<string, unknown> | undefined)?.kind === "artifact_record";
const isHttp = (n: WorkflowDraft["nodes"][number]) => n.kind === "action" && (n.config?.operation as Record<string, unknown> | undefined)?.kind === "http";
const uuid = () => newUuid().replace(/-/g, "");
function newDraft(ownerId: string, label: string): WorkflowDraft {
  return {
    id: "wf_" + uuid(), ownerId, version: 1, status: "draft",
    nodes: [{ id: "start", kind: "trigger", label }],
    edges: [],
  };
}
/** A genuine CRUD + server-side preview interface. No client-side publishing or execution endpoint exists. */
export function WorkflowStudio() {
  const accountId = useStore(s => s.user?.id || "");
  return accountId ? <AccountWorkflowStudio key={accountId} accountId={accountId}/> : null;
}
function AccountWorkflowStudio({ accountId }: { accountId: string }) {
  const t = useT();
  const LABELS = kindLabels(t);
  const roster=useStore(s=>s.bots);
  const [eligibleIds,setEligibleIds]=useState<string[]>([]);
  const [drafts, setDrafts] = useState<Stored[] | null>(null);
  const [current, setCurrent] = useState<Stored | null>(null);
  const [edited, setEdited] = useState<WorkflowDraft | null>(null);
  const [dirty, setDirtyState] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [toolsOpen,setToolsOpen]=useState(false);
  const [listOpen,setListOpen]=useState(false);
  const [inspectorOpen,setInspectorOpen]=useState(false);
  const [companionOpen,setCompanionOpen]=useState(false);
  const [companionPreview,setCompanionPreview]=useState<WorkflowDraft|null>(null);
  const [studioStage, setStudioStage] = useState<WorkflowStage>("editor");
  const [connectorTarget,setConnectorTarget] = useState("");
  const locale=useLocale();
  const stages = workflowStageText(locale), workspace=workspaceText(locale);
  const setDirty = (value: boolean) => {
    setDirtyState(value);
    if (useStore.getState().user?.id === accountId) useStore.getState().setWorkflowDirty(value);
  };
  const entryGate = useRef(workflowEntryGate()).current;
  const mounted = useRef(false);
  const listEpoch = useRef(0);
  const isLive = () => mounted.current && useStore.getState().user?.id === accountId;
  useLayoutEffect(() => {
    mounted.current = true; entryGate.mount();
    return () => { mounted.current = false; entryGate.unmount(); listEpoch.current++; };
  }, [entryGate]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const [preview, setPreview] = useState<WorkflowPreview | null>(null);
  const [observation,setRuntime]=useState<WorkflowRuntimeStatus|null>(null);
  const [runtimeError,setRuntimeError]=useState(false);
  const [monitorEpoch,setMonitorEpoch]=useState(0);
  const [versions, setVersions] = useState<Revision[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [past, setPast] = useState<WorkflowDraft[]>([]);
  const [future, setFuture] = useState<WorkflowDraft[]>([]);
  const [keys, setKeys] = useState<WorkflowKey[] | null>(null);
  const [lastRun, setLastRun] = useState<WorkflowRun | null>(null);
  const [testTarget, setTestTarget] = useState<WorkflowTestTarget | null>(null);
  const [runTick, setRunTick] = useState(0);
  const editedRef = useRef<WorkflowDraft | null>(null);
  editedRef.current = edited;
  const request = useCallback(<T,>(method: string, path: string, body?: unknown) =>
    api<T>(method, path, body, undefined, accountId), [accountId]);
  useEffect(()=>{
    let active=true;
    request<{ids:string[]}>("GET","/workflow-draft-agents").then(r=>{if(active)setEligibleIds(r.ids);}).catch(()=>{if(active)setEligibleIds([]);});
    return ()=>{active=false;};
  },[request,current?.revision]);
  useEffect(()=>{
    let active=true;
    request<{credentials:WorkflowKey[]}>("GET","/workflow-credentials").then(r=>{if(active)setKeys(r.credentials);}).catch(()=>{if(active)setKeys([]);});
    return ()=>{active=false;};
  },[request]);
  const eligibleBots=eligibleIds.flatMap(id=>{const b=roster[id];return b&&b.kind==="agent"&&!b.access&&!b.listHidden?[b]:[];});
  const monitorId=current?.draft.id, monitorRevision=current?.revision;
  const runtime = !dirty && monitorId && monitorRevision ? runtimeFor(observation, monitorId, monitorRevision) : null;
  useEffect(()=>{
    setRuntime(null);setRuntimeError(false);
    if(!monitorId||!monitorRevision||dirty)return;
    const controller=new AbortController();let pending=false;
    const poll=async()=>{
      if(pending||controller.signal.aborted||document.visibilityState==="hidden")return;
      pending=true;
      try{
        const result=await api<WorkflowRuntimeStatus>("GET","/workflow-drafts/"+encodeURIComponent(monitorId)+"/runtime?revision="+monitorRevision,undefined,controller.signal,accountId);
        if(!controller.signal.aborted&&useStore.getState().user?.id===accountId){const scoped=runtimeFor(result,monitorId,monitorRevision);setRuntime(scoped);setRuntimeError(!scoped);}
      }catch{if(!controller.signal.aborted){setRuntime(null);setRuntimeError(true);}}
      finally{pending=false;}
    };
    void poll();const timer=window.setInterval(poll,5000);
    document.addEventListener("visibilitychange",poll);
    return()=>{controller.abort();window.clearInterval(timer);document.removeEventListener("visibilitychange",poll);};
  },[monitorId,monitorRevision,dirty,accountId,monitorEpoch]);
  const source = edited?.nodes.find(n => n.id === sourceId) ?? edited?.nodes[0];
  const connectorNode=edited?.nodes.find(n=>n.id===connectorTarget&&n.kind==="action"&&!isHttp(n)&&!isSub(n)&&!isFile(n)&&!isRecord(n));
  const target = edited?.nodes.find(n => n.id === targetId && n.kind !== "trigger" && n.id !== source?.id)
    ?? edited?.nodes.find(n => n.kind !== "trigger" && n.id !== source?.id);

  const refresh = useCallback(async () => {
    const epoch = ++listEpoch.current;
    const data = await request<{ drafts: Stored[] }>("GET", "/workflow-drafts");
    const scoped = data.drafts.filter(item => workflowSelection(accountId, item));
    if (!mounted.current || useStore.getState().user?.id !== accountId || epoch !== listEpoch.current) return null;
    setDrafts(scoped);
    return scoped;
  }, [request, accountId]);
  useEffect(() => {
    let active = true;
    void refresh().then(items => {
      if (!active || !items || !isLive()) return;
      const selection = useStore.getState().workflowSelection;
      const item = selectedWorkflow(selection, accountId, items);
      if (item) select(item);
      else if (selection?.accountId === accountId) {
        useStore.getState().setWorkflowSelection(null);
        setError(t("api.generic"));
      }
    }).catch(e => { if (active && isLive()) setError(errText(e)); });
    return () => { active = false; };
  }, [refresh]); // The initial load only; navigating within the editor must not overwrite edits.
  const select = (item: Stored) => {
    const selection = workflowSelection(accountId, item);
    if (!selection || !isLive()) return;
    useStore.getState().setWorkflowSelection(selection);
    setSourceId(""); setTargetId(""); setStudioStage("editor"); setConnectorTarget(""); setListOpen(false); setInspectorOpen(false);setCompanionOpen(false);setCompanionPreview(null);
    setCurrent(item);
    setEdited(structuredClone(item.draft));
    setDirty(false); setPreview(null); setVersions([]); setError(""); setNotice("");
    setPast([]); setFuture([]); setLastRun(null); setTestTarget(null);
  };
  /** Every edit of the draft goes through here, so Ctrl+Z / Ctrl+Maj+Z can step back and forth. */
  function commit(next: WorkflowDraft) {
    const prev = editedRef.current;
    if (prev) setPast(list => [...list, prev].slice(-HISTORY));
    setFuture([]);
    setEdited(next); setDirty(true); setPreview(null); setNotice("");
  }
  function undo() {
    const prev = past[past.length - 1];
    if (!prev || !edited || busy) return;
    setPast(past.slice(0, -1)); setFuture(f => [edited, ...f].slice(0, HISTORY));
    setEdited(prev); setDirty(!current || JSON.stringify(prev) !== JSON.stringify(current.draft)); setPreview(null);
  }
  function redo() {
    const next = future[0];
    if (!next || !edited || busy) return;
    setFuture(future.slice(1)); setPast(p => [...p, edited].slice(-HISTORY));
    setEdited(next); setDirty(!current || JSON.stringify(next) !== JSON.stringify(current.draft)); setPreview(null);
  }
  const undoRef = useRef(undo), redoRef = useRef(redo);
  undoRef.current = undo; redoRef.current = redo;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undoRef.current(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redoRef.current(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  function beginEntry() {
    if (!isLive() || busy || dirty || !drafts) return null;
    const token = entryGate.begin();
    if (token) { setBusy(true); setError(""); }
    return token;
  }
  function entryCurrent(token: symbol) { return isLive() && entryGate.current(token); }
  function endEntry(token: symbol) { if (entryGate.finish(token) && isLive()) setBusy(false); }
  async function create() {
    const token = beginEntry();
    if (!token) return;
    try {
      const result = await request<{ item: Stored }>("POST", "/workflow-drafts", newDraft(accountId, t("workflow.studio.manualStart")));
      if (entryCurrent(token)) adopt(result.item, t("workflow.studio.created"));
    } catch (e) { if (entryCurrent(token)) setError(errText(e)); } finally { endEntry(token); }
  }
  function adopt(item: Stored, message: string) {
    if (!isLive() || !workflowSelection(accountId, item)) throw Error(t("api.generic"));
    // The creation response is authoritative: do not overwrite it with an older list request.
    listEpoch.current++;
    select(item);
    setDrafts(prev => [...(prev ?? []).filter(x => x.draft.id !== item.draft.id), item]);
    setNotice(message); setCreateOpen(false); setToolsOpen(false);
  }
  function assignAgent(id:string,agentId:string){
    if(!edited||busy|| (agentId&&!eligibleBots.some(b=>b.id===agentId)))return;
    try{commit(assignDraftAgent(edited,id,agentId||null));}
    catch(e){setError(errText(e));}
  }
  function moveNode(id: string, position: WorkflowPosition) {
    if (!edited || busy) return;
    try { commit(moveDraftNode(edited,id,position)); }
    catch (e) { setError(errText(e)); }
  }
  function changeLabel(nodeId: string, label: string) {
    if (!edited || busy) return;
    commit({ ...edited, nodes: edited.nodes.map(n => n.id === nodeId ? { ...n, label } : n) });
  }
  function changeConfig(nodeId:string,config:Record<string,unknown>){
    if(!edited||busy)return;
    commit({...edited,nodes:edited.nodes.map(n=>n.id===nodeId?{...n,config}:n)});
  }
  function addNode(kind: WorkflowNodeKind, http = false, operation?: Record<string,unknown>, title?: string) {
    if (!edited || !source || busy || edited.nodes.length >= 100 || edited.edges.length >= 300) return;
    const id = "node_" + uuid();
    const previous = source;
    const index = edited.nodes.findIndex(n=>n.id===previous.id);
    const at = previous.position ?? { x: 24+(index%3)*220, y: 24+Math.floor(index/3)*120 };
    const below = edited.edges.filter(e => e.source === previous.id).length;
    const position = { x: Math.min(4000, at.x + 240), y: Math.min(4000, at.y + below * 120) };
    commit({
      ...edited,
      nodes: [...edited.nodes, http
        ? { id, kind: "action", label: t("workflow.block.http"), position, config: { operation: { ...NEW_HTTP_OPERATION } } }
        : kind === "action" ? { id, kind, label: title ?? t("workflow.block.data"), position, config: { operation: operation ?? { kind: "select", path: "" } } }
        : { id, kind, label: LABELS[kind], position }],
      edges: [...edited.edges, { id: "edge_" + uuid(), source: previous.id, target: id }],
    });
    setSourceId(id); setCompanionOpen(false);setCompanionPreview(null);setInspectorOpen(true);
  }
  function addPaletteNode(kind: PaletteKind) {
    if (kind === "trigger") { const trigger = edited?.nodes.find(n=>n.kind==="trigger"); if(trigger){setSourceId(trigger.id);setCompanionOpen(false);setCompanionPreview(null);setInspectorOpen(true);} return; }
    if (kind === "http") return addNode("action",true);
    if (kind === "data") return addNode("action");
    if (kind === "prompt") return addNode("action",false,{kind:"format",mode:"text",template:""},workspace.prompt);
    if (kind === "file") return addNode("action",false,{kind:"file_import"},workspace.resource);
    if (kind === "subworkflow") return addNode("action",false,{kind:"subworkflow",draftId:""},t("workflow.block.sub"));
    if (kind === "record") return addNode("action",false,{...NEW_ARTIFACT_RECORD},t("workflow.artifactRecord.title"));
    return addNode(kind);
  }
  function connect(from: string, to: string) {
    if (!edited || busy) return;
    try { commit(addDraftConnection(edited, { id: "edge_" + uuid(), source: from, target: to })); setError(""); }
    catch (e) { setError(errText(e)); }
  }
  function removeEdges(ids: string[]) {
    if (!edited || busy) return;
    try { commit(ids.reduce((d, id) => d.edges.some(e => e.id === id) ? removeDraftConnection(d, id) : d, edited)); setError(""); }
    catch (e) { setError(errText(e)); }
  }
  function removeNodes(ids: string[]) {
    if (!edited || busy) return;
    const gone = new Set(ids.filter(id => edited.nodes.find(n => n.id === id)?.kind !== "trigger"));
    if (!gone.size) return;
    const nodes = edited.nodes.filter(n => !gone.has(n.id)).map(n => {
      const b = n.kind === "condition" ? n.config?.branches as Record<string, unknown> | undefined : undefined;
      if (n.kind === "condition" && Array.isArray(n.config?.cases) && ((n.config!.cases as Record<string, unknown>[]).some(c => gone.has(String(c.target))) || gone.has(String(n.config!.default)))) {
        // A removed output breaks the Switch: its cases are cleared (a condition without a test is refused at run, never half-run).
        const { cases: _c, default: _d, ...config } = n.config!;
        return { ...n, config: { ...config, test: { path: "", op: "exists" } } };
      }
      if (!b || (!gone.has(String(b.yes)) && !gone.has(String(b.no)))) return n;
      const { branches: _b, ...config } = n.config!;
      return { ...n, config };
    });
    const next={ ...edited, nodes, edges: edited.edges.filter(e => !gone.has(e.source) && !gone.has(e.target)) };
    if(!validateWorkflowDraft(next).ok){setError(t("workflow.studio.removeDepsFirst"));return;}
    commit(next); setError("");
    if (gone.has(sourceId)) setSourceId("");
  }
  function changeConnection(edgeId?: string) {
    if (!edited || busy) return;
    try {
      const next = edgeId ? removeDraftConnection(edited, edgeId) : source && target
        ? addDraftConnection(edited, {id:"edge_" + uuid(), source:source.id, target:target.id}) : null;
      if (!next) return;
      commit(next); setError("");
    } catch (e) { setError(errText(e)); }
  }
  async function save() {
    if (!current || !edited || !dirty || busy) return;
    setBusy(true); setError("");
    try {
      const result = await request<{ item: Stored }>("PUT", "/workflow-drafts/" + encodeURIComponent(current.draft.id), {
        draft: edited, expectedRevision: current.revision,
      });
      if (!isLive()) return;
      setCurrent(result.item); setEdited(structuredClone(result.item.draft)); setDirty(false); setPast([]); setFuture([]);
      setVersions([]); setNotice(t("workflow.studio.saved", { n: result.item.revision }));
      setDrafts(prev => (prev ?? []).map(x => x.draft.id === result.item.draft.id ? result.item : x));
      try { await refresh(); } catch (e) { setError(errText(e)); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function prepareChantier(){
    if(!current||dirty||busy||hasStableMappings)return;
    setBusy(true);setError("");setNotice("");
    try{
      const result=await request<{chantierId:string;executionAuthorized:false}>("POST","/workflow-drafts/"+encodeURIComponent(current.draft.id)+"/chantier-proposal",{expectedRevision:current.revision});
      if(useStore.getState().user?.id!==accountId)return;
      const id=preparedChantierId(result);
      if(!id){setError(t("localTools.status.unavailable"));return;}
      setMonitorEpoch(n=>n+1);openChantiers({kind:"page",id});
    }catch(e){setError(errText(e));}finally{setBusy(false);}
  }
  async function simulate() {
    if (!current || dirty || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request<{ preview: WorkflowPreview; revision: number }>("POST", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "/preview");
      if (result.revision !== current.revision) { setError(t("workflow.studio.changedReload")); return; }
      setPreview(result.preview);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function history() {
    if (!current || busy) return;
    setBusy(true); setError("");
    try {
      const r = await request<{ history: Revision[] }>("GET", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "/history");
      setVersions(r.history);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!current || busy || !window.confirm(t("workflow.studio.deleteConfirm"))) return;
    setBusy(true); setError("");
    try {
      await request("DELETE", "/workflow-drafts/" + encodeURIComponent(current.draft.id) + "?revision=" + current.revision);
      if (!isLive()) return;
      useStore.getState().setWorkflowSelection(null);
      setCurrent(null); setEdited(null); setDirty(false); setPreview(null); setVersions([]);
      setDrafts(prev => (prev ?? []).filter(x => x.draft.id !== current.draft.id));
      setNotice(t("workflow.studio.deleted"));
      try { await refresh(); } catch (e) { setError(errText(e)); }
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  // Same rule as the server runner (workflow-draft.ts): agent and human-approval blocks only run through a chantier.
  const exec = edited ? workflowExecutionMode(edited) : null;
  const chantierMode = exec?.mode === "chantier";
  const chantierOnly = exec?.chantierOnly.map(n => n.label || LABELS[n.kind]) ?? [];
  const limit = edited && exec?.mode === "direct" ? directWorkflowLimit(edited.nodes) : null;
  const invalidMapping=edited?invalidStableWorkflowMappings(edited).length>0:false;
  const hasStableMappings=!!edited&&workflowHasStableMappings(edited.nodes);
  const limitReason=[limit? `${stages.limit} (${limit.nodes}/50 · ${limit.http}/20)` : "",invalidMapping?stages.invalidMapping:""].filter(Boolean).join(" ")||undefined;
  const stageNav = <nav className="wf-stage-nav" aria-label={stages.navigation}>{(["editor","test","activation"] as const).map(stage=><button key={stage} type="button" className={"btn"+(studioStage===stage?" btn-primary":"")} aria-pressed={studioStage===stage} aria-label={stages[stage]} aria-controls={"wf-stage-"+stage} onClick={()=>{setStudioStage(stage);if(stage!=="editor"){setCompanionOpen(false);setCompanionPreview(null);}}}>{stage==="test"?workspace.executions:stages[stage]}</button>)}</nav>;
  const workflowItem = (item: Stored) => <button key={item.draft.id} type="button" className={"wf-list-item"+(item.draft.id===current?.draft.id?" is-active":"")} onClick={()=>select(item)} disabled={busy||dirty} aria-pressed={item.draft.id===current?.draft.id}><Icon name="hook" size={18}/><span><strong>{item.draft.nodes[0]?.label||"Workflow"}</strong><small>{t("workflow.studio.itemMeta",{v:item.revision,n:item.draft.nodes.length})}</small></span></button>;
  return <section className="main dest-page wf-studio wf-workspace" data-current={!!current} aria-labelledby="wf-title">
    <div className="wf-xfield" aria-hidden="true" />
    <DestinationHeader titleId="wf-title" title={t("workflow.studio.title")} lead={current?undefined:t("workflow.studio.lead")} actions={<>
      {current&&stageNav}
      <button className="btn btn-primary" type="button" onClick={() => {setCreateOpen(v=>!v);setToolsOpen(false);}} aria-expanded={createOpen} disabled={busy || dirty || !drafts}>
        <Icon name="plus" size={16}/> {t("workflow.studio.new")}
      </button>
      <button className="btn" type="button" aria-label={t("common.openMenu")} aria-expanded={toolsOpen} onClick={()=>{setToolsOpen(v=>!v);setCreateOpen(false);}}><Icon name="more" size={20}/></button>
      </>} />
    <div className="wf-actions wf-runtime-links" hidden={!!current&&!createOpen&&!toolsOpen}>
      <WorkflowTemplates accountId={accountId} disabled={busy || dirty || !drafts} createOpen={createOpen} onBlank={() => void create()} current={!dirty && current ? current.draft : null} begin={beginEntry} isCurrent={entryCurrent} end={endEntry} onCreated={adopt} onError={setError}/>
      <button type="button" className="btn" onClick={()=>openBoard("automations")}><Icon name="bolt" size={16}/>{t("board.tab.automations")}</button>
      <button type="button" className="btn" onClick={()=>openBoard("flows")}><Icon name="hook" size={16}/>{t("board.tab.flows")}</button>
    </div>
    {error && <div className="wf-alert" role="alert">{error}</div>}
    {!drafts && error && <button className="btn btn-small" type="button" disabled={busy} onClick={()=>{setBusy(true);setError("");void refresh().then(items=>{if(items){const item=selectedWorkflow(useStore.getState().workflowSelection,accountId,items);if(item)select(item);}}).catch(e=>setError(errText(e))).finally(()=>setBusy(false));}}>{t("localTools.retry")}</button>}
    {notice && <div className="wf-success" role="status">{notice}</div>}
    <div className="wf-layout" data-current={!!current}>
      <div className="wf-side">
      <aside className="wf-list wf-card" aria-label={t("workflow.studio.listAria")}>
        <button type="button" className="wf-list-toggle" aria-expanded={listOpen||!current} onClick={()=>setListOpen(v=>!v)}><Icon name="layers" size={17}/>{workspace.all} {drafts && <span>{drafts.length}</span>}<Icon name="chevronDown" size={15}/></button>
        {!drafts && !error && <p role="status">{t("common.loading")}</p>}
        {drafts?.length === 0 && <p className="wf-empty">{t("workflow.studio.empty")}</p>}
        {current ? <>{workflowItem(current)}{listOpen&&<div className="wf-switcher-menu">{(drafts??[]).filter(item=>item.draft.id!==current.draft.id).map(workflowItem)}</div>}</> : (drafts??[]).map(workflowItem)}
      </aside>
        {!!drafts?.length && !current && <RecentRuns accountId={accountId} drafts={drafts} onOpen={(id) => { const it = drafts.find((d) => d.draft.id === id); if (it && !dirty && !busy) select(it); }} />}
      </div>
      <div className="wf-editor wf-card">
        {!edited || !current ? <div className="wf-empty-state">
          <Icon name="hook" size={32}/><h2>{t("workflow.studio.emptyTitle")}</h2>
          <p>{t("workflow.studio.emptyText")}</p>
        </div> : <>
          <div className="wf-editor-head">
            <div className="wf-compact-state"><h2>{t("workflow.studio.editorTitle")}</h2><p>{t("workflow.studio.versionState", { n: current.revision, state: t(dirty ? "workflow.studio.unsaved" : "workflow.studio.savedState") })}</p>
              <p className="wf-mode" data-mode={exec?.mode}><span className="wf-rf-badge" data-state={chantierMode ? "chantier" : "direct"}>{t(chantierMode ? "workflow.mode.chantier" : "workflow.mode.direct")}</span></p></div>
            <div className="wf-actions">
              {studioStage === "editor" && <><button className="btn" type="button" aria-pressed={companionOpen} onClick={()=>{setCompanionOpen(v=>!v);setCompanionPreview(null);setInspectorOpen(false);}}><Icon name="chat" size={16}/> {workflowCompanionText(locale)[0]}</button><button className="btn" type="button" onClick={undo} disabled={busy || !past.length} title="Ctrl+Z" aria-keyshortcuts="Control+Z">{t("workflow.studio.undo")}</button>
              <button className="btn" type="button" onClick={redo} disabled={busy || !future.length} title={t("workflow.studio.redoShortcut")} aria-keyshortcuts="Control+Shift+Z">{t("workflow.studio.redo")}</button>
              <button className="btn" type="button" onClick={() => {setCompanionOpen(false);setCompanionPreview(null);setInspectorOpen(true);void history();}} disabled={busy}>{t("workflow.studio.versions")}</button></>}
              <button className="btn btn-primary" type="button" onClick={() => void save()} disabled={!dirty || busy}>{t("workflow.studio.save")}</button>
              {dirty && <button className="btn" type="button" disabled={busy} onClick={() => select(current)}>{t("workflow.studio.revertAll")}</button>}
            </div>
          </div>
          {limitReason && <p className="wf-ndv-warn" role="note">{limitReason}</p>}
          <div className="wf-stage-panel" id="wf-stage-editor" hidden={studioStage!=="editor"}>
          {chantierMode && <div className="wf-ndv-warn wf-mode-note" role="note">
            <p>{t("workflow.mode.explain")}</p>
            <p>{t("workflow.mode.blocks", { list: chantierOnly.join(", ") })}</p>
            <button type="button" className="btn btn-small" onClick={()=>{setCompanionOpen(false);setCompanionPreview(null);setStudioStage("activation");}}>{stages.activation}</button>
            {dirty && <small>{t("workflow.mode.saveFirst")}</small>}
          </div>}
          {companionPreview&&companionOpen&&<p className="wf-companion-preview-note" role="status">{workflowCompanionText(locale)[18]} · {workflowCompanionText(locale)[6]}</p>}
          <div className="wf-visual-workbench" data-inspector={inspectorOpen} data-companion={companionOpen}>
          <WorkflowFlowCanvas key={edited.id+(companionPreview?":preview":"")} draft={companionOpen&&companionPreview?companionPreview:edited} selected={source?.id ?? ""} disabled={busy||!!companionPreview} labels={LABELS} agents={eligibleBots}
            runtime={!companionPreview&&!dirty&&runtime?.workflowId===edited.id&&runtime.revision===current.revision&&runtime.state==="linked"?runtime:null}
            marks={!companionPreview&&!dirty&&lastRun&&lastRun.revision===current.revision?Object.fromEntries(lastRun.steps.map(s=>[s.nodeId,(s.uncertain?"uncertain":s.status) as RunMark])):null}
            onArrange={()=>{if(!companionPreview&&!busy&&edited)try{const next=arrangeWorkflowDraft(edited);if(JSON.stringify(next)!==JSON.stringify(edited))commit(next);}catch(e){setError(errText(e));}}} onAdd={companionPreview?()=>{}:addPaletteNode} inspectorOpen={inspectorOpen} onInspector={()=>{if(companionPreview)return;setCompanionOpen(false);setInspectorOpen(v=>!v);}}
            onSelect={id=>{if(companionPreview)return;setSourceId(id);setInspectorOpen(true);setCompanionOpen(false);}} onMove={companionPreview?()=>{}:moveNode} onConnect={companionPreview?()=>{}:connect} onRemoveEdges={companionPreview?()=>{}:removeEdges} onRemoveNodes={companionPreview?()=>{}:removeNodes}/>
          {companionOpen&&studioStage==="editor"&&<WorkflowCompanionPanel key={accountId+":"+current.draft.id} accountId={accountId} bots={eligibleBots} draft={edited} revision={current.revision} dirty={dirty} busy={busy} onClose={()=>setCompanionOpen(false)} onPreview={setCompanionPreview} onApply={(base,candidate)=>{if(!isLive()||busy||dirty||!editedRef.current||!sameCompanionBase(base,editedRef.current))return false;commit(candidate);return true;}}/>}
          <aside className="wf-workbench-inspector" hidden={!inspectorOpen}>
          <section className="wf-inspector-title"><h3>{workspace.inspector}</h3><button type="button" className="btn btn-small" aria-label={workspace.closeInspector} onClick={()=>setInspectorOpen(false)}><Icon name="close" size={18}/></button></section>
          {source&&<WorkflowNodeInspector draft={edited} saved={current.draft} revision={current.revision} node={source} labels={LABELS} run={lastRun} dirty={dirty} disabled={busy} directTest={!chantierMode&&!limitReason} onPrepareTest={()=>{if(!busy&&!dirty&&!chantierMode&&!limitReason){setTestTarget(prev=>({nodeId:source.id,revision:current.revision,request:(prev?.request??0)+1}));setStudioStage("test");}}}>
          <section className="wf-node-inspector" data-testid="wf-node-inspector" aria-label={t("workflow.studio.stepsAria")}>
            <div className="wf-panel-head">
              <h3>{t("workflow.studio.stepsAria")}</h3>
              <select className="input wf-node-picker" aria-label={t("workflow.studio.stepsAria")} value={source?.id ?? ""} disabled={busy} onChange={e => setSourceId(e.target.value)}>
                {edited.nodes.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
              </select>
            </div>
            <ol className="wf-steps">
            {edited.nodes.map((node, idx) => <li key={node.id} className="wf-step" hidden={node.id !== source?.id}>
              <span className="wf-step-index" aria-hidden="true">{idx + 1}</span>
              <label>
                <span>{isHttp(node) ? t("workflow.block.http") : isRead(node) ? t("workflow.block.readNoWrite") : isSub(node) ? t("workflow.block.sub") : isFile(node) ? t("workflow.files.title") : isRecord(node) ? t("workflow.artifactRecord.title") : node.kind === "action" ? t("workflow.block.data") : LABELS[node.kind]}</span>
                <input className="input" aria-label={t("workflow.studio.stepName", { n: idx + 1 })} value={node.label} maxLength={120} disabled={busy} onChange={e => changeLabel(node.id, e.target.value)}/>
              </label>

              {isHttp(node)&&<WorkflowHttpEditor key={edited.id+":"+node.id+":"+current.revision+":"+JSON.stringify(node.config?.operation ?? {})} config={node.config} keys={keys??[]} disabled={busy} upstream={workflowUpstream(edited,current.draft,current.revision,node.id,lastRun)} mappingAvailable={!chantierMode} onApply={config=>changeConfig(node.id,{...settingsOf(node.config),...config})}/>}
              {isRead(node)&&<fieldset className="wf-agent-picker wf-connections" disabled={busy}><legend>{t("workflow.block.read")}</legend><p>{t("workflow.studio.readText", { id: String((node.config?.operation as Record<string,unknown>).capability_id).slice(0,12) })}</p><button type="button" className="btn btn-small" onClick={()=>changeConfig(node.id,{operation:{kind:"select",path:""}})}>{t("workflow.studio.readRemove")}</button></fieldset>}
              {isSub(node)&&<fieldset className="wf-agent-picker wf-connections" disabled={busy}><legend>{t("workflow.block.sub")}</legend>
                <label className="wf-ndv-field">{t("workflow.sub.pick")}
                  <select className="input" value={String((node.config?.operation as Record<string,unknown>).draftId??"")} onChange={e=>changeConfig(node.id,{...settingsOf(node.config),operation:{kind:"subworkflow",draftId:e.target.value}})}>
                    <option value="">{t("workflow.sub.choose")}</option>
                    {(drafts??[]).filter(d=>d.draft.id!==edited.id).map(d=>{const label=d.draft.nodes[0]?.label||d.draft.id;return <option key={d.draft.id} value={d.draft.id}>{t("workflow.sub.option",{label,n:d.draft.nodes.length})}</option>;})}
                  </select>
                </label>
                <p>{t("workflow.sub.text")}</p>
                <button type="button" className="btn btn-small" onClick={()=>changeConfig(node.id,{...settingsOf(node.config),operation:{kind:"select",path:""}})}>{t("workflow.sub.remove")}</button>
              </fieldset>}
              {isFile(node)&&node.id===source?.id&&<WorkflowFileImportEditor key={accountId+":"+edited.id+":"+node.id+":"+current.revision} config={node.config} accountId={accountId} disabled={busy||chantierMode} onApply={operation=>changeConfig(node.id,{operation})} onReset={()=>changeConfig(node.id,{operation:{kind:"select",path:""}})}/>}
              {isRecord(node)&&<WorkflowArtifactRecordEditor key={edited.id+":"+node.id} accountId={accountId} operation={node.config!.operation as Record<string,unknown>} active={node.id===source?.id} disabled={busy} onApply={operation=>{const {onError:_error,each:_each,...settings}=settingsOf(node.config);changeConfig(node.id,{...settings,operation});}} onRemove={()=>changeConfig(node.id,{...settingsOf(node.config),operation:{kind:"select",path:""}})}/>}
              {node.kind==="action"&&!isHttp(node)&&!isRead(node)&&!isSub(node)&&!isRecord(node)&&!isFile(node)&&<button type="button" className="btn btn-small" disabled={busy||chantierMode} onClick={()=>changeConfig(node.id,{operation:{...NEW_ARTIFACT_RECORD}})}>{t("workflow.artifactRecord.title")}</button>}
              {node.kind==="action"&&!isHttp(node)&&!isRead(node)&&!isSub(node)&&!isFile(node)&&!isRecord(node)&&<button type="button" className="btn btn-small" disabled={busy||chantierMode} onClick={()=>changeConfig(node.id,{operation:{kind:"file_import"}})}>{t("workflow.files.add")}</button>}
              {node.kind==="action"&&!isHttp(node)&&!isRead(node)&&!isSub(node)&&!isFile(node)&&!isRecord(node)&&<button type="button" className="btn btn-small" disabled={busy} onClick={()=>changeConfig(node.id,{...settingsOf(node.config),operation:{kind:"subworkflow",draftId:""}})}>{t("workflow.sub.add")}</button>}
              {(node.kind==="trigger"||(node.kind==="action"&&!isHttp(node)&&!isRead(node)&&!isSub(node)&&!isFile(node)&&!isRecord(node)))&&<WorkflowDataEditor key={edited.id+":"+node.id+":"+current.revision} kind={node.kind} config={node.config} disabled={busy} accountId={accountId} active={node.id===source?.id} joinInputs={edited.nodes.filter(n=>edited.edges.some(e=>e.source===n.id&&e.target===node.id)).map(n=>({nodeId:n.id,label:n.label}))} upstream={workflowUpstream(edited,current.draft,current.revision,node.id,lastRun)} onApply={config=>changeConfig(node.id,{...settingsOf(node.config),...config})}/>}
              {node.kind==="action"&&!isHttp(node)&&!isSub(node)&&!isFile(node)&&!isRecord(node)&&<button type="button" className="btn btn-small" disabled={busy} aria-expanded={connectorTarget===node.id} aria-controls="wf-connector-action" onClick={()=>setConnectorTarget(id=>id===node.id?"":node.id)}>{t("workflow.connectors.title")}</button>}
              {node.kind==="condition"&&<WorkflowConditionEditor fields={workflowUpstream(edited,current.draft,current.revision,node.id,lastRun).flatMap(u=>u.fields)} key={edited.id+":"+node.id+":"+current.revision} config={node.config} targets={edited.edges.filter(e=>e.source===node.id).flatMap(e=>edited.nodes.filter(n=>n.id===e.target))} disabled={busy} onApply={config=>changeConfig(node.id,config)}/>}
              {node.kind==="action"&&!isFile(node)&&<WorkflowBlockSettings key={"set:"+edited.id+":"+node.id+":"+current.revision+":"+JSON.stringify(settingsOf(node.config))} config={node.config} isHttp={isHttp(node)} canIgnore={!isRecord(node)||(node.config?.operation as Record<string,unknown>)?.mode!=="upsert"} disabled={busy} lastOutput={(()=>{const st=workflowRunStep(edited,current.draft,current.revision,node.id,lastRun);if(!st?.output||st.partial||st.status!=="ok"||st.pinned)return undefined;try{JSON.parse(st.output);return st.output;}catch{return undefined;}})()} onChange={config=>changeConfig(node.id,config)}/>}
              {(node.kind==="agent"||node.kind==="action"||node.kind==="report")&&<label className="wf-agent-picker">{t("workflow.studio.agent")}<select className="input" value={node.agentId??""} disabled={busy} onChange={e=>assignAgent(node.id,e.target.value)}><option value="">{t("workflow.common.unassigned")}</option>{node.agentId&&!eligibleBots.some(b=>b.id===node.agentId)&&<option value={node.agentId} disabled>{t("workflow.studio.agentUnavailable")}</option>}{eligibleBots.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
            </li>)}
            </ol>
          </section>
          {connectorNode&&<div id="wf-connector-action" hidden={source?.id!==connectorNode.id} style={source?.id!==connectorNode.id?{display:"none"}:undefined}>
            <WorkflowConnectorInspector key={accountId+":"+current.draft.id+":"+connectorNode.id} accountId={accountId} agents={eligibleBots.map(b=>({id:b.id,name:b.name}))} disabled={busy} actions={[{id:connectorNode.id,label:connectorNode.label}]} preferredTarget={connectorNode.id} onBind={(id,config)=>changeConfig(id,{...settingsOf(connectorNode.config),...config})}/>
          </div>}
          </WorkflowNodeInspector>}
          <details className="wf-connections" aria-label={t("workflow.studio.connAria")}><summary>{t("workflow.studio.connTitle")}</summary>
            <p>{t("workflow.studio.connText")}</p>
            <div className="wf-connection-controls">
              <label>{t("workflow.studio.connSource")}<select className="input" value={source?.id ?? ""} disabled={busy} onChange={e => setSourceId(e.target.value)}>{edited.nodes.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label>
              <label>{t("workflow.studio.connTarget")}<select className="input" value={target?.id ?? ""} disabled={busy || !target} onChange={e => setTargetId(e.target.value)}>{!target && <option value="">{t("workflow.studio.connNoTarget")}</option>}{edited.nodes.filter(n => n.kind !== "trigger" && n.id !== source?.id).map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label>
              <button type="button" className="btn" disabled={busy || !source || !target || edited.edges.length >= 300} onClick={() => changeConnection()}>{t("workflow.studio.connLink")}</button>
            </div>
            <ul>{edited.edges.map(e => <li key={e.id}><span>{edited.nodes.find(n => n.id === e.source)?.label} → {edited.nodes.find(n => n.id === e.target)?.label}</span><button className="btn btn-small" type="button" disabled={busy} onClick={() => changeConnection(e.id)} aria-label={t("workflow.studio.connRemoveAria", { id: e.id })}>{t("workflow.common.remove")}</button></li>)}</ul>
          </details>
          {source?.kind!=="trigger"&&<button type="button" className="btn btn-small" disabled={busy||!source} onClick={()=>source&&removeNodes([source.id])}>{t("workflow.common.remove")}</button>}
          <details className="wf-graph-summary"><summary>{t("workflow.canvas.title")}</summary><FlowPreview draft={edited} labels={LABELS}/></details>
          {versions.length > 0 && <section className="wf-history">
            <h3>{t("workflow.studio.historyTitle")}</h3>
            <ul>{versions.map(v => <li key={v.revision}>{t("workflow.studio.historyRow", { v: v.revision, date: new Date(v.savedAt).toLocaleString(intlLocale()), n: v.draft.nodes.length })}</li>)}</ul>
          </section>}
          <button type="button" className="btn wf-danger" onClick={() => void remove()} disabled={busy}>{t("workflow.studio.delete")}</button>
          </aside></div>
          </div>
          <div className="wf-stage-panel" id="wf-stage-test" hidden={studioStage!=="test"}>
          <button className="btn" type="button" onClick={() => void simulate()} disabled={dirty || busy}><Icon name="eye" size={16}/> {t("workflow.studio.simulate")}</button>
          <WorkflowRunPanel key={accountId+":"+current.draft.id+":"+runTick} accountId={accountId} draftId={current.draft.id} revision={current.revision} dirty={dirty} disabled={busy} blocks={current.draft.nodes.map(n=>({id:n.id,label:n.label}))} chantierOnly={chantierMode ? chantierOnly : null} limitReason={limitReason} onPrepareChantier={hasStableMappings?undefined:()=>void prepareChantier()} targetRequest={testTarget} onRun={setLastRun}/>
          {preview && <section className="wf-preview" aria-live="polite">
            <h3>{t("workflow.studio.previewTitle", { n: preview.steps.length })}</h3>
            <p>{t("workflow.studio.previewNone")}</p>
            <p>{t("workflow.studio.previewWaves")}</p>
            <ol>{preview.waves.map((wave, index) => <li key={index}><strong>{t("workflow.studio.previewGroup", { i: index + 1, n: wave.length })}</strong><ul>{wave.map(id => { const s = preview.steps.find(step => step.nodeId === id)!; return <li key={id}><strong>{s.label}</strong> — {s.requiresOwnerApproval ? t("workflow.studio.previewApproval") : t("workflow.studio.previewPlanned")} <small>{s.advisory}</small></li>; })}</ul></li>)}</ol>
          </section>}
          </div>
          <div className="wf-stage-panel" id="wf-stage-activation" hidden={studioStage!=="activation"}>
          <button className={"btn"+(chantierMode?" btn-primary":"")} type="button" onClick={()=>void prepareChantier()} disabled={dirty||busy||hasStableMappings}>{t("workflow.studio.prepare")}</button>
          {hasStableMappings&&<p className="wf-ndv-warn" role="note">{stages.chantierMapping}</p>}
          <WorkflowWriteApprovals key={accountId+":"+current.draft.id+":approvals"} accountId={accountId} draftId={current.draft.id} disabled={busy} onDecided={()=>setRunTick(t=>t+1)}/>
          <WorkflowKeys accountId={accountId} keys={keys} disabled={busy} onChange={setKeys}/>
          <section className="wf-runtime" aria-label={t("workflow.studio.routineAria")}>
            <h3>{t("workflow.studio.routineTitle")}</h3>
            <p>{t("workflow.studio.routineText")}</p>
            {chantierMode && <p className="wf-ndv-warn" role="note">{t("workflow.mode.routineBlocked")}</p>}
            <label>{t("workflow.studio.routineRef")}<input className="input" readOnly value={current.draft.id+"@"+current.revision} onFocus={e=>e.currentTarget.select()}/></label>
            <WorkflowRoutineBinding key={accountId+":"+current.draft.id+":"+current.revision} accountId={accountId} agentIds={eligibleBots.map(b=>b.id)} agentNames={Object.fromEntries(eligibleBots.map(b=>[b.id,b.name]))} reference={current.draft.id+"@"+current.revision} disabled={dirty||busy||chantierMode||!!limitReason}/>
            <button type="button" className="btn btn-small" disabled={dirty||busy||!!limitReason} onClick={()=>openBoard("automations")}>{t("workflow.studio.routineConfigure")}</button>
            {dirty&&<p role="status">{t("workflow.studio.routineSaveFirst")}</p>}
          </section>
          <p>{t("workflow.studio.prepareText")}</p>
          {!dirty&&<section className="wf-runtime" aria-label={t("workflow.studio.monitorAria")}>
            <h3>{t("workflow.studio.monitorTitle")}</h3>
            <p>{runtimeError?t("workflow.studio.monitorError"):!runtime?t("workflow.studio.monitorReading"):runtime.state==="unlinked"?t("workflow.studio.monitorUnlinked"):runtime.state==="plan-changed"?t("workflow.studio.monitorPlanChanged"):runtime.state==="unavailable"?t("workflow.studio.monitorUnavailable"):t("workflow.studio.monitorState",{status:String(runtime.chantierStatus),time:new Date(runtime.observedAt).toLocaleTimeString(intlLocale())})}</p>
            {runtime?.chantierId&&<button type="button" className="btn btn-small" onClick={()=>openChantiers({kind:"page",id:runtime.chantierId!})}>{t("workflow.studio.monitorOpen")}</button>}
            <button type="button" className="btn btn-small" onClick={()=>setMonitorEpoch(n=>n+1)}>{t("workflow.common.refresh")}</button>
          </section>}
          {!dirty&&runtime?.workflowId===edited.id&&runtime.revision===current.revision&&runtime.state==="linked"&&runtime.chantierId&&<WorkflowResultHistory key={accountId+":"+edited.id+":"+current.revision+":"+runtime.chantierId} accountId={accountId} workflowId={edited.id} revision={current.revision} canEnable={runtime.chantierStatus==="proposed"}/>}
          </div>
        </>}
      </div>
    </div>
    <p className="wf-disclaimer"><Icon name="shield" size={16}/> {t("workflow.studio.disclaimer")}</p>
  </section>;
}
