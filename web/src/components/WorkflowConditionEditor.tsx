import { useId, useState } from "react";
type Target = { id: string; label: string };
type Props = { config?: Record<string, unknown>; targets: Target[]; disabled: boolean; onApply: (config: Record<string, unknown>) => void; fields?: { path: string; type: string; sample: string }[] };
type Row = { path: string; op: string; value: string; text: boolean; ci: boolean };
const OPS: [string, string, "none" | "scalar" | "text" | "list"][] = [["eq", "est égal à", "scalar"], ["ne", "est différent de", "scalar"], ["gt", "est supérieur à", "scalar"], ["gte", "est supérieur ou égal à", "scalar"], ["lt", "est inférieur à", "scalar"], ["lte", "est inférieur ou égal à", "scalar"], ["contains", "contient", "text"], ["startsWith", "commence par", "text"], ["endsWith", "finit par", "text"], ["in", "fait partie de", "list"], ["empty", "est vide ou absent", "none"], ["notEmpty", "n’est pas vide", "none"], ["exists", "existe", "none"], ["notExists", "n’existe pas", "none"]];
const rec = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
/** A typed value only when the text is exactly that number or yes/no: "01234" stays text. */
const canonical = (t: string): string | number | boolean => t === "true" ? true : t === "false" ? false : t.trim() !== "" && String(Number(t)) === t ? Number(t) : t;
const kindOf = (op: string) => OPS.find((o) => o[0] === op)?.[2] ?? "scalar";
function toRow(t: Record<string, unknown>): Row {
  const v = t.value;
  const text = typeof v === "string" && canonical(v) !== v;
  return { path: typeof t.path === "string" ? t.path : "", op: typeof t.op === "string" ? t.op : "eq", value: Array.isArray(v) ? v.join(", ") : v === undefined || v === null ? "" : String(v), text, ci: t.ignoreCase === true };
}
function fromRow(r: Row): Record<string, unknown> {
  const k = kindOf(r.op);
  if (r.path !== "" && !r.path.startsWith("/")) throw Error("Un champ commence par « / » (ex. /total).");
  if (k === "none") return { path: r.path, op: r.op };
  if (k === "text") { if (!r.value) throw Error("Indique le texte à chercher."); return { path: r.path, op: r.op, value: r.value, ...(r.ci ? { ignoreCase: true } : {}) }; }
  if (k === "list") { const list = r.value.split(",").map((s) => s.trim()).filter(Boolean).map((s) => r.text ? s : canonical(s)); if (!list.length || list.length > 50) throw Error("Liste de 1 à 50 valeurs séparées par des virgules."); return { path: r.path, op: r.op, value: list }; }
  if (r.value === "") throw Error("Indique la valeur à comparer.");
  const v = r.text ? r.value : canonical(r.value);
  if (["gt", "gte", "lt", "lte"].includes(r.op) && typeof v !== "number") throw Error("Une comparaison « supérieur / inférieur » demande un nombre.");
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

function Tests({ listId, state, onChange }: { listId: string; state: { mode: "all" | "any"; rows: Row[] }; onChange: (s: { mode: "all" | "any"; rows: Row[] }) => void }) {
  const set = (i: number, patch: Partial<Row>) => onChange({ ...state, rows: state.rows.map((r, j) => j === i ? { ...r, ...patch } : r) });
  return <div className="wf-cond-tests">
    {state.rows.map((r, i) => <div className="wf-cond-row" key={i}>
      {i > 0 && <span className="wf-cond-join">{state.mode === "all" ? "ET" : "OU"}</span>}
      <input className="input wf-mono" list={listId} aria-label={`Champ du test ${i + 1}`} placeholder="/champ" value={r.path} onChange={(e) => set(i, { path: e.target.value })}/>
      <select className="input" aria-label={`Comparaison du test ${i + 1}`} value={r.op} onChange={(e) => set(i, { op: e.target.value })}>{OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      {kindOf(r.op) !== "none" && <input className="input" aria-label={`Valeur du test ${i + 1}`} placeholder={kindOf(r.op) === "list" ? "FR, BE, LU" : "valeur"} value={r.value} onChange={(e) => set(i, { value: e.target.value })}/>}
      {(kindOf(r.op) === "scalar" || kindOf(r.op) === "list") && r.op !== "gt" && r.op !== "gte" && r.op !== "lt" && r.op !== "lte" && <label className="wf-ndv-check"><input type="checkbox" checked={r.text} onChange={(e) => set(i, { text: e.target.checked })}/> texte</label>}
      {kindOf(r.op) === "text" && <label className="wf-ndv-check"><input type="checkbox" checked={r.ci} onChange={(e) => set(i, { ci: e.target.checked })}/> sans la casse</label>}
      {state.rows.length > 1 && <button type="button" className="btn btn-small" aria-label={`Retirer le test ${i + 1}`} onClick={() => onChange({ ...state, rows: state.rows.filter((_, j) => j !== i) })}>Retirer</button>}
    </div>)}
    <div className="wf-cond-actions">
      {state.rows.length < 10 && <button type="button" className="btn btn-small" onClick={() => onChange({ ...state, rows: [...state.rows, emptyRow()] })}>+ Ajouter un test</button>}
      {state.rows.length > 1 && <label className="wf-ndv-op"><span>Les tests se combinent</span><select className="input" value={state.mode} onChange={(e) => onChange({ ...state, mode: e.target.value as "all" | "any" })}><option value="all">tous vrais (ET)</option><option value="any">au moins un vrai (OU)</option></select></label>}
    </div>
  </div>;
}

export function WorkflowConditionEditor({ config, targets, disabled, onApply, fields = [] }: Props) {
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
        if ((yes || no) && (targets.length !== 2 || yes === no || !targets.some((t) => t.id === yes) || !targets.some((t) => t.id === no))) throw Error("Choisis deux sorties distinctes parmi les deux connexions existantes.");
        onApply({ test: testOf(single.mode, single.rows), ...(yes && no ? { branches: { yes, no } } : {}) });
      } else {
        const used = cases.map((c) => c.target);
        if (cases.some((c) => !c.target) || new Set(used).size !== used.length) throw Error("Chaque cas mène à une sortie différente.");
        if (fallback && used.includes(fallback)) throw Error("La sortie « sinon » doit être différente des cas.");
        onApply({ cases: cases.map((c) => ({ test: testOf(c.state.mode, c.state.rows), target: c.target })), ...(fallback ? { default: fallback } : {}) });
      }
      setNotice("Paramètres appliqués au brouillon. Enregistre le workflow.");
    } catch (e) { setError(e instanceof Error ? e.message : "Configuration invalide."); }
  }
  const pick = (value: string, set: (v: string) => void, label: string, none = "Choisir une sortie") => <label className="wf-ndv-field">{label}<select className="input" value={value} onChange={(e) => { set(e.target.value); touch(); }}><option value="">{none}</option>{targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>;
  return <fieldset className="wf-ndv wf-ndv-simple wf-cond" disabled={disabled}>
    <legend>Condition</legend>
    <datalist id={listId}>{fields.map((f, i) => <option key={i} value={f.path}>{f.type} · {f.sample}</option>)}</datalist>
    <div className="wf-ndv-tabs" role="tablist" aria-label="Type de condition">
      <button type="button" role="tab" aria-selected={kind === "two"} onClick={() => { setKind("two"); touch(); }}>Deux sorties · vrai / faux</button>
      <button type="button" role="tab" aria-selected={kind === "many"} onClick={() => { setKind("many"); touch(); }}>Plusieurs sorties · Switch</button>
    </div>
    {kind === "two" ? <>
      <Tests listId={listId} state={single} onChange={(s) => { setSingle(s); touch(); }}/>
      <div className="wf-cond-targets">{pick(yes, setYes, "Si vrai, aller vers", "Sans branche")}{pick(no, setNo, "Si faux, aller vers", "Sans branche")}</div>
      <p className="wf-ndv-hint">Sans sorties choisies, la condition renvoie vrai ou faux. Avec deux sorties, elle transmet les données à la branche retenue.</p>
    </> : <>
      {cases.map((c, i) => <div className="wf-cond-case" key={i}>
        <h5>Cas {i + 1} <small>(le premier cas vrai gagne)</small></h5>
        <Tests listId={listId} state={c.state} onChange={(s) => { setCases(cases.map((x, j) => j === i ? { ...x, state: s } : x)); touch(); }}/>
        {pick(c.target, (v) => setCases(cases.map((x, j) => j === i ? { ...x, target: v } : x)), "Alors aller vers")}
        {cases.length > 1 && <button type="button" className="btn btn-small" onClick={() => { setCases(cases.filter((_, j) => j !== i)); touch(); }}>Retirer le cas {i + 1}</button>}
      </div>)}
      {cases.length < 10 && cases.length < targets.length && <button type="button" className="btn btn-small" onClick={() => { setCases([...cases, { state: { mode: "all", rows: [emptyRow()] }, target: "" }]); touch(); }}>+ Ajouter un cas</button>}
      {pick(fallback, setFallback, "Sinon, aller vers", "Rien (le workflow s’arrête là)")}
      <p className="wf-ndv-hint">Relie d’abord le bloc à toutes ses sorties, puis associe chaque cas à une sortie. {targets.length} sortie(s) reliée(s).</p>
    </>}
    <div className="wf-ndv-foot"><button type="button" className="btn btn-small" onClick={apply}>Appliquer la condition</button>{notice && <span role="status">{notice}</span>}{error && <span role="alert">{error}</span>}<span className="wf-ndv-hint">Aucun appel externe, aucune expression régulière.</span></div>
  </fieldset>;
}
