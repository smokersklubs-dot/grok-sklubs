import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useLocale, useT } from "../i18n";
type Result = { name: string; host: string; url: string };
export function MarketRegistry({prepare,add,busy}:{prepare:(r:Result)=>void;add:(r:Result)=>void;busy:boolean}) {
  const t = useT(), locale=useLocale();
  const [query,setQuery]=useState("");
  const [state,setState]=useState<"idle"|"wait"|"error"|"done">("idle");
  const [list,setList]=useState<Result[]>([]);
  const [cursor,setCursor]=useState<string>();
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const help = {
    fr:"Seul le nom recherché sera envoyé au registre public MCP. Vérifie le domaine chez l’éditeur avant l’ajout. Ajouter contacte le serveur et rend ses outils disponibles au compte. Pour te connecter avec OAuth, choisis OAuth. Les résultats tiers ne sont pas certifiés.",
    en:"Only the search term goes to the public MCP registry. Verify the domain with the vendor before adding. Add contacts the server and makes its tools available to your account. Choose OAuth to sign in. Third-party results are not certified."
  };
  async function search(next?:string){
      if(state==="wait"||query.trim().length<2) return;
      const ctl=new AbortController(); controller.current=ctl;
      if(!next){setList([]);setCursor(undefined);} setState("wait");
      try {
        const r=await api<{items:Result[];cursor?:string}>("POST","/connectors/registry/search",{query:query.trim(),cursor:next},ctl.signal);
        if(!ctl.signal.aborted){ setCursor(r.cursor); setList(r.items); setState("done"); }
      } catch { if(!ctl.signal.aborted) setState("error"); }
  }
  return <section className="catalog">
    <h3>MCP Registry</h3>
    <p className="muted small">{help[locale as keyof typeof help] ?? help.en}</p>
    <form className="market-bar" onSubmit={async e=>{
      e.preventDefault();
      void search();
    }}>
      <input className="input" type="search" autoComplete="off" maxLength={64} required aria-label="MCP Registry" placeholder="Ex. Sentry" disabled={state==="wait"}
        value={query} onChange={e=>{setCursor(undefined); setQuery(e.target.value); setList([]); setState("idle");}} />
      <button className="btn btn-primary" disabled={state==="wait"||!/^[a-z0-9][a-z0-9 /._-]{1,63}$/i.test(query.trim())}>{t("sidebar.search")}</button>
    </form>
    <div role="status">{state==="wait"?t("catalog.loading"):state==="error"?t("catalog.failed"):state==="done"&&!list.length?t("catalog.none",{q:query}):null}</div>
    <ul className="catalog-grid">{list.map(item=><li className="catalog-card" key={item.url}>
      <strong dir="ltr">{item.host}</strong><p dir="ltr">{item.name}</p><code dir="ltr">{item.url}</code>
      <div className="market-bar">
        <button className="btn btn-small" type="button" disabled={busy} onClick={()=>add(item)}>{t("catalog.add")}</button>
        <button className="btn btn-small" type="button" disabled={busy} onClick={()=>prepare(item)}>OAuth</button>
      </div>
    </li>)}</ul>
    {cursor && <button className="btn" type="button" disabled={busy||state==="wait"} onClick={()=>void search(cursor)}>{t("portableImport.next")}</button>}
  </section>;
}
