import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useT } from "../i18n";
type Result = { name: string; host: string; url: string };
export function MarketRegistry({prepare}:{prepare:(r:Result)=>void}) {
  const t = useT();
  const [query,setQuery]=useState("");
  const [state,setState]=useState<"idle"|"wait"|"error"|"done">("idle");
  const [list,setList]=useState<Result[]>([]);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  return <section className="catalog">
    <h3>MCP Registry</h3>
    <p className="muted small">{t("market.registry")}</p>
    <form className="market-bar" onSubmit={async e=>{
      e.preventDefault();
      if(state==="wait"||query.trim().length<2) return;
      const ctl=new AbortController(); controller.current=ctl;
      setList([]); setState("wait");
      try {
        const r=await api<{items:Result[]}>("POST","/connectors/registry/search",{query:query.trim()},ctl.signal);
        if(!ctl.signal.aborted){ setList(r.items); setState("done"); }
      } catch { if(!ctl.signal.aborted) setState("error"); }
    }}>
      <input className="input" type="search" autoComplete="off" maxLength={64} required aria-label="MCP Registry" placeholder="Ex. Sentry" disabled={state==="wait"}
        value={query} onChange={e=>{setQuery(e.target.value); setList([]); setState("idle");}} />
      <button className="btn btn-primary" disabled={state==="wait"||!/^[a-z0-9][a-z0-9 /._-]{1,63}$/i.test(query.trim())}>{t("sidebar.search")}</button>
    </form>
    <div role="status">{state==="wait"?t("catalog.loading"):state==="error"?t("catalog.failed"):state==="done"&&!list.length?t("catalog.none",{q:query}):null}</div>
    <ul className="catalog-grid">{list.map(item=><li className="catalog-card" key={item.url}>
      <strong dir="ltr">{item.host}</strong><p dir="ltr">{item.name}</p><code dir="ltr">{item.url}</code>
      <button className="btn btn-small" type="button" onClick={()=>prepare(item)}>{t("manual.disclosure")}</button>
    </li>)}</ul>
  </section>;
}
