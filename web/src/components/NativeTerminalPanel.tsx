import { lazy, Suspense, useEffect, useRef, useState } from "react";
const TerminalSnapshot = lazy(() => import("./TerminalSnapshot"));
import { api as nativeApi, enc, errText } from "../api";
import { useStore } from "../store";
import { useT } from "../i18n";
import { openTerminalStream } from "../lib/native-terminal-stream";
type View = { enabled: boolean; off?: "setting" | "hosted" | "shell" | "computer" | "bot" | null; online: boolean; sessions: string[]; id?: string; output?: string; styledOutput?: string; unavailable?: boolean; operationBlocked?: boolean; policy?: {limit:number;lifetimeSeconds:number} };

export function NativeTerminalPanel({ botId, showUnavailable=false }: { botId: string; showUnavailable?:boolean }) {
  const account=useStore(s=>s.user?.id);
  return account?<ScopedTerminalPanel key={account+":"+botId} botId={botId} account={account} showUnavailable={showUnavailable}/>:null;
}

function ScopedTerminalPanel({ botId, account, showUnavailable }: { botId: string; account:string; showUnavailable:boolean }) {
  const api=async<T=unknown>(method:string,path:string,body?:unknown,signal?:AbortSignal):Promise<T>=>{
    if(useStore.getState().user?.id!==account)throw Error("Account changed.");
    const result=await nativeApi<T>(method,path,body,signal,account);
    if(useStore.getState().user?.id!==account)throw Error("Account changed.");
    return result;
  };
  const t = useT();
  const base = "/bots/" + enc(botId) + "/terminals";
  const [view, setView] = useState<View | null>(null);
  const [profiles,setProfiles]=useState<{id:string;host:string;port:number;username:string}[]>([]);
  const [profile,setProfile]=useState("");
  const [launcher,setLauncher]=useState("");
  const [selected, setSelected] = useState("");
  const [output, setOutput] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const request = useRef(false);
  const stream = useRef<ReturnType<typeof openTerminalStream>|null>(null);
  const paused = useRef(false);
  const [connected,setConnected]=useState(false);
  const [reconnect,setReconnect]=useState(0);
  useEffect(()=>{
    setConnected(false);
    if(!selected||useStore.getState().user?.id!==account)return;
    const s=openTerminalStream(botId,selected,setOutput,setConnected);stream.current=s;
    return ()=>{stream.current=null;s.dispose();};
  },[botId,account,selected,reconnect]);
  useEffect(() => {
    active.current = true;
    const ac = new AbortController();
    api<View>("GET", base, undefined, ac.signal).then(r => { if (!ac.signal.aborted) { setView(r); if(r.online&&r.sessions.length)setSelected(current=>current||r.sessions[0]); } }).catch(e => { if (!ac.signal.aborted) setError(errText(e)); });
    api<{profiles:{id:string;host:string;port:number;username:string}[]}>("GET","/bots/"+enc(botId)+"/terminal-ssh-profiles",undefined,ac.signal).then(r=>{if(!ac.signal.aborted)setProfiles(r.profiles);}).catch(()=>{});
    return () => { active.current = false; ac.abort(); };
  }, [base,botId]);
  // HTTP actions are account-scoped and must not race this view's snapshot stream.
  // Wait only on read-only observations, never retry a mutation or a key.
  const prepareHttp = async () => {
    if (!active.current) throw Error("Terminal view closed.");
    if(!paused.current){paused.current=true;stream.current?.dispose();stream.current=null;setConnected(false);}
    for(let n=0;n<6;n++){
      if(!active.current)throw Error("Terminal view closed.");
      const r=await api<View>("GET",base);
      if(!active.current)throw Error("Terminal view closed.");
      if(!r.operationBlocked)return;
      await new Promise<void>(resolve=>window.setTimeout(resolve,300*(n+1)));
    }
    throw Error(t("terminal.operationBlocked"));
  };
  const act = async (work: () => Promise<void>) => {
    if (request.current) return;
    request.current = true; setBusy(true); setError("");
    try { await work(); } catch (e) { if (active.current) setError(errText(e)); }
    finally { request.current = false; const resume=paused.current;paused.current=false;if (active.current) { setBusy(false);if(resume)setReconnect(n=>n+1); } }
  };
  const path = (id: string) => base + "/" + enc(id);
  const capture = async (id: string) => {
    if (!active.current) return;
    const r = await api<View>("GET", path(id));
    if (active.current) { setView(r); setOutput(r.styledOutput ?? r.output ?? ""); setSelected(id); }
  };
  const input = async (value:{text:string}|{key:string})=>{
    if (!active.current || useStore.getState().user?.id!==account) throw Error("Terminal view closed.");
    const live=stream.current;
    if(live?.ready()) { await live.input(value); return; } // server sends the next observation; do not race it with HTTP
    await prepareHttp();
    await api("POST",path(selected)+"/input",value);
    // A confirmed HTTP input stays confirmed even if the follow-up observation fails.
    await capture(selected).catch(e=>{if(active.current)setError(errText(e));});
  };
  if (!view?.enabled) return error ? <p role="alert" className="card-error">{error}</p> : showUnavailable ? <p role="status" className="muted">{view ? (view.off ? t(`terminal.off.${view.off}`) : t("localTools.status.unavailable")) : t("common.loading")}</p> : null;
  const limit = view.policy?.limit ?? 4;
  const minutes = (view.policy?.lifetimeSeconds ?? 3600) / 60;
  const unavailable = !!view.unavailable || !!view.operationBlocked;
  return <section className="jobs dev-terminal" aria-label={t("terminal.title")}>
    <p className="jobs-head">{t("terminal.title")}</p>
    <p className="muted wb-small">{t("terminal.limit", {n: String(limit), minutes: String(Math.round(minutes * 100) / 100)})}</p>
    <div className="wb-card-actions">
      <button type="button" className="btn btn-small" disabled={busy || unavailable || view.sessions.length >= limit} onClick={() => void act(async () => {
        await prepareHttp();const r = await api<View>("POST", base); if (active.current) { setView(r); setDraft(""); } if (active.current && r.id) await capture(r.id);
      })}>{t("terminal.new")}</button>
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act(async () => {
        await prepareHttp();const r = await api<View>("GET", base);
        if (!active.current) return;
        setView(r);
        if (r.sessions.includes(selected)) { await capture(selected); } else { setSelected(""); setOutput(""); setDraft(""); }
      })}>{t("terminal.refresh")}</button>
    </div>
    {view.operationBlocked && <p className="card-error" role="alert">{t("terminal.operationBlocked")}</p>}
    {view.unavailable && <p className="card-error" role="alert">{t("terminal.unavailable")}</p>}
    {!view.online && !view.operationBlocked && <p className="muted">{t("terminal.offline")}</p>}
    <div className="wb-card-actions">
      <select aria-label="CLI" value={launcher} onChange={e=>setLauncher(e.target.value)} disabled={busy}>
        <option value="">CLI</option><option value="claude-code">Claude Code</option><option value="codex">Codex</option><option value="opencode">OpenCode</option>
      </select>
      <button type="button" className="btn btn-small" disabled={busy||!launcher||unavailable||view.sessions.length>=limit} onClick={()=>void act(async()=>{await prepareHttp();const r=await api<View>("POST",base+"/launch",{launcher});if(active.current){setView(r);setDraft("");}if(active.current&&r.id)await capture(r.id);})}>{t("terminal.new")} CLI</button>
    </div>
    {!!profiles.length && <div className="wb-card-actions">
      <select aria-label="SSH" value={profile} onChange={e=>setProfile(e.target.value)} disabled={busy}>
        <option value="">SSH</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.id} · {p.username}@{p.host}:{p.port}</option>)}
      </select>
      <button type="button" className="btn btn-small" disabled={busy||!profile||unavailable||view.sessions.length>=limit} onClick={()=>void act(async()=>{await prepareHttp();const r=await api<View>("POST",base+"/ssh",{profile});if(active.current){setView(r);setDraft("");}if(active.current&&r.id)await capture(r.id);})}>{t("terminal.new")} SSH</button>
    </div>}
    <select aria-label={t("terminal.select")} value={selected} disabled={busy} onChange={e => {
      const id=e.target.value; setOutput(""); setDraft(""); if(id) void act(async()=>{await prepareHttp();await capture(id);});else setSelected("");
    }}>
      <option value="">{t("terminal.select")}</option>
      {view.sessions.map(id => <option key={id} value={id}>{id.slice(0, 12)}</option>)}
    </select>
    {selected && view.sessions.includes(selected) && <>
      <Suspense fallback={<pre aria-label={t("terminal.output")}>{output.replace(/\x1b\[[0-9;:]{0,64}m/g, "") || " "}</pre>}>
        <TerminalSnapshot key={selected} output={output} label={t("terminal.output")}/>
        <span className="muted wb-small" aria-label="WebSocket">{connected ? "WS · live" : "HTTP"}</span>
      </Suspense>
      <form className="dev-terminal-input" onSubmit={e => { e.preventDefault(); const text=draft; if(!text.trim()) return; void act(async () => {
        await input({text}); if(active.current) setDraft("");
      }); }}>
        <input aria-label={t("terminal.input")} placeholder={t("terminal.input")} autoComplete="off" spellCheck={false} value={draft} maxLength={4096} onChange={e=>setDraft(e.target.value)} disabled={busy}/>
        <button type="submit" className="btn btn-small" disabled={busy || !draft.trim()}>{t("terminal.paste")}</button>
      </form>
      <div className="wb-card-actions">
        {["Enter","C-c","C-d","Tab","Up","Down","Left","Right","BSpace","Escape"].map(key => <button key={key} type="button" className="btn btn-small" disabled={busy} onClick={()=>void act(async()=>{ await input({key}); })}>{key}</button>)}
        <button type="button" className="btn btn-small btn-ghost-danger" disabled={busy} onClick={()=>void act(async()=>{await prepareHttp();const r=await api<View>("DELETE",path(selected));if(active.current){setView(r);setSelected("");setOutput("");setDraft("");}})}>{t("terminal.close")}</button>
      </div>
    </>}
    {error && <p role="alert" className="card-error">{error}</p>}
  </section>;
}
