import { useCallback, useEffect, useRef, useState } from "react";
import { DIMENSIONS, type Coaching, type Evolution, type MethodImpact, type Period } from "../../../server/src/clientshared/evolution";
import { api, enc, errText } from "../api";
import { intlLocale, useT } from "../i18n";
import type { Bot } from "../types";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { EvolutionHistory } from "./EvolutionHistory";
import { ErrorNote, Loading } from "./ui";
import "./CompanionEvolution.css";

function Results({ title, data }: { title: string; data: Period }) {
  const t = useT();
  return <div className="evo-period">
    <strong>{title}</strong>
    <p>{data.total ? t("evolution.results", { done:data.completed, total:data.total, approved:data.reviewed }) : t("evolution.nodata")}</p>
    {data.total > 0 && <meter min={0} max={data.total} value={data.completed} aria-label={title} />}
    {data.averageSeconds !== null && <small>{t("evolution.mean", { seconds:data.averageSeconds })}</small>}
  </div>;
}

export function MethodResults({ methods, withdraw }: { methods: MethodImpact[]; withdraw?: (m: MethodImpact) => void }) {
  const t = useT();
  const [selected, setSelected] = useState<string>();
  if (!methods.length) return null;
  return <div className="evo-methods">
    <h3>{t("evolution.methods")}</h3>
    <p className="muted small">{t("evolution.compare")}</p>
    {methods.map(m => <article key={m.id} className="evo-method">
      <p>{m.text}</p>
      <div className="evo-periods">
        <Results title={t("evolution.before")} data={m.before} />
        <Results title={t("evolution.after")} data={m.after} />
      </div>
      {!m.enabled ? <small>{t("evolution.disabled")}</small> : withdraw && (
        selected === m.revision ? <div className="row-gap">
          <button type="button" className="btn btn-small" onClick={()=>{setSelected(undefined);withdraw(m);}}>{t("evolution.confirm")}</button>
          <button type="button" className="btn btn-small btn-ghost" onClick={()=>setSelected(undefined)}>{t("common.cancel")}</button>
        </div> : <button type="button" className="btn btn-small" onClick={()=>setSelected(m.revision)}>{t("evolution.withdraw")}</button>
      )}
    </article>)}
  </div>;
}

export function CompanionEvolution({ bot }: { bot: Bot }) {
  const t = useT();
  const [data,setData] = useState<Evolution>();
  const [draft,setDraft] = useState<Coaching>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const request = useRef(0);
  const load = useCallback(async (action?: Coaching | MethodImpact)=>{
    const seq = ++request.current;
    setBusy(true);
    setError("");
    try {
      const path = "/bots/" + enc(bot.id) + "/evolution";
      const r = !action ? await api<Evolution>("GET", path + "?view=profile")
        : "focus" in action ? await api<Evolution>("PATCH",path,action)
        : await api<Evolution>("POST",path+"/methods/"+enc(action.id)+"/withdraw",{revision:action.revision});
      if (request.current !== seq) return;
      setData(r);
      setDraft(r.profile);
      if (action) useStore.getState().showToast(t("common.saved"));
    } catch (e) { if (request.current===seq) setError(errText(e)); }
    finally { if (request.current===seq) setBusy(false); }
  },[bot.id,t]);
  useEffect(()=>{void load();return ()=>{request.current++;};},[load]);
  const dirty = draft && data && (draft.focus!==data.profile.focus || draft.version!==data.profile.version);
  return <section className="home-section agent-section evo" id="agent-evolution" aria-labelledby="agent-evolution-h" aria-busy={busy}>
    <header className="home-section-head">
      <h2 id="agent-evolution-h" tabIndex={-1}><Icon name="chart" size={17}/>{t("agentp.section.evolution")}</h2>
      <button type="button" className="btn btn-small btn-ghost" aria-label={t("evolution.reload")} title={t("evolution.reload")} disabled={busy} onClick={()=>load()}><Icon name="refresh" size={15}/></button>
    </header>
    {error && <ErrorNote>{error}</ErrorNote>}
    {!data && busy && <Loading/>}
    {data && draft && <>
      <p className="muted">{t("evolution.owner",{name:bot.name})}</p>
      <div className="evo-periods">
        <Results title={t("evolution.stats")} data={data.current}/>
        <Results title={t("evolution.previous")} data={data.previous}/>
      </div>
      <h3>{t("evolution.dimension")}</h3>
      <p className="muted small">{t("evolution.indicators")}</p>
      <fieldset disabled={busy} className="evo-picker">
        <legend>{t("evolution.focus")}</legend>
        <div className="evo-grid">
          {DIMENSIONS.map(d => <label key={d} className={"evo-choice" + (draft.focus===d ? " is-focus" : "")}>
            <input type="radio" name={"focus-"+bot.id} checked={draft.focus===d} onChange={()=>setDraft({...draft,focus:d})}/>
            <span><strong>{t(`evolution.${d}`)}</strong><small>{t(`evolution.detail.${d}`, {n:data.counts[d]})}</small></span>
          </label>)}
        </div>
        <label className="evo-reset"><input type="radio" name={"focus-"+bot.id} checked={draft.focus===null} onChange={()=>setDraft({...draft,focus:null})}/>{t("evolution.default")}</label>
        <div className="evo-foot">
          <label>{t("evolution.version")}
            <select value={draft.version} onChange={e=>setDraft({...draft,version:e.target.value==="1"?1:2})}>
              <option value="2">{t("evolution.context")}</option><option value="1">{t("evolution.base")}</option>
            </select>
          </label>
          <button type="button" className="btn btn-small btn-primary" disabled={!dirty} onClick={()=>load(draft)}>{t("common.save")}</button>
        </div>
        <p className="muted small">{t("evolution.private")}</p>
      </fieldset>
      <div className="row-gap">
        <button type="button" className="btn btn-small" onClick={()=>useStore.getState().openBotSettings(bot.id,"memories")}><Icon name="book" size={14}/>{t("agentp.memoryOpen",{name:bot.name})}</button>
        <small>{t("evolution.confirmed",{n:data.confirmed})}</small>
      </div>
      {(["skills","shared","habits","wait"] as const).map((label,i)=>{
        const list = [data.learned,data.shared,data.habits,data.approvals][i];
        return list.length ? <details className="evo-list" key={label}>
          <summary>{t(`evolution.${label}`)} · {list.length}</summary>
          <ul>{list.map((line,j)=><li key={j}>{line}</li>)}</ul>
        </details> : null;
      })}
      <button type="button" className="btn btn-small" onClick={()=>useStore.getState().openBotSettings(bot.id,"evolution")}>{t("evolution.lessons.title")}</button>
      <MethodResults methods={data.methods} withdraw={!busy && !dirty ? m=>void load(m) : undefined}/>
      <h3>{t("evolution.timeline")}</h3>
      {!data.milestones.length && <p className="muted small">{t("evolution.empty")}</p>}
      <ol className="evo-events">
        {data.milestones.map(({kind,at},index)=><li key={index}>
          <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString(intlLocale(),{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})}</time>
          <span>{t(`evolution.event.${kind}`)}</span>
        </li>)}
      </ol>
      <EvolutionHistory bot={bot} onRestored={()=>{ if (!dirty) void load(); }}/>
    </>}
  </section>;
}
