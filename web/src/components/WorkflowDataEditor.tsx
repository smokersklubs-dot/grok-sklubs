import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api";
import { WorkflowReadableResult } from "./WorkflowReadableResult";
import { fromTransformLines, toTransformLines } from "./workflowTransformLines";
export type FieldRow = { path: string; type: string; sample: string };
export type UpstreamFields = { label: string; fields: FieldRow[]; value?: unknown; partial?: boolean }[];
type Props = { kind: "trigger" | "action"; config?: Record<string, unknown>; disabled: boolean; onApply: (config: Record<string, unknown>) => void; upstream?: UpstreamFields; accountId?: string };
type Op = Record<string, unknown>;
type Mode = "path" | "lines" | "template";
const KINDS: [string, string, string][] = [["select", "Prendre un champ", "→"], ["filter", "Filtrer la liste", "⏷"], ["map", "Extraire des champs", "▤"], ["set", "Modifier / ajouter des champs", "✎"], ["split", "Séparer une liste", "⑂"], ["sort", "Trier", "⇅"], ["limit", "Limiter", "⋯"], ["unique", "Retirer les doublons", "◇"], ["summarize", "Résumer / regrouper", "Σ"], ["format", "Mettre en forme", "☰"], ["merge", "Fusionner des listes", "⊕"], ["condition", "Condition (vrai / faux)", "?"], ["transform", "Texte, nombres, dates", "ƒ"]];
const kinds = KINDS.map((k) => k[0]);
const GLYPH: Record<string, string> = { texte: "Aa", nombre: "#", liste: "[ ]", objet: "{ }", "oui/non": "✓", vide: "∅" };
const initial = (kind: Props["kind"], config?: Record<string, unknown>) => JSON.stringify(kind === "trigger" ? config?.input ?? {} : config?.operation ?? { kind: "select", path: "" }, null, 2);
const toLines = (o: unknown) => o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).map(([k, v]) => `${k}=${String(v)}`).join("\n") : "";
const fromLines = (t: string) => Object.fromEntries(t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf("="); return i < 1 ? [l, ""] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
const aggLines = (a: unknown) => Array.isArray(a) ? a.map((x) => { const o = x as Op; return `${o.name}=${o.fn}${o.path ? ":" + o.path : ""}`; }).join("\n") : "";
const fromAgg = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [n, rest = ""] = l.split("="); const [fn, path] = rest.split(":"); return { name: (n ?? "").trim(), fn: (fn ?? "").trim(), ...(path ? { path: path.trim() } : {}) }; });
const lastName = (path: string) => (path.split("/").filter((x) => x && !/^\d+$/.test(x)).pop() ?? "champ").replace(/~1/g, "/").replace(/~0/g, "~");
/** A typed value only when the text is exactly that number or yes/no: "01234" and "1." stay text. */
const canonical = (t: string): string | number | boolean => t === "true" ? true : t === "false" ? false : t.trim() !== "" && String(Number(t)) === t ? Number(t) : t;
const firstItem = (v: unknown) => Array.isArray(v) ? v[0] : v;

