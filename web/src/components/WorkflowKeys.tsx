import { useState } from "react";
import { api, errText } from "../api";
import type { WorkflowKey } from "./WorkflowHttpEditor";

type Props = { accountId: string; keys: WorkflowKey[] | null; disabled: boolean; onChange: (keys: WorkflowKey[]) => void };

/**
 * « Clés des services »: keys used by « Appel à un service » blocks. A key is typed once, sent to the server, kept
 * encrypted there and never shown again; each key works only for the site it was saved for.
 */
export function WorkflowKeys({ accountId, keys, disabled, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [where, setWhere] = useState<"header" | "query">("header");
  const [header, setHeader] = useState("Authorization");
  const [prefix, setPrefix] = useState("Bearer");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function save() {
    if (busy || disabled || !name.trim() || !host.trim() || !secret) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const r = await api<{ credential: WorkflowKey }>("POST", "/workflow-credentials", { name: name.trim(), host: host.trim(), location: where, header: header.trim(), prefix: where === "query" ? "" : prefix.trim(), secret }, undefined, accountId);
      onChange([...(keys ?? []), r.credential]);
      setSecret(""); setName(""); setHost("");
      setNotice(`Clé « ${r.credential.name} » enregistrée pour ${r.credential.host}. Elle ne sera plus affichée.`);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function remove(k: WorkflowKey) {
    if (busy || disabled || !window.confirm(`Supprimer la clé « ${k.name} » ? Les blocs qui l’utilisent échoueront.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("DELETE", "/workflow-credentials/" + encodeURIComponent(k.id), undefined, undefined, accountId);
      onChange((keys ?? []).filter((x) => x.id !== k.id));
      setNotice("Clé supprimée.");
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  return <section className="wf-runtime wf-keys" aria-label="Clés des services">
    <div className="wf-panel-head">
      <h3>Clés des services {keys && <span>{keys.length}</span>}</h3>
      <button type="button" className="btn btn-small" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Fermer" : "Gérer les clés"}</button>
    </div>
    <p>Rangées chiffrées sur le serveur, jamais renvoyées au navigateur ni écrites dans les journaux. Chaque clé ne part que vers son site.</p>
    {open && <>
      {keys === null ? <p role="status">Chargement…</p> : keys.length === 0 ? <p>Aucune clé enregistrée.</p> :
        <ul className="wf-key-list">{keys.map((k) => <li key={k.id}><span><strong>{k.name}</strong><small>{k.host} · {k.location === "query" ? "paramètre d’adresse " : "en-tête "}{k.header}{k.prefix ? ` (${k.prefix} …)` : ""} · {k.lastUsedAt ? "utilisée le " + new Date(k.lastUsedAt).toLocaleString("fr-FR") : "jamais utilisée"}</small></span><button type="button" className="btn btn-small" disabled={busy || disabled} onClick={() => void remove(k)}>Supprimer</button></li>)}</ul>}
      <fieldset className="wf-connections" disabled={busy || disabled}>
        <legend>Nouvelle clé</legend>
        <div className="wf-connection-controls">
          <label>Nom<input className="input" value={name} maxLength={80} placeholder="Mon API" onChange={(e) => setName(e.target.value)}/></label>
          <label>Site<input className="input" value={host} maxLength={253} placeholder="api.exemple.com" spellCheck={false} onChange={(e) => setHost(e.target.value)}/></label>
          <label>Où envoyer la clé
            <select className="input" value={where} onChange={(e) => { const w = e.target.value === "query" ? "query" : "header"; setWhere(w); setHeader(w === "query" ? "apikey" : "Authorization"); }}>
              <option value="header">Dans un en-tête (recommandé)</option>
              <option value="query">Dans l’adresse, comme paramètre</option>
            </select>
          </label>
          <label>{where === "query" ? "Nom du paramètre" : "En-tête"}<input className="input" value={header} maxLength={60} spellCheck={false} onChange={(e) => setHeader(e.target.value)}/></label>
          {where === "header" && <label>Préfixe<input className="input" value={prefix} maxLength={20} placeholder="Bearer" spellCheck={false} onChange={(e) => setPrefix(e.target.value)}/></label>}
          <label>Clé<input className="input" type="password" autoComplete="off" value={secret} maxLength={4000} onChange={(e) => setSecret(e.target.value)}/></label>
          <button type="button" className="btn btn-small" disabled={!name.trim() || !host.trim() || secret.length < 4} onClick={() => void save()}>Enregistrer la clé</button>
        </div>
      </fieldset>
    </>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}
