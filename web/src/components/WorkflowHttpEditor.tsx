import { useState } from "react";

export type WorkflowKey = { location?: "header" | "query"; id: string; name: string; host: string; header: string; prefix: string; createdAt: number; lastUsedAt: number | null };
type Props = { config?: Record<string, unknown>; keys: WorkflowKey[]; disabled: boolean; onApply: (config: Record<string, unknown>) => void };
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const num = (v: unknown, d: number) => typeof v === "number" && Number.isFinite(v) ? v : d;

/** Default operation of a new « Appel à un service » block. */
export const NEW_HTTP_OPERATION = { kind: "http", method: "GET", url: "https://", retries: 2, retryDelayMs: 1000, timeoutMs: 15000 };

/**
 * Settings of the « Appel à un service » block: the call is made by the server, for real, when the workflow runs.
 * The address and the JSON body may use {{/champ}} to insert a value of the data the block receives.
 * A key is never typed here: it is chosen among the keys saved on the server, each bound to one site.
 */
export function WorkflowHttpEditor({ config, keys, disabled, onApply }: Props) {
  const op = (config?.operation ?? NEW_HTTP_OPERATION) as Record<string, unknown>;
  const body = (op.body ?? { mode: "none" }) as Record<string, unknown>;
  const [method, setMethod] = useState(String(op.method ?? "GET"));
  const [url, setUrl] = useState(String(op.url ?? "https://"));
  const [headers, setHeaders] = useState(Object.entries((op.headers ?? {}) as Record<string, string>).map(([k, v]) => `${k}: ${v}`).join("\n"));
  const [mode, setMode] = useState(String(body.mode ?? "none"));
  const [json, setJson] = useState(body.mode === "json" ? JSON.stringify(body.value ?? {}, null, 2) : "{\n  \n}");
  const [keyId, setKeyId] = useState(typeof op.credentialId === "string" ? op.credentialId : "");
  const [timeout, setTimeoutS] = useState(num(op.timeoutMs, 15000) / 1000);
  const [retries, setRetries] = useState(num(op.retries, 2));
  const [delay, setDelay] = useState(num(op.retryDelayMs, 1000) / 1000);
  const [goOn, setGoOn] = useState(op.continueOnFail === true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const host = (() => { try { return new URL(url.replace(/\{\{[^}]*\}\}/g, "x")).hostname.toLowerCase(); } catch { return ""; } })();
  const key = keys.find((k) => k.id === keyId);

  function apply() {
    setError(""); setNotice("");
    try {
      if (!/^(https:\/\/.|\{\{)/i.test(url.trim())) throw Error("L’adresse doit commencer par https:// (ou par {{/champ}} quand toute l’adresse vient des données).");
      const h: Record<string, string> = {};
      for (const line of headers.split("\n").map((l) => l.trim()).filter(Boolean)) {
        const at = line.indexOf(":");
        if (at < 1) throw Error(`En-tête illisible : « ${line.slice(0, 40)} ». Écris « Nom: valeur ».`);
        const name = line.slice(0, at).trim();
        if (/^(authorization|cookie|host|proxy-authorization)$/i.test(name)) throw Error(`L’en-tête ${name} n’est pas permis ici : enregistre la clé dans « Clés des services ».`);
        h[name] = line.slice(at + 1).trim();
      }
      if (mode !== "none" && method === "GET") throw Error("Un appel GET n’envoie pas de corps : choisis POST, PUT ou PATCH.");
      let value: unknown;
      if (mode === "json") { if (json.length > 32000) throw Error("Corps JSON trop volumineux."); value = JSON.parse(json); }
      if (key && host && key.host !== host) throw Error(`La clé « ${key.name} » sert pour ${key.host}, pas pour ${host}.`);
      const operation: Record<string, unknown> = {
        kind: "http", method, url: url.trim(), retries, retryDelayMs: Math.round(delay * 1000), timeoutMs: Math.round(timeout * 1000),
        ...(Object.keys(h).length ? { headers: h } : {}),
        ...(mode === "none" ? {} : { body: mode === "json" ? { mode, value } : { mode } }),
        ...(keyId ? { credentialId: keyId } : {}),
        ...(goOn ? { continueOnFail: true } : {}),
      };
      onApply({ ...(config ?? {}), operation });
      setNotice("Réglages appliqués au brouillon. Enregistre le workflow.");
    } catch (e) { setError(e instanceof SyntaxError ? "Corps JSON invalide." : e instanceof Error ? e.message : "Réglages invalides."); }
  }

  return <fieldset className="wf-agent-picker wf-connections wf-http" disabled={disabled}>
    <legend>Appel à un service · réglages</legend>
    <p>L’appel part du serveur, pour de vrai, quand le workflow s’exécute. Utilise <code>{"{{/champ}}"}</code> pour insérer une valeur des données reçues (ex. <code>{"{{/ville}}"}</code>).</p>
    <div className="wf-connection-controls">
      <label>Méthode<select className="input" value={method} onChange={(e) => { setMethod(e.target.value); setNotice(""); }}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
      <label className="wf-http-url">Adresse du service<input className="input" value={url} maxLength={2000} inputMode="url" spellCheck={false} onChange={(e) => { setUrl(e.target.value); setNotice(""); }}/></label>
    </div>
    <div className="wf-connection-controls">
      <label>Clé du service<select className="input" value={keyId} onChange={(e) => { setKeyId(e.target.value); setNotice(""); }}>
        <option value="">Aucune clé</option>
        {keys.map((k) => <option key={k.id} value={k.id} disabled={!!host && k.host !== host}>{k.name} · {k.host}</option>)}
        {keyId && !key && <option value={keyId} disabled>Clé supprimée</option>}
      </select></label>
      <label>Corps envoyé<select className="input" value={mode} onChange={(e) => { setMode(e.target.value); setNotice(""); }}>
        <option value="none">Aucun</option><option value="input">Les données reçues</option><option value="json">JSON personnalisé</option>
      </select></label>
    </div>
    {mode === "json" && <label className="wf-connection-controls">Corps JSON<textarea className="input" rows={4} maxLength={32000} spellCheck={false} value={json} onChange={(e) => { setJson(e.target.value); setNotice(""); }}/></label>}
    <label className="wf-connection-controls">En-têtes (un par ligne, « Nom: valeur »)<textarea className="input" rows={2} maxLength={4000} spellCheck={false} placeholder="Accept: application/json" value={headers} onChange={(e) => { setHeaders(e.target.value); setNotice(""); }}/></label>
    <div className="wf-connection-controls">
      <label>Délai maximal (s)<input className="input" type="number" min={1} max={30} value={timeout} onChange={(e) => setTimeoutS(Math.min(30, Math.max(1, Number(e.target.value) || 15)))}/></label>
      <label>Nouvelles tentatives<input className="input" type="number" min={0} max={5} value={retries} onChange={(e) => setRetries(Math.min(5, Math.max(0, Math.round(Number(e.target.value) || 0))))}/></label>
      <label>Attente avant reprise (s)<input className="input" type="number" min={0.1} max={30} step={0.1} value={delay} onChange={(e) => setDelay(Math.min(30, Math.max(0.1, Number(e.target.value) || 1)))}/></label>
    </div>
    <p className="wf-http-note">Reprise automatique si le service ne répond pas, répond 429 ou 5xx ; l’attente double à chaque essai (30 s au plus).</p>
    <label className="wf-check"><input type="checkbox" checked={goOn} onChange={(e) => setGoOn(e.target.checked)}/> Continuer en cas d’échec (la réponse d’erreur passe au bloc suivant, par exemple une condition)</label>
    <button type="button" className="btn btn-small" onClick={apply}>Appliquer les réglages</button>
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  </fieldset>;
}
