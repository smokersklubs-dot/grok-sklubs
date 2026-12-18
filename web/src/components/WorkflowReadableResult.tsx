/** A run result in a form people read: markdown table text → table, list of flat objects → table, anything else → key/value list or text. Display only; the stored result is untouched. */
import { useT } from "../i18n";
type J = null | boolean | number | string | J[] | { [k: string]: J };
const show = (v: J | undefined) => v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v);
const flat = (v: J): v is { [k: string]: J } => !!v && typeof v === "object" && !Array.isArray(v);
function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  const t = useT();
  return <div className="wf-table-wrap" tabIndex={0} role="region" aria-label={t("workflow.result.tableAria")}><table className="wf-table"><thead><tr>{head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{head.map((_, c) => <td key={c}>{r[c] ?? ""}</td>)}</tr>)}</tbody></table></div>;
}
const cells = (line: string) => line.replace(/^\|\s?/, "").replace(/\s?\|$/, "").split(/(?<!\\)\s\|\s/).map((c) => c.replace(/\\\|/g, "|"));
export function WorkflowReadableResult({ result, limited }: { result: string; limited?: boolean }) {
  const t = useT();
  const note = limited ? <p className="wf-http-note">{t("workflow.result.limited")}</p> : null;
  return <>{<Body result={result}/>}{note}</>;
}
function Body({ result }: { result: string }) {
  const t = useT();
  let v: J;
  try { v = JSON.parse(result) as J; } catch { return <><p className="wf-http-note">{t("workflow.result.truncated")}</p><pre>{result}</pre></>; }
  if (typeof v === "string" && /^\|.*\|\n\| ---/.test(v)) {
    const lines = v.split("\n");
    return <Table head={cells(lines[0]!)} rows={lines.slice(2).map(cells)}/>;
  }
  if (Array.isArray(v) && v.length && v.length <= 200 && v.every(flat)) {
    const keys = [...new Set(v.flatMap((o) => Object.keys(o as object)))].slice(0, 12);
    return <Table head={keys} rows={(v as { [k: string]: J }[]).map((o) => keys.map((k) => show(o[k])))}/>;
  }
  if (flat(v) && Object.keys(v).length <= 40) return <dl className="wf-kv">{Object.entries(v).map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{show(x)}</dd></div>)}</dl>;
  if (typeof v === "string") return <pre>{v}</pre>;
  return <pre>{JSON.stringify(v, null, 2)}</pre>;
}
