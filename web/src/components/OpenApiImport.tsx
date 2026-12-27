import { useState } from "react";
import { previewSpec, publicBase, specLimit, operationLimit } from "../../../server/src/clientshared/openapi";
import { api, ApiError } from "../api";
import { useLocale } from "../i18n";
import { useStore } from "../store";

const messages = {
  fr: {
    help:"Ouvre un fichier JSON OpenAPI 3 ou Swagger 2 de 4 Mo maximum. Seuls le nom, l’adresse et les opérations cochées sont partagés avec Ollobu. Vérifie le domaine avant de continuer.",
    scope:"Le connecteur sera disponible pour ton compte après validation dans la conversation. Saisis ton jeton Bearer uniquement sur cette carte. Les autres modes d’authentification ne sont pas pris en charge ici.",
    target:"Recevoir la carte dans", name:"Nom", base:"Adresse HTTPS complète", search:"Filtrer les chemins", skip:"Entrées ignorées", count:"Opérations sélectionnées",
    writes:"Inclure les opérations cochées qui peuvent modifier des données", send:"Préparer la carte", invalid:"Fichier invalide, trop volumineux ou sans opération compatible.",
    failed:"Vérifie le domaine public, le compagnon et les opérations. Réessaie après avoir traité les cartes en attente.", duplicate:"Ce nom existe déjà. Choisis un autre nom.", empty:"Aucun compagnon personnel avec accès aux applications."
  },
  en: {
    help:"Open an OpenAPI 3 or Swagger 2 JSON file up to 4 MB. Only the name, address and selected operations are shared with Ollobu. Verify the domain first.",
    scope:"Once approved in chat the connector is available to your account. Enter your Bearer token only on that card. Other authentication methods are unsupported here.",
    target:"Receive the card in", name:"Name", base:"Absolute HTTPS address", search:"Filter paths", skip:"Skipped entries", count:"Selected operations",
    writes:"Include selected operations that can change data", send:"Prepare card", invalid:"Invalid or oversized file, or no supported operations.",
    failed:"Check the public domain, companion and operations. Resolve pending cards and retry.", duplicate:"This name is taken. Choose a different name.", empty:"No personal companion with app access."
  }
};
export function OpenApiImport({onClose}:{onClose:()=>void}) {
  const m = messages[useLocale() as keyof typeof messages] ?? messages.en;
  const bots = Object.values(useStore(s=>s.bots)).filter(b=>b.kind==="agent"&&!b.access&&!b.disabledTools?.includes("apps"));
  const current = useStore(s=>s.selectedId);
  const [target,setTarget] = useState("");
  const botId = target || bots.find(b=>b.id===current)?.id || bots[0]?.id;
  const [doc,setDoc] = useState<ReturnType<typeof previewSpec>>();
  const [selected,setSelected] = useState<number[]>([]);
  const [writes,setWrites] = useState(false);
  const [query,setQuery] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const endpoints = selected.map(i=>doc!.endpoints[i]);
  const changes = endpoints.some(e=>e.method!=="GET");
  return <section className="catalog">
    <h3>OpenAPI</h3><p>{m.help}</p>
    <input type="file" accept=".json,application/json" aria-label="OpenAPI JSON" disabled={busy} onChange={async e=>{
      const file=e.target.files?.[0];
      if (!file) return;
      e.target.value="";
      setBusy(true); setError(""); setDoc(undefined); setSelected([]); setWrites(false); setQuery("");
      try {
        if(file.size>specLimit) throw Error();
        const parsed=previewSpec(await file.text());
        setDoc(parsed);
        setSelected(parsed.endpoints.flatMap((op,i)=>op.method==="GET"?[i]:[]).slice(0,operationLimit));
      } catch {setError(m.invalid);} finally {setBusy(false);}
    }}/>
    {doc && <fieldset className="market-import" disabled={busy}>
      <label>{m.name}<input className="input" value={doc.name} maxLength={60} onChange={e=>setDoc({...doc,name:e.target.value})}/></label>
      <label>{m.base}<input className="input" dir="ltr" type="url" autoComplete="off" placeholder="https://api.example.org/v1" value={doc.baseUrl} onChange={e=>{setWrites(false);setDoc({...doc,baseUrl:e.target.value});}}/></label>
      <label>{m.target}<select className="input" value={botId} onChange={e=>{setWrites(false);setTarget(e.target.value);}}>{bots.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></label>
      {!bots.length && <p>{m.empty}</p>}
      <input className="input" type="search" placeholder={m.search} aria-label={m.search} value={query} onChange={e=>setQuery(e.target.value)}/>
      <div>{m.count} · {selected.length}/{operationLimit} · {m.skip} · {doc.skipped}</div>
      <div className="market-ops">{doc.endpoints.map(({method,path},i)=>{
        if (!(method+" "+path).toLowerCase().includes(query.toLowerCase())) return null;
        const checked=selected.includes(i);
        return <label dir="ltr" key={i}><input type="checkbox" checked={checked} disabled={!checked&&selected.length>=operationLimit}
          onChange={()=>{setWrites(false);setSelected(checked?selected.filter(j=>j!==i):[...selected,i]);}}/> <b>{method}</b> {path}</label>;
      })}</div>
      {changes && <label><input type="checkbox" checked={writes} onChange={e=>setWrites(e.target.checked)}/> {m.writes}</label>}
      <p className="muted small">{m.scope}</p>
      <button className="btn btn-primary" type="button" disabled={!botId||!doc.name.trim()||!publicBase(doc.baseUrl)||!endpoints.length||(changes&&!writes)}
        onClick={async()=>{
          setBusy(true); setError("");
          try {
            await api("POST","/connectors/openapi",{botId,name:doc.name,baseUrl:doc.baseUrl,endpoints,allowWrites:changes&&writes});
            const store=useStore.getState();
            onClose(); store.selectBot(botId); void store.loadRows(botId,true);
          } catch(e) {setError(e instanceof ApiError&&e.status===409?m.duplicate:m.failed);}
          finally {setBusy(false);}
        }}>{m.send}</button>
    </fieldset>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
