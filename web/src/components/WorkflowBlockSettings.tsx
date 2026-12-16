import { useState } from "react";
type Props = { config?: Record<string, unknown>; isHttp: boolean; disabled: boolean; lastOutput?: string; onChange: (config: Record<string, unknown>) => void };
/** Settings every processing block shares: what happens on an error, and (for a service call) one call per list item. Applied straight to the draft; saving stays explicit. */
export function WorkflowBlockSettings({ config, isHttp, disabled, lastOutput, onChange }: Props) {
  const pinned = config && Object.prototype.hasOwnProperty.call(config, "pinned") ? config.pinned : undefined;
  const [pinText, setPinText] = useState<string | null>(null);
  const [pinError, setPinError] = useState("");
  const onError = config?.onError === "continue" ? "continue" : "stop";
  const each = config?.each && typeof config.each === "object" ? config.each as { max?: number } : null;
  const put = (patch: Record<string, unknown>) => { const next = { ...(config ?? {}), ...patch }; for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]; onChange(next); };
  const method = String(((config?.operation as Record<string, unknown> | undefined)?.method) ?? "GET").toUpperCase();
  const off = config?.disabled === true;
  const note = typeof config?.note === "string" ? config.note : "";
  const modified = onError === "continue" || !!each || pinned !== undefined || off || !!note;
  return <details className="wf-block-settings" open={modified || undefined}>
    <summary>Réglages du bloc{modified ? " · modifiés" : ""}</summary>
    <fieldset className="wf-ndv-simple" disabled={disabled}>
      <label className="wf-ndv-check"><input type="checkbox" checked={off} onChange={(e) => put({ disabled: e.target.checked ? true : undefined })}/> Désactiver ce bloc</label>
      {off && <p className="wf-ndv-hint">Le bloc n’est pas exécuté, en manuel comme en automatique : aucun appel, aucune écriture. Les données reçues passent telles quelles au bloc suivant.</p>}
      <label className="wf-ndv-field">Note (facultatif)
        <textarea className="input" rows={2} maxLength={500} placeholder="Ce que fait ce bloc, pour toi ou ton équipe" value={note} onChange={(e) => put({ note: e.target.value || undefined })}/>
      </label>
      <label className="wf-ndv-field">En cas d’erreur
        <select className="input" value={onError} onChange={(e) => put({ onError: e.target.value === "continue" ? "continue" : undefined })}>
          <option value="stop">Arrêter le workflow</option>
          <option value="continue">Continuer : le bloc suivant reçoit { "{ error }" }</option>
        </select>
      </label>
      {onError === "continue" && <p className="wf-ndv-hint">L’erreur reste visible dans l’historique. Une écriture dont le résultat est incertain arrête toujours le workflow : elle n’est jamais ignorée ni rejouée.</p>}
      <div className="wf-ndv-field">
        <label className="wf-ndv-field">Données épinglées (test)
          <textarea className="input wf-mono" rows={3} placeholder='{"id": 42}' value={pinText ?? (pinned === undefined ? "" : JSON.stringify(pinned, null, 2))}
            onChange={(e) => { const t = e.target.value; setPinText(t); if (!t.trim()) { setPinError(""); put({ pinned: undefined }); return; } try { const v = JSON.parse(t) as unknown; if (JSON.stringify(v).length > 100_000) throw new Error("trop gros"); setPinError(""); put({ pinned: v }); } catch { setPinError("JSON invalide ou trop gros (100 Ko au plus) : rien n’est épinglé."); } }}/>
        </label>
        {lastOutput && <button type="button" className="btn btn-small" onClick={() => { try { const v = JSON.parse(lastOutput) as unknown; setPinText(JSON.stringify(v, null, 2)); setPinError(""); put({ pinned: v }); } catch { /* keep as is */ } }}>Épingler la dernière sortie</button>}
        {pinError && <p role="alert" className="wf-ndv-warn">{pinError}</p>}
        <p className="wf-ndv-hint">{pinned !== undefined ? "Ce bloc n’est pas exécuté en « Exécuter maintenant » : il rend ces données (aucun appel, aucune écriture). " : ""}Les exécutions automatiques ignorent toujours les données épinglées. Vide = pas d’épinglage.</p>
      </div>
      {isHttp && <>
        <label className="wf-ndv-check"><input type="checkbox" checked={!!each} onChange={(e) => put({ each: e.target.checked ? { max: 20 } : undefined })}/> Pour chaque élément de la liste reçue (un appel par élément)</label>
        {each && <>
          <label className="wf-ndv-field">Éléments au plus (1 à 20)<input className="input" type="number" min={1} max={20} value={each.max ?? 20} onChange={(e) => put({ each: { max: Math.min(20, Math.max(1, Math.floor(Number(e.target.value)) || 1)) } })}/></label>
          <p className="wf-ndv-hint">Dans l’adresse et le corps, {"{{/champ}}"} lit l’élément courant. {method !== "GET" && method !== "HEAD" ? "Écritures : en exécution automatique, chaque appel attend ton approbation ; en manuel, ils partent dans l’ordre et le premier échec arrête la suite (rien n’est rejoué)." : "Les appels partent dans l’ordre ; le premier échec arrête la suite."} 100 appels au plus par exécution.</p>
        </>}
      </>}
    </fieldset>
  </details>;
}
