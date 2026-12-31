import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { WorkflowDraft, WorkflowNodeKind } from "../../../server/src/workflow-draft.js";
import { intlLocale, sideText, useLocale, useT, type t as T } from "../i18n";
import { INSPECTOR_TEXT } from "../lib/workflowInspectorText";
import { Icon } from "./Icon";
import { caption, nodeIcon, nodeTone } from "./WorkflowFlowCanvas";
import type { WorkflowRun, RunStep } from "./WorkflowRunPanel";
import { workflowRunStep, workflowUpstream } from "./workflowUpstream";
import "./WorkflowNodeInspector.css";

type Tab = "configuration" | "inputs" | "output";
const TABS: Tab[] = ["configuration", "inputs", "output"];
const TYPES = { texte: "workflow.type.text", nombre: "workflow.type.number", liste: "workflow.type.list", objet: "workflow.type.object", "oui/non": "workflow.type.boolean", vide: "workflow.type.empty" } as const;
const STEP = { ok: "workflow.status.ok", error: "workflow.status.error", skipped: "workflow.status.skipped", waiting: "workflow.status.waiting" } as const;
type Copy = ReturnType<typeof sideText<typeof INSPECTOR_TEXT.fr>>;
type Props = {
  draft: WorkflowDraft; saved: WorkflowDraft; revision: number; node: WorkflowDraft["nodes"][number];
  labels: Record<WorkflowNodeKind, string>; run: WorkflowRun | null; dirty: boolean; disabled: boolean; directTest: boolean;
  onPrepareTest: () => void; children: ReactNode;
};
function EvidenceValue({ value }: { value: string }) {
  // Do not infer missing/truncated JSON. Use the actual bounded receipt as plain text.
  return <pre className="wf-inspector-value" tabIndex={0}>{value}</pre>;
}
function EvidenceFlags({ step, run, d, t }: { step: RunStep; run: WorkflowRun; d: Copy; t: typeof T }) {
  const sample = run.source === "test" || step.simulated || step.pinned;
  return <div className="wf-inspector-receipt">
    <div className="wf-inspector-badges">
      <span className="wf-rf-badge" data-state={step.uncertain ? "uncertain" : sample && step.status === "ok" ? "direct" : step.status}>{step.uncertain ? t("workflow.status.uncertain") : t(STEP[step.status])}</span>
      <small>{run.source === "test" || step.simulated ? d.test : d.recorded} · {d.revision} {run.revision}</small>
    </div>
    <small>{new Date(run.startedAt).toLocaleString(intlLocale())}{step.status !== "skipped" ? " · " + step.ms + " ms" : ""}</small>
    {step.pinned && <p className="wf-ndv-hint">{d.pinned}</p>}
    {step.partial && <p className="wf-ndv-warn">{d.partial}</p>}
    {step.uncertain && <p className="wf-ndv-warn">{d.uncertain}</p>}
    {step.error && <p className="wf-ndv-warn" role="alert">{step.error}</p>}
    {!!step.attempts?.length && <details><summary>{d.attempts} ({step.attempts.length})</summary><ul className="wf-inspector-attempts">{step.attempts.map((a,i)=><li key={i}>{a.attempt} · {a.status ?? a.error ?? "?"} · {a.ms} ms</li>)}</ul></details>}
  </div>;
}
export function WorkflowNodeInspector({ draft, saved, revision, node, labels, run, dirty, disabled, directTest, onPrepareTest, children }: Props) {
  const t = useT(), d = sideText("workflowInspector", INSPECTOR_TEXT, useLocale());
  const id = "wf-inspector-" + useId().replace(/:/g, "");
  const [selection,setSelection] = useState<{nodeId:string;tab:Tab}>({nodeId:node.id,tab:"configuration"});
  const tab = selection.nodeId === node.id ? selection.tab : "configuration";
  const setTab = (next:Tab) => setSelection({nodeId:node.id,tab:next});
  const tabs = useRef<Partial<Record<Tab, HTMLButtonElement|null>>>({});
  const op = node.config?.operation as Record<string,unknown> | undefined;
  const step = workflowRunStep(draft,saved,revision,node.id,run);
  const fields = workflowUpstream(draft,saved,revision,node.id,run);
  const parents = draft.edges.filter(e=>e.target===node.id).map(e=>draft.nodes.find(n=>n.id===e.source)).filter(n=>!!n);
  const pinned = node.config && Object.prototype.hasOwnProperty.call(node.config,"pinned") ? node.config.pinned : undefined;
  const mapping = node.kind === "condition" || node.kind === "action" && !["connector_read","connector_write","subworkflow","file_import","artifact_record"].includes(String(op?.kind));
  function keyTab(event:KeyboardEvent<HTMLButtonElement>, current:Tab) {
    const index = TABS.indexOf(current);
    const next = event.key === "ArrowRight" ? TABS[(index+1)%TABS.length] : event.key === "ArrowLeft" ? TABS[(index+TABS.length-1)%TABS.length] : event.key === "Home" ? TABS[0] : event.key === "End" ? TABS[TABS.length-1] : undefined;
    if(next){event.preventDefault();setTab(next);tabs.current[next]?.focus();}
  }
  const goConfiguration=()=>{setTab("configuration");tabs.current.configuration?.focus();};
  const reason=dirty?d.saveFirst:!directTest?d.blocked:d.testHint;
  return <div className="wf-rich-inspector" data-testid="wf-rich-inspector" data-tone={nodeTone(node.kind,op??null)}>
    <header className="wf-inspector-node-head">
      <span className="wf-node-icon"><Icon name={nodeIcon(node.kind,op??null)} size={19}/></span>
      <div><small>{caption(node.kind,labels,op??null,t)}</small><strong>{node.label}</strong></div>
    </header>
    <div className="wf-inspector-tabs" role="tablist" aria-label={d.observations}>
      {TABS.map(item=><button type="button" ref={el=>{tabs.current[item]=el;}} key={item} role="tab" id={id+"-"+item}
        aria-controls={id+"-"+item+"-panel"} aria-selected={tab===item} tabIndex={tab===item?0:-1}
        onKeyDown={e=>keyTab(e,item)} onClick={()=>setTab(item)}>{d[item]}</button>)}
    </div>
    {/* Keep native editors mounted while inspecting data, including their unapplied local forms. */}
    <div role="tabpanel" id={id+"-configuration-panel"} aria-labelledby={id+"-configuration"} hidden={tab!=="configuration"}>{children}</div>
    <div role="tabpanel" id={id+"-inputs-panel"} aria-labelledby={id+"-inputs"} hidden={tab!=="inputs"} className="wf-inspector-evidence">
      {step&&run ? <><EvidenceFlags step={step} run={run} d={d} t={t}/>{step.input!==undefined?<EvidenceValue value={step.input}/>:<p className="wf-ndv-empty">{d.noInput}</p>}</> :
        <p className="wf-ndv-empty">{d.noReceipt}</p>}
      {node.kind==="trigger"&&node.config?.input!==undefined&&<section><h4>{d.triggerSample}</h4><EvidenceValue value={JSON.stringify(node.config.input,null,2)}/></section>}
      <section>
        <h4>{d.upstream}</h4>
        {!parents.length&&<p className="wf-ndv-hint">{d.noIncoming}</p>}
        {!!parents.length&&<ul className="wf-inspector-sources">{parents.map(parent=>{
          const observed=fields.find(u=>u.nodeId===parent.id);
          const producer=workflowRunStep(draft,saved,revision,parent.id,run);
          return <li key={parent.id}><strong>{parent.label}</strong>
            {observed&&run ? <>
              <small>{run.source==="test"||producer?.simulated?d.test:producer?.pinned?d.pinned:d.recorded}</small>
              {observed.partial&&<p className="wf-ndv-hint">{d.partial}</p>}
              <ul className="wf-inspector-fields">{observed.fields.map(f=><li key={f.path}><code>{f.path||t("workflow.data.all")}</code><span>{TYPES[f.type as keyof typeof TYPES]?t(TYPES[f.type as keyof typeof TYPES]):f.type}</span><small>{f.sample}</small></li>)}</ul>
            </>:<p className="wf-ndv-hint">{d.noFields}</p>}
          </li>;
        })}</ul>}
        {!!fields.length&&mapping&&<><p className="wf-ndv-hint">{d.mappingHint}</p><button type="button" className="btn btn-small" onClick={goConfiguration}>{d.mapping}</button></>}
      </section>
    </div>
    <div role="tabpanel" id={id+"-output-panel"} aria-labelledby={id+"-output"} hidden={tab!=="output"} className="wf-inspector-evidence">
      {step&&run ? <><EvidenceFlags step={step} run={run} d={d} t={t}/>{step.output!==undefined?<EvidenceValue value={step.output}/>:<p className="wf-ndv-empty">{d.noOutput}</p>}</> :
        <p className="wf-ndv-empty">{d.noReceipt}</p>}
      {pinned!==undefined&&<section><h4>{d.pinned}</h4><EvidenceValue value={JSON.stringify(pinned,null,2)}/></section>}
    </div>
    <footer className="wf-inspector-test">
      <button type="button" className="btn btn-small" disabled={disabled||dirty||!directTest} aria-describedby={id+"-test-hint"} onClick={onPrepareTest}><Icon name="eye" size={16}/> {d.prepareTest}</button>
      <p id={id+"-test-hint"} className="wf-ndv-hint">{reason}</p>
    </footer>
  </div>;
}
