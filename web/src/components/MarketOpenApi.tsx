import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useT } from "../i18n";

type Operation = {method:string;path:string;parameters:{name:string;required:boolean}[]};
type Preview = {operations:Operation[];unsupported:{method:string;path:string;reason:string}[];executionAuthorized:false};

/** Inspect a selected contract on our authenticated server. Never call its servers or attach a secret. */
export function MarketOpenApi() {
  const t=useT();
  const controller=useRef<AbortController|null>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [phase,setPhase]=useState<"idle"|"wait"|"error">("idle");
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function inspect(file?:File) {
    controller.current?.abort();
    setPreview(null);
    if (!file) {setPhase("idle"); return;}
    const ctl = new AbortController();
    controller.current=ctl;
    setPhase("wait");
    try {
      if(file.size>256000) throw Error();
      const document:unknown=JSON.parse(await file.text());
      if(ctl.signal.aborted) return;
      const result=await api<Preview>("POST","/workflow-capabilities/openapi-inspect",{document},ctl.signal);
      if(ctl.signal.aborted) return;
      if(result.executionAuthorized!==false) throw Error();
      setPreview(result);
      setPhase("idle");
    } catch { if(!ctl.signal.aborted) setPhase("error"); }
  }
  return <section className="catalog">
    <h3>OpenAPI 3.x</h3>
    <p className="muted small" id="openapi-help">{t("market.inspect")}</p>
    <input className="input" type="file" accept=".json,application/json" aria-label="OpenAPI JSON"
      aria-describedby="openapi-help" onChange={e=>void inspect(e.currentTarget.files?.[0])}/>
    <div role="status">{phase==="wait"?t("catalog.loading"):phase==="error"?t("market.invalid"):
      preview ? t("market.summary",{n:preview.operations.length, rejected:preview.unsupported.length}) : null}</div>
    {preview && <ul>
      {preview.operations.map(op=><li key={op.method+op.path}><code dir="ltr">{op.method.toUpperCase()} {op.path}</code>
        {op.parameters.map(p=>p.name+(p.required?"*":"")).join(", ")}</li>)}
      {preview.unsupported.map((op,i)=><li key={i}><code dir="ltr">{op.method} {op.path}</code>{op.reason}</li>)}
    </ul>}
  </section>;
}
