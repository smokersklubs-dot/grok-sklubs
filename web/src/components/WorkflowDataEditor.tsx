import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api";
import { useT } from "../i18n";
import { WorkflowReadableResult } from "./WorkflowReadableResult";
import { fromTransformLines, toTransformLines } from "./workflowTransformLines";
export type FieldRow = { path: string; type: string; sample: string };
export type UpstreamFields = { nodeId?:string; label: string; fields: FieldRow[]; value?: unknown; joinSample?:unknown; partial?: boolean }[];
type JoinInput = {nodeId:string; label:string};
type JoinSource = {nodeId:string;path:string;as:string};
type Props = { joinInputs?:JoinInput[]; kind: "trigger" | "action"; config?: Record<string, unknown>; disabled: boolean; onApply: (config: Record<string, unknown>) => void; upstream?: UpstreamFields; accountId?: string; active?: boolean };
type Op = Record<string, unknown>;
type Mode = "path" | "lines" | "template";
const KINDS = [["select", "workflow.data.op.select", "→"], ["filter", "workflow.data.op.filter", "⏷"], ["map", "workflow.data.op.map", "▤"], ["set", "workflow.data.op.set", "✎"], ["split", "workflow.data.op.split", "⑂"], ["sort", "workflow.data.op.sort", "⇅"], ["limit", "workflow.data.op.limit", "⋯"], ["unique", "workflow.data.op.unique", "◇"], ["summarize", "workflow.data.op.summarize", "Σ"], ["format", "workflow.data.op.format", "☰"], ["merge", "workflow.data.op.merge", "⊕"], ["join", "workflow.data.op.join", "⋈"], ["condition", "workflow.data.op.condition", "?"], ["transform", "workflow.data.op.transform", "ƒ"]] as const;
const kinds: string[] = KINDS.map((k) => k[0]);
const GLYPH: Record<string, string> = { texte: "Aa", nombre: "#", liste: "[ ]", objet: "{ }", "oui/non": "✓", vide: "∅" };
/** The server names field types in French (workflow-data.ts describeFields): those ids stay, only their display is translated. */
const TYPE_KEYS = { texte: "workflow.type.text", nombre: "workflow.type.number", liste: "workflow.type.list", objet: "workflow.type.object", "oui/non": "workflow.type.boolean", vide: "workflow.type.empty" } as const;
const typeKey = (type: string) => (TYPE_KEYS as Record<string, (typeof TYPE_KEYS)[keyof typeof TYPE_KEYS]>)[type];
const initial = (kind: Props["kind"], config?: Record<string, unknown>) => JSON.stringify(kind === "trigger" ? config?.input ?? {} : config?.operation ?? { kind: "select", path: "" }, null, 2);
const toLines = (o: unknown) => o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).map(([k, v]) => `${k}=${String(v)}`).join("\n") : "";
const fromLines = (t: string) => Object.fromEntries(t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf("="); return i < 1 ? [l, ""] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const aggLines = (a: unknown) => Array.isArray(a) ? a.map((x) => { const o = x as Op; return `${o.name}=${o.fn}${o.path ? ":" + o.path : ""}`; }).join("\n") : "";
const fromAgg = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [n, rest = ""] = l.split("="); const [fn, path] = rest.split(":"); return { name: (n ?? "").trim(), fn: (fn ?? "").trim(), ...(path ? { path: path.trim() } : {}) }; });
const lastName = (path: string) => (path.split("/").filter((x) => x && !/^\d+$/.test(x)).pop() ?? "champ").replace(/~1/g, "/").replace(/~0/g, "~");
/** A typed value only when the text is exactly that number or yes/no: "01234" and "1." stay text. */
const canonical = (t: string): string | number | boolean => t === "true" ? true : t === "false" ? false : t.trim() !== "" && String(Number(t)) === t ? Number(t) : t;
const firstItem = (v: unknown) => Array.isArray(v) ? v[0] : v;

