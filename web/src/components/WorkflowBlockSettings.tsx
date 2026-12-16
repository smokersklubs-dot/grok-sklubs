type Props = { config?: Record<string, unknown>; isHttp: boolean; disabled: boolean; onChange: (config: Record<string, unknown>) => void };
/** Settings every processing block shares: what happens on an error, and (for a service call) one call per list item. Applied straight to the draft; saving stays explicit. */
export function WorkflowBlockSettings({ config, isHttp, disabled, onChange }: Props) {
  const onError = config?.onError === "continue" ? "continue" : "stop";
  const each = config?.each && typeof config.each === "object" ? config.each as { max?: number } : null;
  const put = (patch: Record<string, unknown>) => { const next = { ...(config ?? {}), ...patch }; for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]; onChange(next); };
  const method = String(((config?.operation as Record<string, unknown> | undefined)?.method) ?? "GET").toUpperCase();
  return <details className="wf-block-settings">
    <summary>Réglages du bloc{onError === "continue" || each ? " · modifiés" : ""}</summary>
    <fieldset className="wf-ndv-simple" disabled={disabled}>
      <label className="wf-ndv-field">En cas d’erreur
        <select className="input" value={onError} onChange={(e) => put({ onError: e.target.value === "continue" ? "continue" : undefined })}>
          <option value="stop">Arrêter le workflow</option>
          <option value="continue">Continuer : le bloc suivant reçoit { "{ error }" }</option>
        </select>
      </label>
      {onError === "continue" && <p className="wf-ndv-hint">L’erreur reste visible dans l’historique. Une écriture dont le résultat est incertain arrête toujours le workflow : elle n’est jamais ignorée ni rejouée.</p>}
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
