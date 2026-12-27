import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { BotJob, Card } from "../types";
import { Icon } from "./Icon"; import { NativeTerminalPanel } from "./NativeTerminalPanel";

/* ---------- Goal mode: the goal card (agent/goals.ts) ---------- */

type GoalCard = Extract<Card, { type: "goal" }>;

export function GoalCardView({ card, botId }: { card: GoalCard; botId: string }) {
  const t = useT();
  const own = useStore((s) => !s.bots[botId]?.access);
  const live = useStore((s) => s.live[botId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const act = async (action: "pause" | "resume" | "stop" | "accept" | "decline") => {
    setBusy(action);
    setError(null);
    try { await api("POST", `/bots/${enc(botId)}/goals/${enc(card.goalId)}`, { action }); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(null); }
  };
  const active = card.status === "active";
  const working = active && !!live?.running && !card.waiting;
  const pct = Math.min(100, Math.round((card.rounds / Math.max(1, card.maxRounds)) * 100));
  const resumable = card.status === "paused" || card.status === "limit" || card.status === "blocked";
  const long = (card.objective.length > 220);
  return (
    <div className={`card goal-card is-${card.status}`}>
      <div className="card-head">
        <span className={`logo-tile is-goal is-${card.status}`} aria-hidden="true"><Icon name="target" size={18} /></span>
        <div className="card-head-text">
          <p className="card-title">{t(card.status === "proposed" ? "goal.proposedTitle" : "goal.title")}</p>
          <p className="card-sub">
            <span className={`chip goal-state is-${card.status}`}>{t(working ? "goal.working" : card.review ? "goal.status.review" : (`goal.status.${card.status}` as Key))}</span>
            {card.status !== "proposed" && card.status !== "declined" && <> <span className="goal-rounds">{t("goal.rounds", { n: card.rounds, max: card.maxRounds })}</span></>}
          </p>
        </div>
      </div>
      <p className={`goal-objective ${long && !open ? "is-clamped" : ""}`}>{card.objective}</p>
      {long && <button type="button" className="link goal-more" onClick={() => setOpen((v) => !v)}>{t(open ? "task.less" : "task.more")}</button>}
      {card.status !== "proposed" && card.status !== "declined" && (
        <div className="goal-bar" role="progressbar" aria-valuemin={0} aria-valuemax={card.maxRounds} aria-valuenow={card.rounds} aria-label={t("goal.rounds", { n: card.rounds, max: card.maxRounds })}>
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
      {active && card.waiting && <p className="goal-line is-waiting"><Icon name="hand" size={13} /> {t(`goal.waiting.${card.waiting}` as Key)}</p>}
      {card.summary && card.status !== "complete" && <p className="goal-line"><span className="muted">{t("goal.last")}</span> {card.summary}</p>}
      {card.status === "complete" && (
        <div className="goal-done">
          {card.summary && <p>{card.summary}</p>}
          {card.evidence && <p className="goal-evidence"><span className="muted">{t("goal.evidence")}</span> {card.evidence}</p>}
        </div>
      )}
      {card.reason && !card.review && card.status !== "complete" && card.status !== "active" && <p className="goal-line is-reason"><Icon name="info" size={13} /> {card.reason}</p>}
      {card.criteria && card.criteria.length > 0 && (
        <div className="goal-criteria">
          <p className="muted">{t("goal.criteria")}</p>
          <ol>
            {card.criteria.map((c, i) => (
              <li key={i} className={c.evidence ? "is-met" : undefined}>
                <span>{c.evidence ? "✓ " : ""}{c.text}</span>
                {c.evidence && <span className="goal-criterion-evidence"> — {c.evidence}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {own && (
        <div className="card-actions">
          {card.status === "proposed" && (
            <>
              <button type="button" className="btn btn-ghost" disabled={busy !== null} onClick={() => void act("decline")}>{t("goal.decline")}</button>
              <span className="spacer" />
              <button type="button" className="btn btn-accent" disabled={busy !== null} onClick={() => void act("accept")}><Icon name="play" size={13} /> {t(busy === "accept" ? "common.working" : "goal.accept")}</button>
            </>
          )}
          {(active || resumable) && (
            <>
              <button type="button" className="btn btn-small btn-ghost-danger" disabled={busy !== null} onClick={() => void act("stop")}><Icon name="stop" size={12} /> {t("goal.stop")}</button>
              <span className="spacer" />
              {active && <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void act("pause")}><Icon name="pause" size={13} /> {t("goal.pause")}</button>}
              {resumable && <button type="button" className={`btn btn-small ${card.review ? "" : "btn-accent"}`} disabled={busy !== null} onClick={() => void act("resume")}><Icon name="play" size={12} /> {t(card.status === "limit" ? "goal.resumeMore" : "goal.resume")}</button>}
              {card.review && <button type="button" className="btn btn-small btn-accent" disabled={busy !== null} onClick={() => void act("accept")}><Icon name="check" size={12} /> {t(busy === "accept" ? "common.working" : "goal.approve")}</button>}
            </>
          )}
        </div>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
  );
}

/* ---------- Background jobs on the bot's computer (jobs.ts), in the computer panel ---------- */

const minutes = (from: number, to: number | null) => Math.max(0, Math.round(((to ?? Date.now()) - from) / 60_000));

/** `withTerminal`: false in Developer Studio, which shows the terminal in its own panel (never twice). */
export function JobsList({ botId, withTerminal = true }: { botId: string; withTerminal?: boolean }) {
  const account=useStore(s=>s.user?.id);
  const own=useStore(s=>!!s.bots[botId]&&!s.bots[botId]?.access);
  return account&&own?<ScopedJobsList key={account+":"+botId} account={account} botId={botId} withTerminal={withTerminal}/>:null;
}
function ScopedJobsList({botId,account,withTerminal}:{botId:string;account:string;withTerminal:boolean}) {
  const t=useT();
  const [list, setList] = useState<BotJob[] | null>(null);
  const [selected,setSelected]=useState("");
  const scoped=async<T,>(method:string,path:string,body?:unknown,signal?:AbortSignal):Promise<T>=>{
    if(useStore.getState().user?.id!==account)throw Error("Account changed.");
    const result=await api<T>(method,path,body,signal,account);
    if(useStore.getState().user?.id!==account)throw Error("Account changed.");
    return result;
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ac=new AbortController();let pending=false;
    const load = async () => {if(pending||ac.signal.aborted)return;pending=true;try{const r=await scoped<{jobs:BotJob[]}>("GET",`/bots/${enc(botId)}/jobs`,undefined,ac.signal);if(!ac.signal.aborted)setList(r.jobs);}catch{/* retry on next visible poll */}finally{pending=false;}};
    void load();
    const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void load();},5000);
    return ()=>{ac.abort();window.clearInterval(timer);};
  }, [botId,account]);
  const stop = async (id: string) => {
    setBusy(id);
    setError(null);
    try { setList((await scoped<{ jobs: BotJob[] }>("POST", `/bots/${enc(botId)}/jobs/${enc(id)}/stop`)).jobs); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(null); }
  };
  // Running jobs, then the last few that ended in the past day.
  const shown = (list ?? []).filter((j) => j.status === "running" || (j.endedAt ?? 0) > Date.now() - 86_400_000).slice(0, 6);
  const terminal = withTerminal ? <NativeTerminalPanel key={botId} botId={botId}/> : null;
  if (!shown.length) return terminal;
  return (<>
    <div className="jobs" aria-label={t("jobs.title")}>
      <p className="jobs-head"><Icon name="terminal" size={13} /> {t("jobs.title")}</p>
      <ul className="jobs-list">
        {shown.map((j) => (
          <li key={j.id} className={`job is-${j.status}`}>
            <span className={`dot-inline ${j.status === "running" ? "dot-step-running" : ""}`} aria-hidden="true" />
            <span className="job-text">
              <code className="job-cmd truncate" title={j.command}>{j.command}</code>
              <span className="job-sub">
                {t(`jobs.status.${j.status}` as Key, { code: j.exitCode ?? "?" })} · {t("jobs.minutes", { n: minutes(j.startedAt, j.endedAt) })}{j.note ? ` · ${j.note}` : ""}
              </span>
            </span>
            <button type="button" className="btn btn-small" aria-expanded={selected===j.id} onClick={()=>setSelected(current=>current===j.id?"":j.id)}>{t("terminal.output")}</button>
            {j.status === "running" && (
              <button type="button" className="btn btn-small btn-ghost-danger" disabled={busy !== null} onClick={() => void stop(j.id)} aria-label={t("jobs.stopLabel", { id: j.id })}>
                <Icon name="stop" size={11} /> {t(busy === j.id ? "common.working" : "jobs.stop")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {selected && shown.some(j=>j.id===selected) && <JobOutput key={selected} botId={botId} account={account} jobId={selected}/>}
      {error && <p className="card-error" role="alert">{error}</p>}
    </div>
    {terminal}
  </>);
}

/** A separate, read-only view of agent jobs, with one request at a time and no client cache. */
function JobOutput({botId,account,jobId}:{botId:string;account:string;jobId:string}) {
  const t=useT();
  const [view,setView]=useState<{available:boolean;output:string;size:number}|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    const ac=new AbortController();let pending=false;
    const load=async()=>{
      if(pending||ac.signal.aborted||useStore.getState().user?.id!==account)return;
      pending=true;
      try{
        const r=await api<{available:boolean;output:string;size:number}>("GET",`/bots/${enc(botId)}/jobs/${enc(jobId)}/output`,undefined,ac.signal,account);
        if(!ac.signal.aborted&&useStore.getState().user?.id===account){setView(r);setError("");}
      }catch(e){if(!ac.signal.aborted){setView(null);setError(errText(e));}}
      finally{pending=false;}
    };
    void load();
    const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void load();},3000);
    return()=>{ac.abort();window.clearInterval(timer);};
  },[botId,account,jobId]);
  return <section className="dev-terminal" aria-label={t("terminal.output")}>
    {error?<p role="alert" className="card-error">{error}</p>:!view?<p className="muted">{t("common.loading")}</p>:!view.available?<p className="muted">{t("localTools.status.unavailable")}</p>:<>
      <p className="muted wb-small">{jobId} · {Math.min(view.size,20000)} / {view.size} B</p>
      <pre aria-label={t("terminal.output")} style={{maxHeight:280,overflow:"auto",whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{view.output||" "}</pre>
    </>}
  </section>;
}