export function WorkflowDataEditor({ kind, config, disabled, onApply, upstream = [], accountId }: Props) {
  const [raw, setRaw] = useState(initial(kind, config));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [forceText, setForceText] = useState(() => typeof ((config?.operation as Op | undefined)?.test as Op | undefined)?.value === "string" && canonical(String(((config?.operation as Op).test as Op).value)) !== ((config?.operation as Op).test as Op).value);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [focus, setFocus] = useState<{ key: string; mode: Mode } | null>(null);
  const [inTab, setInTab] = useState<"schema" | "json">("schema");
  const [outTab, setOutTab] = useState<"view" | "json">("view");
  const [preview, setPreview] = useState<{ state: "idle" | "wait" | "ok" | "err"; value?: unknown; message?: string }>({ state: "idle" });
  const id = "wf-fields-" + useId().replace(/:/g, "");
  let op: Op | null = null; try { const p = JSON.parse(raw) as unknown; if (p && typeof p === "object" && !Array.isArray(p)) op = p as Op; } catch { /* edited as text */ }
  const k = String(op?.kind ?? "");
  const rawFields = upstream.flatMap((u) => u.fields.map((f) => ({ ...f, from: u.label })));
  // A list coming in: every block but « Prendre un champ » works item by item, so paths are shown relative to one item (/client, not /0/client).
  const itemMode = k !== "select" && rawFields.some((f) => f.path === "" && f.type === "liste");
  const fields = itemMode ? rawFields.filter((f) => f.path.startsWith("/0/")).map((f) => ({ ...f, path: f.path.slice(2) })) : rawFields;
  const sample = upstream.find((u) => u.value !== undefined)?.value;
  const hasSample = upstream.some((u) => u.value !== undefined);
  const partial = upstream.some((u) => u.partial);
  const set = (patch: Op, keepDraft?: string) => { if (!op) return; setDrafts((d) => { const n = { ...d }; for (const key of Object.keys(patch)) if (key !== keepDraft) delete n[key]; return n; }); const next = { ...op, ...patch }; for (const key of Object.keys(next)) if (next[key] === undefined || (next[key] === "" && key !== "path")) delete next[key]; setRaw(JSON.stringify(next, null, 2)); setNotice(""); };
  const setTest = (patch: Op) => set({ test: { ...((op?.test as Op) ?? {}), ...patch } });

  // Live preview: the server computes the block on the previous step's last output (pure, nothing is sent or stored).
  const seq = useRef(0);
  useEffect(() => {
    if (kind !== "action" || !op || !hasSample || !kinds.includes(k)) { setPreview({ state: "idle" }); return; }
    const mine = ++seq.current;
    setPreview((p) => ({ ...p, state: "wait" }));
    const timer = setTimeout(() => {
      api<{ ok: boolean; value?: unknown; error?: string }>("POST", "/workflow-ops/preview", { sample, operation: op }, undefined, accountId)
        .then((r) => { if (mine === seq.current) setPreview(r.ok ? { state: "ok", value: r.value } : { state: "err", message: r.error }); })
        .catch(() => { if (mine === seq.current) setPreview({ state: "err", message: "Aperçu indisponible." }); });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, hasSample]);

  function insert(path: string) {
    if (!op || !focus) { void navigator.clipboard?.writeText(path).catch(() => {}); setNotice(`Chemin ${path || "(tout)"} copié : clique d’abord dans un champ pour l’insérer.`); return; }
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
      if (raw.length > 32000) throw Error("JSON trop volumineux.");
      const parsed: unknown = JSON.parse(raw);
      if (kind === "action" && (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !kinds.includes(String((parsed as Record<string, unknown>).kind)))) throw Error("Opération inconnue pour ce bloc.");
      onApply(kind === "trigger" ? { input: parsed } : { operation: parsed });
      setNotice("Paramètres appliqués au brouillon. Enregistre le workflow.");
    } catch (e) { setError(e instanceof Error ? e.message : "JSON invalide."); }
  }
  const field = (label: string, key: string, hint = "/champ") => <label className="wf-ndv-field">{label}<input className="input wf-mono" list={id} placeholder={hint} value={String(op?.[key] ?? "")} onFocus={() => setFocus({ key, mode: "path" })} onChange={(e) => set({ [key]: e.target.value })}/></label>;
  const tlines = (label: string, hint: string, rows = 5) => <label className="wf-ndv-field">{label}<textarea className="input wf-mono" rows={rows} placeholder={hint} value={drafts.transform ?? toTransformLines(op?.fields)} onFocus={() => setFocus({ key: "transform", mode: "lines" })} onChange={(e) => { setDrafts((d) => ({ ...d, transform: e.target.value })); set({ fields: fromTransformLines(e.target.value) }, "transform"); }}/></label>;
  const lines = (label: string, key: string, hint: string, rows = 3) => <label className="wf-ndv-field">{label}<textarea className="input wf-mono" rows={rows} placeholder={hint} value={drafts[key] ?? toLines(op?.[key])} onFocus={() => setFocus({ key, mode: "lines" })} onChange={(e) => { setDrafts((d) => ({ ...d, [key]: e.target.value })); set({ [key]: fromLines(e.target.value) }, key); }}/></label>;
  const test = (op?.test && typeof op.test === "object" ? op.test : {}) as Op;
  const head = KINDS.find((x) => x[0] === k);

  if (kind === "trigger") {
    return <fieldset className="wf-ndv wf-ndv-simple" disabled={disabled}>
      <legend>Données initiales</legend>
      <label className="wf-ndv-field">Valeur d’entrée (JSON)<textarea className="input wf-mono" rows={5} maxLength={32000} value={raw} onChange={(e) => { setRaw(e.target.value); setNotice(""); }}/></label>
      <div className="wf-ndv-foot"><button type="button" className="btn btn-small" onClick={apply}>Appliquer les paramètres</button>{notice && <span role="status">{notice}</span>}{error && <span role="alert">{error}</span>}</div>
    </fieldset>;
  }
  return <fieldset className="wf-ndv" disabled={disabled}>
    <legend className="wf-ndv-legend">Traitement des données</legend>
    <datalist id={id}>{fields.map((f, i) => <option key={i} value={f.path}>{f.from} · {f.type} · {f.sample}</option>)}</datalist>
    <div className="wf-ndv-head">
      <span className="wf-ndv-glyph" aria-hidden="true">{head?.[2] ?? "?"}</span>
      <label className="wf-ndv-op"><span>Opération</span>
        <select className="input" value={k} onChange={(e) => { const nk = e.target.value; const carry = op?.path !== undefined && ["select", "split", "sort", "unique"].includes(nk) ? { path: op.path } : nk === "select" ? { path: "" } : {}; setDrafts({}); setRaw(JSON.stringify({ kind: nk, ...carry }, null, 2)); setNotice(""); }}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
      <span className="wf-ndv-pill" data-state={preview.state}>{preview.state === "ok" ? "Aperçu à jour" : preview.state === "wait" ? "Calcul…" : preview.state === "err" ? "À corriger" : hasSample ? "—" : "Pas d’échantillon"}</span>
    </div>
    <div className="wf-ndv-body">
      <section className="wf-ndv-pane" aria-label="Entrée">
        <h5>Entrée <em>{upstream.map((u) => u.label).join(", ") || "aucune donnée"}</em></h5>
        {partial && <p className="wf-ndv-warn" role="status">Échantillon partiel : la dernière exécution a produit plus de données que celles gardées pour l’aperçu (environ 4 Ko). L’aperçu et les calculs ne portent que sur les premiers éléments ; l’exécution réelle traite tout.</p>}
        {itemMode && <p className="wf-ndv-hint">Liste reçue : chemins donnés pour un élément (ex. /client).</p>}
        {fields.length ? <>
          <div className="wf-ndv-tabs" role="tablist"><button type="button" role="tab" aria-selected={inTab === "schema"} onClick={() => setInTab("schema")}>Champs</button><button type="button" role="tab" aria-selected={inTab === "json"} onClick={() => setInTab("json")} disabled={!hasSample}>JSON</button></div>
          {inTab === "schema" || !hasSample
            ? <ul className="wf-ndv-fields">{fields.map((f, i) => <li key={i}><button type="button" className="wf-field" title={focus ? "Insérer dans le champ actif" : "Copier le chemin"} onClick={() => insert(f.path)}><span className="wf-type" data-type={f.type} aria-label={f.type}>{GLYPH[f.type] ?? "·"}</span><code>{f.path || "(tout)"}</code><small>{f.sample}</small></button></li>)}</ul>
            : <pre className="wf-ndv-json" tabIndex={0}>{JSON.stringify(firstItem(sample) !== undefined && Array.isArray(sample) ? sample.slice(0, 3) : sample, null, 2)}</pre>}
          <p className="wf-ndv-hint">Clique un champ pour l’insérer là où se trouve ton curseur.</p>
        </> : <p className="wf-ndv-empty">Lance le workflow une fois : les champs de l’étape précédente apparaîtront ici, avec un aperçu en direct du résultat.</p>}
      </section>
      <section className="wf-ndv-pane wf-ndv-params" aria-label="Paramètres">
        <h5>Paramètres</h5>
        {!op && <p role="alert" className="wf-ndv-warn">Le JSON ci-dessous n’est pas valide : corrige-le pour retrouver le formulaire.</p>}
        {op && <>
          {(k === "select" || k === "split" || k === "sort" || k === "unique") && field(k === "split" ? "Liste à séparer" : k === "unique" ? "Champ de comparaison (vide = tout)" : "Champ", "path", k === "select" ? "/chemin (vide = tout)" : "/champ")}
          {k === "sort" && <label className="wf-ndv-field">Ordre<select className="input" value={String(op.order ?? "asc")} onChange={(e) => set({ order: e.target.value })}><option value="asc">Croissant</option><option value="desc">Décroissant</option></select></label>}
          {k === "limit" && <><label className="wf-ndv-field">Nombre d’éléments<input className="input" type="number" min={1} max={1000} value={Number(op.count ?? 1)} onChange={(e) => set({ count: Math.min(1000, Math.max(1, Math.floor(Number(e.target.value)) || 1)) })}/></label><label className="wf-ndv-field">Garder<select className="input" value={String(op.from ?? "start")} onChange={(e) => set({ from: e.target.value })}><option value="start">les premiers</option><option value="end">les derniers</option></select></label></>}
          {k === "split" && lines("Champs du parent à garder (nom=/chemin)", "keep", "commande=/id")}
          {k === "map" && lines("Champs à extraire (nom=/chemin)", "fields", "client=/client\ntotal=/total", 4)}
          {k === "set" && <>{lines("Champs à ajouter ou renommer (nom=/chemin)", "fields", "nom=/client")}{lines("Valeurs fixes (nom=texte)", "constants", "source=boutique", 2)}<label className="wf-ndv-check"><input type="checkbox" checked={op.keep !== false} onChange={(e) => set({ keep: e.target.checked ? undefined : false })}/> Garder aussi les autres champs</label></>}
          {k === "transform" && <>{tlines("Champs calculés (nom=fonction:/champ:réglage)", "maj=upper:/nom\nttc=mul:/prix:1.2\njour=date:/date:fr\nfiche=concat:Client |/nom", 5)}<p className="wf-ndv-hint">Texte : upper, lower, trim, length, replace (:ancien|nouveau), substring (:début|fin), concat (parties séparées par |). Nombre : toNumber, round (:décimales), abs, add, sub, mul, div (:valeur ou :/champ). Date : date (:iso, date, time, fr, timestamp), addDays (:jours). Un calcul impossible arrête le bloc avec un message.</p><label className="wf-ndv-check"><input type="checkbox" checked={op.keep !== false} onChange={(e) => set({ keep: e.target.checked ? undefined : false })}/> Garder aussi les autres champs</label></>}
          {k === "summarize" && <>{field("Regrouper par (vide = tout)", "groupBy", "/pays")}<label className="wf-ndv-field">Calculs (nom=fonction:/chemin · count, sum, avg, min, max)<textarea className="input wf-mono" rows={3} placeholder={"commandes=count\ntotal=sum:/total"} value={drafts.aggregates ?? aggLines(op.aggregates)} onFocus={() => setFocus({ key: "aggregates", mode: "lines" })} onChange={(e) => { setDrafts((d) => ({ ...d, aggregates: e.target.value })); set({ aggregates: fromAgg(e.target.value) }, "aggregates"); }}/></label></>}
          {k === "format" && <><label className="wf-ndv-field">Présentation<select className="input" value={String(op.mode ?? "table")} onChange={(e) => set({ mode: e.target.value })}><option value="table">Tableau</option><option value="list">Liste</option><option value="text">Texte (modèle)</option></select></label>
            {(op.mode ?? "table") === "table" && lines("Colonnes (Titre=/chemin · vide = toutes)", "columns", "Client=/client\nTotal=/total", 3)}
            {op.mode === "text" && <label className="wf-ndv-field">Modèle ({"{{/champ}}"})<textarea className="input wf-mono" rows={2} value={String(op.template ?? "")} onFocus={() => setFocus({ key: "template", mode: "template" })} onChange={(e) => set({ template: e.target.value })}/></label>}</>}
          {k === "filter" && <><label className="wf-ndv-field">Garder si le champ<input className="input wf-mono" list={id} placeholder="/champ" value={String(test.path ?? "")} onFocus={() => setFocus({ key: "test.path", mode: "path" })} onChange={(e) => setTest({ path: e.target.value })}/></label>
            <label className="wf-ndv-field">est<select className="input" value={String(test.op ?? "eq")} onChange={(e) => setTest({ op: e.target.value })}><option value="eq">égal à</option><option value="ne">différent de</option><option value="gt">supérieur à</option><option value="gte">supérieur ou égal à</option><option value="lt">inférieur à</option><option value="lte">inférieur ou égal à</option><option value="exists">présent</option></select></label>
            {test.op !== "exists" && <><label className="wf-ndv-check"><input type="checkbox" checked={forceText} onChange={(e) => { setForceText(e.target.checked); const t = String(test.value ?? ""); setTest({ value: e.target.checked ? t : canonical(t) }); }}/> Comparer comme du texte (codes postaux, identifiants…)</label><label className="wf-ndv-field">Valeur<input className="input" value={String(test.value ?? "")} onChange={(e) => { const t = e.target.value; setTest({ value: forceText ? t : canonical(t) }); }}/></label></>}</>}
          {(k === "merge" || k === "condition") && <p className="wf-ndv-hint">Ce bloc se règle dans le JSON avancé ci-dessous.</p>}
        </>}
        <details className="wf-ndv-adv" open={!op}><summary>Avancé · JSON de l’opération</summary>
          <textarea className="input wf-mono" aria-label="JSON de l’opération" rows={5} maxLength={32000} value={raw} onChange={(e) => { setRaw(e.target.value); setNotice(""); }}/>
        </details>
        <p className="wf-ndv-hint">Dans un appel à un service : {"{{@Nom de l’étape/chemin}}"} lit n’importe quelle étape déjà exécutée.</p>
      </section>
      <section className="wf-ndv-pane wf-ndv-out" aria-label="Sortie" data-state={preview.state}>
        <h5>Sortie <em>aperçu en direct</em></h5>
        {preview.state === "idle" && <p className="wf-ndv-empty">{hasSample ? "Choisis une opération pour voir son résultat." : "L’aperçu se calcule sur le résultat de la dernière exécution de l’étape précédente."}</p>}
        {preview.state === "err" && <p className="wf-ndv-warn" role="status">{preview.message}</p>}
        {(preview.state === "ok" || (preview.state === "wait" && preview.value !== undefined)) && <>
          <div className="wf-ndv-tabs" role="tablist"><button type="button" role="tab" aria-selected={outTab === "view"} onClick={() => setOutTab("view")}>Lisible</button><button type="button" role="tab" aria-selected={outTab === "json"} onClick={() => setOutTab("json")}>JSON</button></div>
          {outTab === "view" ? <WorkflowReadableResult result={JSON.stringify(preview.value)}/> : <pre className="wf-ndv-json" tabIndex={0}>{JSON.stringify(preview.value, null, 2)}</pre>}
          {Array.isArray(preview.value) && <p className="wf-ndv-hint">{preview.value.length} élément(s)</p>}
        </>}
      </section>
    </div>
    <div className="wf-ndv-foot"><button type="button" className="btn btn-small" onClick={apply}>Appliquer les paramètres</button>{notice && <span role="status">{notice}</span>}{error && <span role="alert">{error}</span>}<span className="wf-ndv-hint">Aucun réseau, aucun code exécuté · 1000 éléments au plus.</span></div>
  </fieldset>;
}