export function WorkflowDataEditor({ kind, config, disabled, onApply, upstream = [], joinInputs = [], accountId, active = true }: Props) {
  const t = useT();
  const [raw, setRaw] = useState(initial(kind, config));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [forceText, setForceText] = useState(() => typeof ((config?.operation as Op | undefined)?.test as Op | undefined)?.value === "string" && canonical(String(((config?.operation as Op).test as Op).value)) !== ((config?.operation as Op).test as Op).value);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [focus, setFocus] = useState<{ key: string; mode: Mode } | null>(null);
  const [inTab, setInTab] = useState<"schema" | "json">("schema");
  const [outTab, setOutTab] = useState<"view" | "json">("view");
  type Preview = { state: "idle" | "wait" | "ok" | "err"; value?: unknown; message?: string };
  const [previewState, setPreview] = useState<Preview & { signature?: string }>({ state: "idle" });
  const id = "wf-fields-" + useId().replace(/:/g, "");
  let op: Op | null = null; try { const p = JSON.parse(raw) as unknown; if (p && typeof p === "object" && !Array.isArray(p)) op = p as Op; } catch { /* edited as text */ }
  const k = String(op?.kind ?? "");
  const rawFields = upstream.flatMap((u) => u.fields.map((f) => ({ ...f, from: u.label })));
  // A list coming in: every block but « Prendre un champ » works item by item, so paths are shown relative to one item (/client, not /0/client).
  const itemMode = upstream.length === 1 && k !== "select" && rawFields.some((f) => f.path === "" && f.type === "liste");
  const fields = itemMode ? rawFields.filter((f) => f.path.startsWith("/0/")).map((f) => ({ ...f, path: f.path.slice(2) })) : rawFields;
  const joinSources = Array.isArray(op?.sources) ? op.sources.filter((j):j is JoinSource=>!!j&&typeof j==="object"&&typeof j.nodeId==="string"&&typeof j.path==="string"&&typeof j.as==="string") : [];
  const joinSamples = upstream as (UpstreamFields[number] & {nodeId?:string;joinSample?:unknown})[];
  const completeJoinSample = k === "join" && joinSources.length >= 2 && joinSources.length===joinInputs.length && joinSources.every(j=>joinSamples.some(u=>u.nodeId===j.nodeId && !u.partial && u.joinSample!==undefined));
  const sample = k === "join" ? completeJoinSample ? Object.fromEntries(joinSources.map(j=>[j.nodeId,joinSamples.find(u=>u.nodeId===j.nodeId)!.joinSample])) : undefined : upstream.find((u) => u.value !== undefined)?.value;
  const hasSample = k === "join" ? completeJoinSample : upstream.some((u) => u.value !== undefined);
  const partial = upstream.some((u) => u.partial);
  const set = (patch: Op, keepDraft?: string) => { if (!op) return; setDrafts((d) => { const n = { ...d }; for (const key of Object.keys(patch)) if (key !== keepDraft) delete n[key]; return n; }); const next = { ...op, ...patch }; for (const key of Object.keys(next)) if (next[key] === undefined || (next[key] === "" && key !== "path")) delete next[key]; setRaw(JSON.stringify(next, null, 2)); setNotice(""); };
  const setTest = (patch: Op) => set({ test: { ...((op?.test as Op) ?? {}), ...patch } });

  // Live preview is scoped to the current operation and sample. Reject every older
  // response, including when there is no replacement request (cleared/stale sample).
  const seq = useRef(0);
  const sampleKey = hasSample ? JSON.stringify(sample) : undefined;
  const signature = JSON.stringify([accountId,kind,raw,sampleKey,active]);
  const canPreview = active && kind === "action" && !!op && sampleKey !== undefined && kinds.includes(k);
  const preview: Preview = previewState.signature === signature ? previewState : { state: canPreview ? "wait" : "idle" };
  useEffect(() => {
    const mine = ++seq.current;
    if (!active || kind !== "action" || !op || sampleKey === undefined || !kinds.includes(k)) { setPreview({ signature, state: "idle" }); return; }
    const controller = new AbortController();
    setPreview({ signature, state: "wait" });
    const timer = setTimeout(() => {
      api<{ ok: boolean; value?: unknown; error?: string }>("POST", "/workflow-ops/preview", { sample: JSON.parse(sampleKey), operation: op }, controller.signal, accountId)
        .then((r) => { if (!controller.signal.aborted && mine === seq.current) setPreview(r.ok ? { signature, state: "ok", value: r.value } : { signature, state: "err", message: r.error }); })
        .catch(() => { if (!controller.signal.aborted && mine === seq.current) setPreview({ signature, state: "err", message: t("workflow.data.previewUnavailable") }); });
    }, 350);
    return () => { controller.abort(); clearTimeout(timer); };
    // raw and sampleKey are serialized inputs, so identity changes alone do not trigger requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, sampleKey, kind, accountId, active]);

  function insert(path: string) {
    if (!op || !focus) { void navigator.clipboard?.writeText(path).catch(() => {}); setNotice(t("workflow.data.pathCopied", { path: path || t("workflow.data.all") })); return; }
    const { key, mode } = focus;
    if (mode === "path") { if (key === "test.path") setTest({ path }); else set({ [key]: path }); return; }
    if (mode === "template") { set({ template: String(op.template ?? "") + `{{${path}}}` }); return; }
    const cur = key === "aggregates" ? aggLines(op.aggregates) : toLines(op[key]);
    const line = key === "aggregates" ? `${lastName(path)}=sum:${path}` : `${lastName(path)}=${path}`;
    const next = (cur ? cur + "\n" : "") + line;
    set({ [key]: key === "aggregates" ? fromAgg(next) : fromLines(next) });
  }
  function apply() {
    setError(""); setNotice("");
    try {
      if (raw.length > 32000) throw Error(t("workflow.data.jsonTooBig"));
      const parsed: unknown = JSON.parse(raw);
      if(k === "join" && (joinSources.length<2 || joinSources.length>10 || joinSources.length!==(op?.sources as unknown[])?.length || joinSources.length!==joinInputs.length || joinSources.some(j=>!joinInputs.some(i=>i.nodeId===j.nodeId)||!j.path?.startsWith("/")||!(/^[A-Za-z_][A-Za-z0-9_-]{0,79}$/).test(j.as)||["key","__proto__","prototype","constructor"].includes(j.as)) || new Set(joinSources.map(j=>j.nodeId)).size!==joinSources.length || new Set(joinSources.map(j=>j.as)).size!==joinSources.length)) throw Error(t("workflow.data.joinConfig"));
      if (kind === "action" && (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !kinds.includes(String((parsed as Record<string, unknown>).kind)))) throw Error(t("workflow.data.unknownOp"));
      onApply(kind === "trigger" ? { input: parsed } : { operation: parsed });
      setNotice(t("workflow.common.applied"));
    } catch (e) { setError(e instanceof Error ? e.message : t("workflow.data.jsonInvalid")); }
  }
  const field = (label: string, key: string, hint = "/" + t("workflow.ph.fieldName")) => <label className="wf-ndv-field">{label}<input className="input wf-mono" list={id} placeholder={hint} value={String(op?.[key] ?? "")} onFocus={() => setFocus({ key, mode: "path" })} onChange={(e) => set({ [key]: e.target.value })}/></label>;
  const tlines = (label: string, hint: string, rows = 5) => <label className="wf-ndv-field">{label}<textarea className="input wf-mono" rows={rows} placeholder={hint} value={drafts.transform ?? toTransformLines(op?.fields)} onFocus={() => setFocus({ key: "transform", mode: "lines" })} onChange={(e) => { setDrafts((d) => ({ ...d, transform: e.target.value })); set({ fields: fromTransformLines(e.target.value) }, "transform"); }}/></label>;
  const lines = (label: string, key: string, hint: string, rows = 3) => <label className="wf-ndv-field">{label}<textarea className="input wf-mono" rows={rows} placeholder={hint} value={drafts[key] ?? toLines(op?.[key])} onFocus={() => setFocus({ key, mode: "lines" })} onChange={(e) => { setDrafts((d) => ({ ...d, [key]: e.target.value })); set({ [key]: fromLines(e.target.value) }, key); }}/></label>;
  const test = (op?.test && typeof op.test === "object" ? op.test : {}) as Op;
  const head = KINDS.find((x) => x[0] === k);
  const fieldPh = "/" + t("workflow.ph.fieldName");

  if (kind === "trigger") {
    return <fieldset className="wf-ndv wf-ndv-simple" disabled={disabled}>
      <legend>{t("workflow.data.initial")}</legend>
      <label className="wf-ndv-field">{t("workflow.data.inputValue")}<textarea className="input wf-mono" rows={5} maxLength={32000} value={raw} onChange={(e) => { setRaw(e.target.value); setNotice(""); }}/></label>
      <div className="wf-ndv-foot"><button type="button" className="btn btn-small" onClick={apply}>{t("workflow.data.apply")}</button>{notice && <span role="status">{notice}</span>}{error && <span role="alert">{error}</span>}</div>
    </fieldset>;
  }
  return <fieldset className="wf-ndv" disabled={disabled}>
    <legend className="wf-ndv-legend">{t("workflow.block.data")}</legend>
    <datalist id={id}>{fields.map((f, i) => <option key={i} value={f.path}>{f.from} · {typeKey(f.type) ? t(typeKey(f.type)!) : f.type} · {f.sample}</option>)}</datalist>
    <div className="wf-ndv-head">
      <span className="wf-ndv-glyph" aria-hidden="true">{head?.[2] ?? "?"}</span>
      <label className="wf-ndv-op"><span>{t("workflow.data.operation")}</span>
        <select className="input" value={k} onChange={(e) => { const nk = e.target.value; const carry = nk === "join" ? {sources:joinInputs.map((j,i)=>({nodeId:j.nodeId,path:"/id",as:"source"+(i+1)})),mode:"strict"} : op?.path !== undefined && ["select", "split", "sort", "unique"].includes(nk) ? { path: op.path } : nk === "select" ? { path: "" } : {}; setDrafts({}); setRaw(JSON.stringify({ kind: nk, ...carry }, null, 2)); setNotice(""); }}>{KINDS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select>
      </label>
      <span className="wf-ndv-pill" data-state={preview.state}>{preview.state === "ok" ? t("workflow.data.previewOk") : preview.state === "wait" ? t("workflow.data.previewWait") : preview.state === "err" ? t("workflow.data.previewErr") : hasSample ? "—" : t("workflow.data.noSample")}</span>
    </div>
    <div className="wf-ndv-body">
      <section className="wf-ndv-pane" aria-label={t("workflow.data.input")}>
        <h5>{t("workflow.data.input")} <em>{upstream.map((u) => u.label).join(", ") || t("workflow.data.noData")}</em></h5>
        {partial && <p className="wf-ndv-warn" role="status">{t("workflow.data.partial")}</p>}
        {itemMode && <p className="wf-ndv-hint">{t("workflow.data.itemMode")}</p>}
        {fields.length ? <>
          <div className="wf-ndv-tabs" role="tablist"><button type="button" role="tab" aria-selected={inTab === "schema"} onClick={() => setInTab("schema")}>{t("workflow.data.fields")}</button><button type="button" role="tab" aria-selected={inTab === "json"} onClick={() => setInTab("json")} disabled={!hasSample}>JSON</button></div>
          {inTab === "schema" || !hasSample
            ? <ul className="wf-ndv-fields">{fields.map((f, i) => <li key={i}><button type="button" className="wf-field" title={focus ? t("workflow.data.insert") : t("workflow.data.copyPath")} onClick={() => insert(f.path)}><span className="wf-type" data-type={f.type} aria-label={typeKey(f.type) ? t(typeKey(f.type)!) : f.type}>{GLYPH[f.type] ?? "·"}</span><code>{f.path || t("workflow.data.all")}</code><small>{upstream.length>1 ? f.from + " · " : ""}{f.sample}</small></button></li>)}</ul>
            : <pre className="wf-ndv-json" tabIndex={0}>{JSON.stringify(firstItem(sample) !== undefined && Array.isArray(sample) ? sample.slice(0, 3) : sample, null, 2)}</pre>}
          <p className="wf-ndv-hint">{t("workflow.data.clickField")}</p>
        </> : <p className="wf-ndv-empty">{t("workflow.data.runOnce")}</p>}
      </section>
      <section className="wf-ndv-pane wf-ndv-params" aria-label={t("workflow.data.params")}>
        <h5>{t("workflow.data.params")}</h5>
        {!op && <p role="alert" className="wf-ndv-warn">{t("workflow.data.jsonBroken")}</p>}
        {op && <>
          {(k === "select" || k === "split" || k === "sort" || k === "unique") && field(t(k === "split" ? "workflow.data.splitList" : k === "unique" ? "workflow.data.uniqueField" : "workflow.data.field"), "path", k === "select" ? t("workflow.data.selectPh") : fieldPh)}
          {k === "sort" && <label className="wf-ndv-field">{t("workflow.data.order")}<select className="input" value={String(op.order ?? "asc")} onChange={(e) => set({ order: e.target.value })}><option value="asc">{t("workflow.data.asc")}</option><option value="desc">{t("workflow.data.desc")}</option></select></label>}
          {k === "limit" && <><label className="wf-ndv-field">{t("workflow.data.count")}<input className="input" type="number" min={1} max={1000} value={Number(op.count ?? 1)} onChange={(e) => set({ count: Math.min(1000, Math.max(1, Math.floor(Number(e.target.value)) || 1)) })}/></label><label className="wf-ndv-field">{t("workflow.data.keep")}<select className="input" value={String(op.from ?? "start")} onChange={(e) => set({ from: e.target.value })}><option value="start">{t("workflow.data.first")}</option><option value="end">{t("workflow.data.last")}</option></select></label></>}
          {k === "split" && lines(t("workflow.data.splitKeep"), "keep", "commande=/id")}
          {k === "map" && lines(t("workflow.data.mapFields"), "fields", "client=/client\ntotal=/total", 4)}
          {k === "set" && <>{lines(t("workflow.data.setFields"), "fields", "nom=/client")}{lines(t("workflow.data.constants"), "constants", "source=boutique", 2)}<label className="wf-ndv-check"><input type="checkbox" checked={op.keep !== false} onChange={(e) => set({ keep: e.target.checked ? undefined : false })}/> {t("workflow.data.keepOthers")}</label></>}
          {k === "transform" && <>{tlines(t("workflow.data.computed"), "maj=upper:/nom\nttc=mul:/prix:1.2\njour=date:/date:fr\nfiche=concat:Client |/nom", 5)}<p className="wf-ndv-hint">{t("workflow.data.transformHint")}</p><label className="wf-ndv-check"><input type="checkbox" checked={op.keep !== false} onChange={(e) => set({ keep: e.target.checked ? undefined : false })}/> {t("workflow.data.keepOthers")}</label></>}
          {k === "summarize" && <>{field(t("workflow.data.groupBy"), "groupBy", "/pays")}<label className="wf-ndv-field">{t("workflow.data.aggregates")}<textarea className="input wf-mono" rows={3} placeholder={"commandes=count\ntotal=sum:/total"} value={drafts.aggregates ?? aggLines(op.aggregates)} onFocus={() => setFocus({ key: "aggregates", mode: "lines" })} onChange={(e) => { setDrafts((d) => ({ ...d, aggregates: e.target.value })); set({ aggregates: fromAgg(e.target.value) }, "aggregates"); }}/></label></>}
          {k === "format" && <><label className="wf-ndv-field">{t("workflow.data.layout")}<select className="input" value={String(op.mode ?? "table")} onChange={(e) => set({ mode: e.target.value })}><option value="table">{t("workflow.data.table")}</option><option value="list">{t("workflow.data.list")}</option><option value="text">{t("workflow.data.textTemplate")}</option></select></label>
            {(op.mode ?? "table") === "table" && lines(t("workflow.data.columns"), "columns", "Client=/client\nTotal=/total", 3)}
            {op.mode === "text" && <label className="wf-ndv-field">{t("workflow.data.template")} ({"{{" + fieldPh + "}}"})<textarea className="input wf-mono" rows={2} value={String(op.template ?? "")} onFocus={() => setFocus({ key: "template", mode: "template" })} onChange={(e) => set({ template: e.target.value })}/></label>}</>}
          {k === "filter" && <><label className="wf-ndv-field">{t("workflow.data.keepIf")}<input className="input wf-mono" list={id} placeholder={fieldPh} value={String(test.path ?? "")} onFocus={() => setFocus({ key: "test.path", mode: "path" })} onChange={(e) => setTest({ path: e.target.value })}/></label>
            <label className="wf-ndv-field">{t("workflow.data.is")}<select className="input" value={String(test.op ?? "eq")} onChange={(e) => setTest({ op: e.target.value })}><option value="eq">{t("workflow.data.eq")}</option><option value="ne">{t("workflow.data.ne")}</option><option value="gt">{t("workflow.data.gt")}</option><option value="gte">{t("workflow.data.gte")}</option><option value="lt">{t("workflow.data.lt")}</option><option value="lte">{t("workflow.data.lte")}</option><option value="exists">{t("workflow.data.present")}</option></select></label>
            {test.op !== "exists" && <><label className="wf-ndv-check"><input type="checkbox" checked={forceText} onChange={(e) => { setForceText(e.target.checked); const v = String(test.value ?? ""); setTest({ value: e.target.checked ? v : canonical(v) }); }}/> {t("workflow.data.asText")}</label><label className="wf-ndv-field">{t("workflow.data.value")}<input className="input" value={String(test.value ?? "")} onChange={(e) => { const v = e.target.value; setTest({ value: forceText ? v : canonical(v) }); }}/></label></>}</>}
          {k === "join" && <>
            <p className="wf-ndv-hint">{t("workflow.data.joinHint")}</p>
            <label className="wf-ndv-field">{t("workflow.data.joinMode")}<select className="input" value={String(op.mode??"strict")} onChange={e=>set({mode:e.target.value})}><option value="strict">{t("workflow.data.joinStrict")}</option><option value="inner">{t("workflow.data.joinInner")}</option></select></label>
            {joinInputs.length<2 && <p className="wf-ndv-warn">{t("workflow.data.joinConfig")}</p>}
            {joinInputs.map((j,i)=>{const entry=joinSources.find(x=>x.nodeId===j.nodeId)??{nodeId:j.nodeId,path:"/id",as:"source"+(i+1)};const edit=(patch:Partial<JoinSource>)=>set({sources:joinInputs.map((p,n)=>p.nodeId===j.nodeId?{...entry,...patch}:joinSources.find(x=>x.nodeId===p.nodeId)??{nodeId:p.nodeId,path:"/id",as:"source"+(n+1)})});return <div key={j.nodeId}><strong>{j.label}</strong><label className="wf-ndv-field">{t("workflow.data.joinKey")}<input className="input wf-mono" value={entry.path} onChange={e=>edit({path:e.target.value})}/></label><label className="wf-ndv-field">{t("workflow.data.joinAlias")}<input className="input" value={entry.as} onChange={e=>edit({as:e.target.value})}/></label></div>;})}
          </>}
          {(k === "merge" || k === "condition") && <p className="wf-ndv-hint">{t("workflow.data.advancedOnly")}</p>}
        </>}
        <details className="wf-ndv-adv" open={!op}><summary>{t("workflow.data.advanced")}</summary>
          <textarea className="input wf-mono" aria-label={t("workflow.data.opJson")} rows={5} maxLength={32000} value={raw} onChange={(e) => { setRaw(e.target.value); setNotice(""); }}/>
        </details>
        <p className="wf-ndv-hint">{t("workflow.data.stepRef", { ref: "{{@" + t("workflow.ph.stepName") + "/" + t("workflow.ph.path") + "}}" })}</p>
      </section>
      <section className="wf-ndv-pane wf-ndv-out" aria-label={t("workflow.data.output")} data-state={preview.state}>
        <h5>{t("workflow.data.output")} <em>{t("workflow.data.live")}</em></h5>
        {preview.state === "idle" && <p className="wf-ndv-empty">{t(hasSample ? "workflow.data.pickOp" : "workflow.data.previewFrom")}</p>}
        {preview.state === "err" && <p className="wf-ndv-warn" role="status">{preview.message}</p>}
        {(preview.state === "ok" || (preview.state === "wait" && preview.value !== undefined)) && <>
          <div className="wf-ndv-tabs" role="tablist"><button type="button" role="tab" aria-selected={outTab === "view"} onClick={() => setOutTab("view")}>{t("workflow.data.readable")}</button><button type="button" role="tab" aria-selected={outTab === "json"} onClick={() => setOutTab("json")}>JSON</button></div>
          {outTab === "view" ? <WorkflowReadableResult result={JSON.stringify(preview.value)}/> : <pre className="wf-ndv-json" tabIndex={0}>{JSON.stringify(preview.value, null, 2)}</pre>}
          {Array.isArray(preview.value) && <p className="wf-ndv-hint">{t("workflow.data.items", { n: preview.value.length })}</p>}
        </>}
      </section>
    </div>
    <div className="wf-ndv-foot"><button type="button" className="btn btn-small" onClick={apply}>{t("workflow.data.apply")}</button>{notice && <span role="status">{notice}</span>}{error && <span role="alert">{error}</span>}<span className="wf-ndv-hint">{t("workflow.data.footer")}</span></div>
  </fieldset>;
}
