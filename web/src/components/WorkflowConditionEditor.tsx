import { useId, useState } from "react";
import { t as tr, useT, type t as T } from "../i18n";
type Target = { id: string; label: string };
type Props = { config?: Record<string, unknown>; targets: Target[]; disabled: boolean; onApply: (config: Record<string, unknown>) => void; fields?: { path: string; type: string; sample: string }[] };
type Row = { path: string; op: string; value: string; text: boolean; ci: boolean };
const OPS = [["eq", "workflow.cond.eq", "scalar"], ["ne", "workflow.cond.ne", "scalar"], ["gt", "workflow.cond.gt", "scalar"], ["gte", "workflow.cond.gte", "scalar"], ["lt", "workflow.cond.lt", "scalar"], ["lte", "workflow.cond.lte", "scalar"], ["contains", "workflow.cond.contains", "text"], ["startsWith", "workflow.cond.startsWith", "text"], ["endsWith", "workflow.cond.endsWith", "text"], ["in", "workflow.cond.in", "list"], ["empty", "workflow.cond.empty", "none"], ["notEmpty", "workflow.cond.notEmpty", "none"], ["exists", "workflow.cond.exists", "none"], ["notExists", "workflow.cond.notExists", "none"]] as const satisfies readonly (readonly [string, string, "none" | "scalar" | "text" | "list"])[];
const rec = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
/** A typed value only when the text is exactly that number or yes/no: "01234" stays text. */
const canonical = (t: string): string | number | boolean => t === "true" ? true : t === "false" ? false : t.trim() !== "" && String(Number(t)) === t ? Number(t) : t;
const kindOf = (op: string): "none" | "scalar" | "text" | "list" => OPS.find((o) => o[0] === op)?.[2] ?? "scalar";
function toRow(t: Record<string, unknown>): Row {
  const v = t.value;
  const text = typeof v === "string" && canonical(v) !== v;
  return { path: typeof t.path === "string" ? t.path : "", op: typeof t.op === "string" ? t.op : "eq", value: Array.isArray(v) ? v.join(", ") : v === undefined || v === null ? "" : String(v), text, ci: t.ignoreCase === true };
}
function fromRow(r: Row): Record<string, unknown> {
  const k = kindOf(r.op);
  if (r.path !== "" && !r.path.startsWith("/")) throw Error(tr("workflow.cond.pathSlash"));
  if (k === "none") return { path: r.path, op: r.op };
  if (k === "text") { if (!r.value) throw Error(tr("workflow.cond.needText")); return { path: r.path, op: r.op, value: r.value, ...(r.ci ? { ignoreCase: true } : {}) }; }
  if (k === "list") { const list = r.value.split(",").map((s) => s.trim()).filter(Boolean).map((s) => r.text ? s : canonical(s)); if (!list.length || list.length > 50) throw Error(tr("workflow.cond.needList")); return { path: r.path, op: r.op, value: list }; }
  if (r.value === "") throw Error(tr("workflow.cond.needValue"));
  const v = r.text ? r.value : canonical(r.value);
  if (["gt", "gte", "lt", "lte"].includes(r.op) && typeof v !== "number") throw Error(tr("workflow.cond.needNumber"));
  return { path: r.path, op: r.op, value: v };
}
const emptyRow = (): Row => ({ path: "", op: "eq", value: "", text: false, ci: false });
function rowsOf(test: unknown): { mode: "all" | "any"; rows: Row[] } {
  const t = rec(test);
  if (Array.isArray(t.all)) return { mode: "all", rows: t.all.map((x) => toRow(rec(x))) };
  if (Array.isArray(t.any)) return { mode: "any", rows: t.any.map((x) => toRow(rec(x))) };
  return { mode: "all", rows: [toRow(t)] };
}
function testOf(mode: "all" | "any", rows: Row[]): Record<string, unknown> {
  const list = rows.map(fromRow);
  return list.length === 1 ? list[0]! : { [mode]: list };
}

