/**
 * The Workflow Studio inspector (right panel, collapsible): the selected node's name, its typed fields (from the shared
 * registry: text, templates, numbers, choices, companion, connected app, JSON…), what is still to complete, its
 * connections (« Relier à… », the keyboard way to connect), and deletion. Every field has a visible label.
 */
import { useEffect, useMemo, useState } from "react";
import { handlesOf, isExternal, nodeDef, type FieldDef } from "../../../../server/src/clientshared/workflownodes.ts";
import { useT, type Key } from "../../i18n";
import type { Bot } from "../../types";
import { Icon } from "../Icon";
import { connect, removeEdge, removeNodes, updateNode, type EditorGraph, type Issue } from "./graph";
import { handleLabelKey } from "./WorkflowNodeCard";
import type { AppTool } from "./wfApi";
import { CATEGORY_ICON, Icon3D } from "./WfIcon";

const CRON_PRESETS = ["0 9 * * *", "0 8 * * 1", "0 * * * *", "*/30 * * * *", "0 18 * * 1-5"];

function JsonField({ id, value, onChange, invalidText }: { id: string; value: unknown; onChange(v: unknown): void; invalidText: string }) {
  const [text, setText] = useState(() => JSON.stringify(value ?? {}, null, 2));
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(JSON.stringify(value ?? {}, null, 2)); setBad(false); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <textarea id={id} className="input wf-mono" rows={5} value={text} aria-invalid={bad} aria-describedby={bad ? `${id}-err` : undefined}
      onChange={(e) => { setText(e.target.value); try { const v = JSON.parse(e.target.value); if (v && typeof v === "object") { setBad(false); onChange(v); } else setBad(true); } catch { setBad(true); } }} />
    {bad && <span id={`${id}-err`} className="wf-field-error">{invalidText}</span>}
  </>;
}

