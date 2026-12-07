import { useEffect, useState } from "react";
import { t as tr } from "../i18n";
import { api, errText } from "../api";

export interface StockKey { provider: "pexels" | "pixabay"; own: boolean; server: boolean; label: string; signup: string; licence: string; licenceUrl: string }

/**
 * The owner's own keys for the free stock libraries (server/src/studiostockkeys.ts). A key is typed once, saved
 * sealed on the server and never shown again: the card only says « clé enregistrée ». With no key at all, the card
 * explains in simple words where to get a free one; the studio still works with the owner's own videos.
 */
export function StudioStockKeys({ keys, onKeys, open }: { keys: StockKey[]; onKeys: (keys: StockKey[]) => void; open: boolean }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => { setError(""); }, [keys]);
  const save = async (provider: string, remove = false) => {
    setBusy(provider); setError("");
    try {
      const r = await api<{ keys: StockKey[] }>(remove ? "DELETE" : "PUT", "/studio-stock/keys/" + provider, remove ? undefined : { key: draft[provider] ?? "" });
      setDraft(d => ({ ...d, [provider]: "" }));
      onKeys(r.keys);
    } catch (e) { setError(errText(e)); } finally { setBusy(""); }
  };
  const none = keys.every(k => !k.own && !k.server);
  return <details className="studio-stock-keys" open={open || undefined}>
    <summary>{tr(none ? "studio.stock.keys.none" : "studio.stock.keys.title")}</summary>
    {none && <p className="studio-picker-hint">{tr("studio.stock.keys.why")}</p>}
    {keys.map(k => <div key={k.provider} className="studio-stock-key">
      <p className="studio-stock-key-name"><b>{k.label}</b>{" "}
        <small>{k.own ? tr("studio.stock.keys.saved") : k.server ? tr("studio.stock.keys.server") : tr("studio.stock.keys.missing")}</small></p>
      <p className="studio-picker-hint">
        {tr("studio.stock.keys.how", { site: k.label })}{" "}
        <a href={k.signup} target="_blank" rel="noreferrer noopener">{tr("studio.stock.keys.get", { site: k.label })}</a>
        {" · "}<a href={k.licenceUrl} target="_blank" rel="noreferrer noopener">{k.licence}</a>
      </p>
      <div className="studio-stock-key-row">
        <input className="input" type="password" autoComplete="off" spellCheck={false} value={draft[k.provider] ?? ""}
          aria-label={tr("studio.stock.keys.field", { site: k.label })} placeholder={tr("studio.stock.keys.placeholder")}
          onChange={e => setDraft(d => ({ ...d, [k.provider]: e.target.value }))} />
        <button type="button" className="btn btn-small btn-primary" disabled={!draft[k.provider]?.trim() || busy === k.provider}
          onClick={() => void save(k.provider)}>{tr("studio.stock.keys.save")}</button>
        {k.own && <button type="button" className="btn btn-small" disabled={busy === k.provider} onClick={() => void save(k.provider, true)}>{tr("studio.stock.keys.remove")}</button>}
      </div>
    </div>)}
    {error && <p className="studio-stock-error" role="alert">{error}</p>}
  </details>;
}