function Tests({ listId, state, onChange, t }: { listId: string; state: { mode: "all" | "any"; rows: Row[] }; onChange: (s: { mode: "all" | "any"; rows: Row[] }) => void; t: typeof T }) {
  const set = (i: number, patch: Partial<Row>) => onChange({ ...state, rows: state.rows.map((r, j) => j === i ? { ...r, ...patch } : r) });
  return <div className="wf-cond-tests">
    {state.rows.map((r, i) => <div className="wf-cond-row" key={i}>
      {i > 0 && <span className="wf-cond-join">{t(state.mode === "all" ? "workflow.cond.and" : "workflow.cond.or")}</span>}
      <input className="input wf-mono" list={listId} aria-label={t("workflow.cond.fieldAria", { n: i + 1 })} placeholder={"/" + t("workflow.ph.fieldName")} value={r.path} onChange={(e) => set(i, { path: e.target.value })}/>
      <select className="input" aria-label={t("workflow.cond.opAria", { n: i + 1 })} value={r.op} onChange={(e) => set(i, { op: e.target.value })}>{OPS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select>
      {kindOf(r.op) !== "none" && <input className="input" aria-label={t("workflow.cond.valueAria", { n: i + 1 })} placeholder={kindOf(r.op) === "list" ? "FR, BE, LU" : t("workflow.ph.value")} value={r.value} onChange={(e) => set(i, { value: e.target.value })}/>}
      {(kindOf(r.op) === "scalar" || kindOf(r.op) === "list") && r.op !== "gt" && r.op !== "gte" && r.op !== "lt" && r.op !== "lte" && <label className="wf-ndv-check"><input type="checkbox" checked={r.text} onChange={(e) => set(i, { text: e.target.checked })}/> {t("workflow.cond.asText")}</label>}
      {kindOf(r.op) === "text" && <label className="wf-ndv-check"><input type="checkbox" checked={r.ci} onChange={(e) => set(i, { ci: e.target.checked })}/> {t("workflow.cond.ignoreCase")}</label>}
      {state.rows.length > 1 && <button type="button" className="btn btn-small" aria-label={t("workflow.cond.removeAria", { n: i + 1 })} onClick={() => onChange({ ...state, rows: state.rows.filter((_, j) => j !== i) })}>{t("workflow.common.remove")}</button>}
    </div>)}
    <div className="wf-cond-actions">
      {state.rows.length < 10 && <button type="button" className="btn btn-small" onClick={() => onChange({ ...state, rows: [...state.rows, emptyRow()] })}>+ {t("workflow.cond.addTest")}</button>}
      {state.rows.length > 1 && <label className="wf-ndv-op"><span>{t("workflow.cond.combine")}</span><select className="input" value={state.mode} onChange={(e) => onChange({ ...state, mode: e.target.value as "all" | "any" })}><option value="all">{t("workflow.cond.allTrue")}</option><option value="any">{t("workflow.cond.anyTrue")}</option></select></label>}
    </div>
  </div>;
}

export function WorkflowConditionEditor({ config, targets, disabled, onApply, fields = [] }: Props) {
  const t = useT();
  const listId = "wf-cond-" + useId().replace(/:/g, "");
  const hasCases = Array.isArray(config?.cases);
  const [kind, setKind] = useState<"two" | "many">(hasCases ? "many" : "two");
  const [single, setSingle] = useState(() => rowsOf(config?.test ?? { path: "", op: "eq" }));
  const branches = rec(config?.branches);
  const [yes, setYes] = useState(typeof branches.yes === "string" ? branches.yes : "");
  const [no, setNo] = useState(typeof branches.no === "string" ? branches.no : "");
  const [cases, setCases] = useState<{ state: { mode: "all" | "any"; rows: Row[] }; target: string }[]>(() => hasCases ? (config!.cases as Record<string, unknown>[]).map((c) => ({ state: rowsOf(c.test), target: String(c.target ?? "") })) : [{ state: { mode: "all", rows: [emptyRow()] }, target: "" }]);
  const [fallback, setFallback] = useState(typeof config?.default === "string" ? config.default : "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const touch = () => setNotice("");
  function apply() {
    setError(""); setNotice("");
    try {
      if (kind === "two") {
        if ((yes || no) && (targets.length !== 2 || yes === no || !targets.some((x) => x.id === yes) || !targets.some((x) => x.id === no))) throw Error(t("workflow.cond.twoOutputs"));
        onApply({ test: testOf(single.mode, single.rows), ...(yes && no ? { branches: { yes, no } } : {}) });
      } else {
        const used = cases.map((c) => c.target);
        if (cases.some((c) => !c.target) || new Set(used).size !== used.length) throw Error(t("workflow.cond.distinctCases"));
        if (fallback && used.includes(fallback)) throw Error(t("workflow.cond.distinctFallback"));
        onApply({ cases: cases.map((c) => ({ test: testOf(c.state.mode, c.state.rows), target: c.target })), ...(fallback ? { default: fallback } : {}) });
      }
      setNotice(t("workflow.common.applied"));
    } catch (e) { setError(e instanceof Error ? e.message : t("workflow.cond.invalid")); }
  }
  const pick = (value: string, set: (v: string) => void, label: string, none = t("workflow.cond.chooseOutput")) => <label className="wf-ndv-field">{label}<select className="input" value={value} onChange={(e) => { set(e.target.value); touch(); }}><option value="">{none}</option>{targets.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>;
  return <fieldset className="wf-ndv wf-ndv-simple wf-cond" disabled={disabled}>
    <legend>{t("workflow.kind.condition")}</legend>
    <datalist id={listId}>{fields.map((f, i) => <option key={i} value={f.path}>{f.type} · {f.sample}</option>)}</datalist>
    <div className="wf-ndv-tabs" role="tablist" aria-label={t("workflow.cond.typeAria")}>
      <button type="button" role="tab" aria-selected={kind === "two"} onClick={() => { setKind("two"); touch(); }}>{t("workflow.cond.two")}</button>
      <button type="button" role="tab" aria-selected={kind === "many"} onClick={() => { setKind("many"); touch(); }}>{t("workflow.cond.many")}</button>
    </div>
    {kind === "two" ? <>
      <Tests t={t} listId={listId} state={single} onChange={(s) => { setSingle(s); touch(); }}/>
      <div className="wf-cond-targets">{pick(yes, setYes, t("workflow.cond.ifTrue"), t("workflow.cond.noBranch"))}{pick(no, setNo, t("workflow.cond.ifFalse"), t("workflow.cond.noBranch"))}</div>
      <p className="wf-ndv-hint">{t("workflow.cond.twoHint")}</p>
    </> : <>
      {cases.map((c, i) => <div className="wf-cond-case" key={i}>
        <h5>{t("workflow.cond.case", { n: i + 1 })} <small>{t("workflow.cond.firstWins")}</small></h5>
        <Tests t={t} listId={listId} state={c.state} onChange={(s) => { setCases(cases.map((x, j) => j === i ? { ...x, state: s } : x)); touch(); }}/>
        {pick(c.target, (v) => setCases(cases.map((x, j) => j === i ? { ...x, target: v } : x)), t("workflow.cond.then"))}
        {cases.length > 1 && <button type="button" className="btn btn-small" onClick={() => { setCases(cases.filter((_, j) => j !== i)); touch(); }}>{t("workflow.cond.removeCase", { n: i + 1 })}</button>}
      </div>)}
      {cases.length < 10 && cases.length < targets.length && <button type="button" className="btn btn-small" onClick={() => { setCases([...cases, { state: { mode: "all", rows: [emptyRow()] }, target: "" }]); touch(); }}>+ {t("workflow.cond.addCase")}</button>}
      {pick(fallback, setFallback, t("workflow.cond.otherwise"), t("workflow.cond.nothing"))}
      <p className="wf-ndv-hint">{t("workflow.cond.manyHint")} {t("workflow.cond.outputs", { n: targets.length })}</p>
    </>}
    <div className="wf-ndv-foot"><button type="button" className="btn btn-small" onClick={apply}>{t("workflow.cond.apply")}</button>{notice && <span role="status">{notice}</span>}{error && <span role="alert">{error}</span>}<span className="wf-ndv-hint">{t("workflow.cond.footer")}</span></div>
  </fieldset>;
}