export function WorkflowInspector({ graph, nodeId, issues, bots, apps, onChange, onClose }: {
  graph: EditorGraph; nodeId: string; issues: Issue[]; bots: Bot[]; apps: AppTool[] | null;
  onChange(g: EditorGraph): void; onClose(): void;
}) {
  const t = useT();
  const node = graph.nodes.find((n) => n.id === nodeId);
  const [linkHandle, setLinkHandle] = useState("");
  const [linkTarget, setLinkTarget] = useState("");
  const [linkError, setLinkError] = useState("");
  const refs = useMemo(() => graph.nodes.filter((n) => n.id !== nodeId).map((n) => ({ id: n.id, label: n.label, ref: n.type.startsWith("trigger.") ? "{{trigger.payload}}" : n.type === "agent.ask" ? `{{nodes.${n.id}.text}}` : `{{nodes.${n.id}}}` })), [graph.nodes, nodeId]);
  if (!node) return null;
  const def = nodeDef(node.type);
  const mine = issues.filter((i) => i.nodeId === node.id);
  const handles = handlesOf(node.type, node.config);
  const outgoing = graph.edges.filter((e) => e.source === node.id);
  const incoming = graph.edges.filter((e) => e.target === node.id);
  const set = (key: string, v: unknown) => onChange(updateNode(graph, node.id, { config: { ...node.config, [key]: v } }));
  const fid = (k: string) => `wf-f-${node.id}-${k}`;
  const handleName = (h: string) => h.startsWith("case_") ? ((node.config.cases as string[] | undefined)?.[Number(h.slice(5))] ?? h) : t(handleLabelKey(h) as Key);
  const labelOf = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;
  const companions = bots.filter((b) => b.kind === "agent");

  const field = (f: FieldDef) => {
    const v = node.config[f.key];
    const id = fid(f.key);
    const problem = mine.find((i) => i.field === f.key);
    const label = <label htmlFor={id} className="wf-field-label">{t(`wf.field.${f.key}` as Key)}{f.required && <span aria-hidden="true"> *</span>}</label>;
    const err = problem ? <span className="wf-field-error" id={`${id}-p`}>{t(`wf.problem.${problem.problem.replace(/ /g, "_")}` as Key)}</span> : null;
    const described = problem ? `${id}-p` : undefined;
    let input: React.ReactNode;
    switch (f.kind) {
      case "textarea": input = <textarea id={id} className="input" rows={4} maxLength={f.maxLength} value={String(v ?? "")} aria-describedby={described} onChange={(e) => set(f.key, e.target.value)} />; break;
      case "number": input = <input id={id} className="input" type="number" min={f.min} max={f.max} value={v === undefined ? "" : String(v)} aria-describedby={described} onChange={(e) => set(f.key, e.target.value === "" ? undefined : Number(e.target.value))} />; break;
      case "boolean": input = <input id={id} type="checkbox" className="wf-check" checked={v === true} onChange={(e) => set(f.key, e.target.checked)} />; break;
      case "select": input = <select id={id} className="input" value={String(v ?? "")} aria-describedby={described} onChange={(e) => set(f.key, e.target.value)}>
        {!f.required && <option value="">—</option>}
        {(f.options ?? []).map((o) => <option key={o} value={o}>{t(`wf.opt.${o}` as Key)}</option>)}
      </select>; break;
      case "multiselect": input = <fieldset className="wf-multi" aria-describedby={described}><legend className="sr-only">{t(`wf.field.${f.key}` as Key)}</legend>
        {(f.options ?? []).map((o) => { const list = Array.isArray(v) ? (v as string[]) : []; return <label key={o} className="wf-chip"><input type="checkbox" checked={list.includes(o)} onChange={(e) => set(f.key, e.target.checked ? [...list, o] : list.filter((x) => x !== o))} />{t(`wf.opt.${o}` as Key)}</label>; })}
      </fieldset>; break;
      case "list": input = <textarea id={id} className="input" rows={3} value={Array.isArray(v) ? (v as string[]).join("\n") : ""} aria-describedby={`${id}-h`} onChange={(e) => set(f.key, e.target.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, f.max ?? 8))} />; break;
      case "cron": input = <>
        <select className="input" aria-label={t("wf.cron.presets")} value={CRON_PRESETS.includes(String(v)) ? String(v) : ""} onChange={(e) => e.target.value && set(f.key, e.target.value)}>
          <option value="">{t("wf.cron.custom")}</option>
          {CRON_PRESETS.map((c) => <option key={c} value={c}>{t(`wf.cron.p${CRON_PRESETS.indexOf(c)}` as Key)}</option>)}
        </select>
        <input id={id} className="input wf-mono" value={String(v ?? "")} aria-describedby={`${id}-h ${described ?? ""}`} onChange={(e) => set(f.key, e.target.value)} />
      </>; break;
      case "json": input = <JsonField id={id} value={v} onChange={(x) => set(f.key, x)} invalidText={t("wf.problem.not_JSON")} />; break;
      case "companion": input = companions.length ? <select id={id} className="input" value={String(v ?? "")} aria-describedby={described} onChange={(e) => set(f.key, e.target.value)}>
        <option value="">{t("wf.inspector.chooseCompanion")}</option>
        {companions.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select> : <p className="wf-blocked">{t("wf.inspector.noCompanion")}</p>; break;
      case "connector": {
        const conns = [...new Map((apps ?? []).map((a) => [a.connectorId, a.connectorName])).entries()];
        input = apps === null ? <p className="muted">{t("wf.inspector.appsLoading")}</p> : conns.length ? <>
          <select id={id} className="input" value={String(v ?? "")} aria-describedby={described} onChange={(e) => onChange(updateNode(graph, node.id, { config: { ...node.config, connectorId: e.target.value, tool: "" } }))}>
            <option value="">{t("wf.inspector.chooseApp")}</option>
            {conns.map(([cid, name]) => <option key={cid} value={cid}>{name}</option>)}
          </select>
        </> : <p className="wf-blocked">{t("wf.inspector.noApps")}</p>;
        break;
      }
      default:
        if (f.key === "tool" && node.type === "app.action") {
          const tools = (apps ?? []).filter((a) => a.connectorId === node.config.connectorId);
          input = tools.length ? <select id={id} className="input" value={String(v ?? "")} aria-describedby={described} onChange={(e) => onChange(updateNode(graph, node.id, { config: { ...node.config, tool: e.target.value, readOnly: tools.find((x) => x.tool === e.target.value)?.readOnly === true } }))}>
            <option value="">{t("wf.inspector.chooseAction")}</option>
            {tools.map((x) => <option key={x.tool} value={x.tool}>{x.tool}{x.readOnly ? ` · ${t("wf.inspector.readOnly")}` : ""}</option>)}
          </select> : <input id={id} className="input" value={String(v ?? "")} aria-describedby={described} onChange={(e) => set(f.key, e.target.value)} />;
        } else input = <input id={id} className="input" maxLength={f.maxLength} value={String(v ?? "")} aria-describedby={described} onChange={(e) => set(f.key, e.target.value)} />;
    }
    return <div key={f.key} className={`wf-field${f.kind === "boolean" ? " is-inline" : ""}`}>
      {label}{input}
      {(f.kind === "list" || f.kind === "cron") && <span className="wf-field-help" id={`${id}-h`}>{t(f.kind === "list" ? "wf.inspector.listHelp" : "wf.cron.help")}</span>}
      {f.template && <span className="wf-field-help">{t("wf.inspector.templateHelp")}</span>}
      {err}
    </div>;
  };

  const doLink = () => {
    const r = connect(graph, node.id, linkHandle || handles[0], linkTarget);
    if (r.error) { setLinkError(t(`wf.connect.${r.error}` as Key)); return; }
    setLinkError(""); setLinkTarget(""); onChange(r.graph);
  };

  return (
    <aside className="wf-inspector" aria-labelledby="wf-inspector-title">
      <div className="wf-inspector-head">
        <Icon3D name={CATEGORY_ICON[def?.category ?? "logic"]} size={36} />
        <div>
          <h3 id="wf-inspector-title" tabIndex={-1}>{t(`wf.node.${node.type}.label` as Key)}</h3>
          <p>{t(`wf.node.${node.type}.desc` as Key)}</p>
        </div>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label={t("wf.inspector.close")}><Icon name="close" size={16} /></button>
      </div>
      {(isExternal(node.type, node.config) || node.type === "human.approval") && <p className="wf-note is-rose"><Icon name="shield" size={14} /> {t("wf.inspector.approvalNote")}</p>}
      {node.type === "social.draft" && <p className="wf-note"><Icon name="info" size={14} /> {t("wf.inspector.socialNote")}</p>}
      <div className="wf-field">
        <label htmlFor={fid("label")} className="wf-field-label">{t("wf.field.label")}</label>
        <input id={fid("label")} className="input" maxLength={120} value={node.label} onChange={(e) => onChange(updateNode(graph, node.id, { label: e.target.value.slice(0, 120) }))} />
      </div>
      {def?.fields.map(field)}
      {refs.length > 0 && <details className="wf-refs"><summary>{t("wf.inspector.refs")}</summary><ul>{refs.map((r) => <li key={r.id}><code>{r.ref}</code> <span>{r.label}</span></li>)}</ul></details>}
      <section className="wf-links" aria-labelledby={`wf-links-${node.id}`}>
        <h4 id={`wf-links-${node.id}`}>{t("wf.inspector.links")}</h4>
        <ul>
          {incoming.map((e) => <li key={e.id}><span>← {labelOf(e.source)}</span><button type="button" className="btn btn-small btn-ghost" onClick={() => onChange(removeEdge(graph, e.id))} aria-label={t("wf.inspector.unlink", { name: labelOf(e.source) })}><Icon name="close" size={14} /></button></li>)}
          {outgoing.map((e) => <li key={e.id}><span>→ {labelOf(e.target)}{handles.length > 1 && e.sourceHandle ? ` (${handleName(e.sourceHandle)})` : ""}</span><button type="button" className="btn btn-small btn-ghost" onClick={() => onChange(removeEdge(graph, e.id))} aria-label={t("wf.inspector.unlink", { name: labelOf(e.target) })}><Icon name="close" size={14} /></button></li>)}
        </ul>
        {handles.length > 0 && <div className="wf-link-row">
          {handles.length > 1 && <select className="input" aria-label={t("wf.inspector.output")} value={linkHandle || handles[0]} onChange={(e) => setLinkHandle(e.target.value)}>{handles.map((h) => <option key={h} value={h}>{handleName(h)}</option>)}</select>}
          <select className="input" aria-label={t("wf.inspector.linkTo")} value={linkTarget} onChange={(e) => setLinkTarget(e.target.value)}>
            <option value="">{t("wf.inspector.linkTo")}</option>
            {graph.nodes.filter((n) => n.id !== node.id && !n.type.startsWith("trigger.")).map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
          <button type="button" className="btn btn-small" disabled={!linkTarget} onClick={doLink}>{t("wf.inspector.link")}</button>
        </div>}
        {linkError && <p className="wf-field-error" role="alert">{linkError}</p>}
      </section>
      <button type="button" className="btn btn-small wf-danger" onClick={() => { onChange(removeNodes(graph, [node.id])); onClose(); }}><Icon name="trash" size={14} /> {t("wf.inspector.delete")}</button>
    </aside>
  );
}
