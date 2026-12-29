import { useEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { operationLimit, previewSpec, publicBase, specLimit } from "../../../server/src/clientshared/openapi";

type Preview = ReturnType<typeof previewSpec>;
type Endpoint = Preview["endpoints"][number];
const idOf = (e: Endpoint) => e.method + " " + e.path;

export function OpenApiImport({ online }: { online: boolean }) {
  const account = useStore(s => s.user?.id ?? null);
  return online && account ? <ImportPanel key={account} account={account} /> : null;
}

function ImportPanel({ account }: { account: string }) {
  const t = useT();
  const bots = useStore(s => s.bots);
  const agents = Object.values(bots).filter(b => b.kind === "agent" && !b.disabledTools?.includes("apps"));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [botId, setBotId] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [allowWrites, setAllowWrites] = useState(false);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const epoch = useRef(0);
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => { epoch.current++; inFlight.current?.abort(); inFlight.current = null; }, []);
  const currentAccount = () => useStore.getState().user?.id === account;
  async function read(file?: File) {
    const version = ++epoch.current;
    setPreview(null); setName(""); setBaseUrl(""); setSelection([]); setAllowWrites(false); setPage(0); setError(null); setResult(null);
    if (!file) { setReading(false); return; }
    setReading(true);
    try {
      if (file.size > specLimit) throw new Error("size");
      const source = previewSpec(await file.text());
      if (version !== epoch.current || !currentAccount()) return;
      const endpoints = [...new Map(source.endpoints.map(e => [idOf(e), e])).values()];
      setPreview({ ...source, endpoints });
      setName(source.name); setBaseUrl(source.baseUrl);
    } catch { if (version === epoch.current && currentAccount()) setError(t("apps.openapi.invalid")); }
    finally { if (version === epoch.current && currentAccount()) setReading(false); }
  }
  const picked = preview?.endpoints.filter(e => selection.includes(idOf(e))) ?? [];
  const writes = picked.some(e => e.method !== "GET");
  const valid = !!preview && !reading && agents.some(b => b.id === botId) &&
    /^[\p{L}\p{N} ._()-]{1,60}$/u.test(name.trim()) && publicBase(baseUrl.trim()) &&
    picked.length > 0 && picked.length <= operationLimit && (!writes || allowWrites);
  function toggle(e: Endpoint) {
    setError(null); setResult(null); setAllowWrites(false);
    const id = idOf(e);
    setSelection(previous => previous.includes(id) ? previous.filter(x => x !== id) :
      previous.length < operationLimit ? [...previous, id] : previous);
  }
  async function submit() {
    if (!valid || busy || !currentAccount()) return;
    const controller = new AbortController();
    inFlight.current = controller; setBusy(true); setError(null); setResult(null);
    const current = () => inFlight.current === controller && !controller.signal.aborted && currentAccount();
    try {
      const r = await api<{ id: string; status: string }>("POST", "/connectors/openapi",
        { botId, name: name.trim(), baseUrl: baseUrl.trim(), endpoints: picked, allowWrites }, controller.signal, account);
      if (!current()) return;
      if (r.status !== "pending" || typeof r.id !== "string" || !r.id) throw new Error("invalid receipt");
      setResult(botId);
    } catch (e) { if (current()) setError(errText(e)); }
    finally { if (current()) { inFlight.current = null; setBusy(false); } }
  }
  return <section className="apps-discovery" aria-labelledby="apps-openapi-title">
    <details>
      <summary><strong id="apps-openapi-title">{t("apps.openapi.title")}</strong></summary>
      <p className="muted">{t("apps.openapi.lead")}</p>
      <label>{t("apps.openapi.file")} <input type="file" accept=".json,application/json" disabled={busy} onChange={e => void read(e.target.files?.[0])} /></label>
      {reading && <p role="status">{t("common.loading")}</p>}
      {preview && <form onSubmit={e => { e.preventDefault(); void submit(); }}>
        <fieldset disabled={busy || result !== null}>
          <div className="apps-discovery-form">
            <label>{t("common.name")} <input className="input" value={name} maxLength={60} onChange={e => setName(e.target.value)} required /></label>
            <label>{t("apps.openapi.base")} <input className="input" value={baseUrl} maxLength={512} onChange={e => setBaseUrl(e.target.value)} required type="url" /></label>
            <label>{t("apps.openapi.agent")} <select className="input" value={botId} onChange={e => setBotId(e.target.value)} required>
              <option value="">—</option>{agents.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></label>
          </div>
          <p role="status" className="muted small">{t("apps.openapi.selection", { n: picked.length, max: operationLimit, total: preview.endpoints.length, skipped: preview.skipped })}</p>
          <ul className="app-grid apps-market-grid">
            {preview.endpoints.slice(page * 40, (page + 1) * 40).map(e => <li key={idOf(e)}>
              <label><input type="checkbox" checked={selection.includes(idOf(e))} disabled={!selection.includes(idOf(e)) && selection.length >= operationLimit} onChange={() => toggle(e)} /> <code>{idOf(e)}</code></label>
            </li>)}
          </ul>
          {page > 0 && <button type="button" className="btn btn-small" onClick={() => setPage(p => p - 1)}>{t("apps.openapi.previous")}</button>}
          {(page + 1) * 40 < preview.endpoints.length && <button type="button" className="btn btn-small" onClick={() => setPage(p => p + 1)}>{t("apps.discover.next")}</button>}
          {writes && <p><label><input type="checkbox" checked={allowWrites} onChange={e => setAllowWrites(e.target.checked)} /> {t("apps.openapi.allowWrites")}</label></p>}
          <button type="submit" className="btn btn-small btn-primary" disabled={!valid || busy || result !== null}>{t("apps.openapi.import")}</button>
        </fieldset>
      </form>}
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">{t("common.loading")}</p>}
      {result && <p role="status">{t("apps.openapi.pending")} <button type="button" className="btn btn-small" onClick={() => { if (currentAccount()) useStore.getState().selectBot(result); }}>{t("apps.openapi.review")}</button></p>}
    </details>
  </section>;
}
