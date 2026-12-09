import { lazy, Suspense, useEffect, useRef, useState } from "react";
const TerminalSnapshot = lazy(() => import("./TerminalSnapshot"));
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
type View = { enabled: boolean; online: boolean; sessions: string[]; id?: string; output?: string; styledOutput?: string; unavailable?: boolean };

export function NativeTerminalPanel({ botId }: { botId: string }) {
  const t = useT();
  const base = "/bots/" + enc(botId) + "/terminals";
  const [view, setView] = useState<View | null>(null);
  const [selected, setSelected] = useState("");
  const [output, setOutput] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const request = useRef(false);
  useEffect(() => {
    active.current = true;
    const ac = new AbortController();
    api<View>("GET", base, undefined, ac.signal).then(r => { if (!ac.signal.aborted) setView(r); }).catch(() => {});
    return () => { active.current = false; ac.abort(); };
  }, [base]);
  const act = async (work: () => Promise<void>) => {
    if (request.current) return;
    request.current = true; setBusy(true); setError("");
    try { await work(); } catch (e) { if (active.current) setError(errText(e)); }
    finally { request.current = false; if (active.current) setBusy(false); }
  };
  const path = (id: string) => base + "/" + enc(id);
  const capture = async (id: string) => {
    const r = await api<View>("GET", path(id));
    if (active.current) { setView(r); setOutput(r.styledOutput ?? r.output ?? ""); setSelected(id); }
  };
  if (!view?.enabled) return null;
  return <section className="jobs" aria-label={t("terminal.title")}>
    <p className="jobs-head">{t("terminal.title")}</p>
    <p className="muted wb-small">{t("terminal.limit")}</p>
    <div className="wb-card-actions">
      <button type="button" className="btn btn-small" disabled={busy || view.unavailable || view.sessions.length >= 4} onClick={() => void act(async () => {
        const r = await api<View>("POST", base); if (active.current) { setView(r); setDraft(""); } if (r.id) await capture(r.id);
      })}>{t("terminal.new")}</button>
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act(async () => {
        const r = await api<View>("GET", base);
        if (!active.current) return;
        setView(r);
        if (r.sessions.includes(selected)) await capture(selected); else { setSelected(""); setOutput(""); setDraft(""); }
      })}>{t("terminal.refresh")}</button>
    </div>
    {view.unavailable && <p className="card-error" role="alert">{t("terminal.unavailable")}</p>}
    {!view.online && <p className="muted">{t("terminal.offline")}</p>}
    <select aria-label={t("terminal.select")} value={selected} disabled={busy} onChange={e => {
      const id=e.target.value; setSelected(id); setOutput(""); setDraft(""); if(id) void act(() => capture(id));
    }}>
      <option value="">{t("terminal.select")}</option>
      {view.sessions.map(id => <option key={id} value={id}>{id.slice(0, 12)}</option>)}
    </select>
    {selected && view.sessions.includes(selected) && <>
      <Suspense fallback={<pre aria-label={t("terminal.output")}>{output.replace(/\x1b\[[0-9;:]{0,64}m/g, "") || " "}</pre>}>
        <TerminalSnapshot key={selected} output={output} label={t("terminal.output")}/>
      </Suspense>
      <form onSubmit={e => { e.preventDefault(); const text=draft; if(!text.trim()) return; void act(async () => {
        await api("POST", path(selected)+"/input", {text}); if(active.current) setDraft(""); await capture(selected);
      }); }}>
        <input aria-label={t("terminal.input")} placeholder={t("terminal.input")} autoComplete="off" spellCheck={false} value={draft} maxLength={4096} onChange={e=>setDraft(e.target.value)} disabled={busy}/>
        <button type="submit" className="btn btn-small" disabled={busy || !draft.trim()}>{t("terminal.paste")}</button>
      </form>
      <div className="wb-card-actions">
        {["Enter","C-c","Tab","Up","Down","BSpace"].map(key => <button key={key} type="button" className="btn btn-small" disabled={busy} onClick={()=>void act(async()=>{ await api("POST",path(selected)+"/input",{key}); await capture(selected); })}>{key}</button>)}
        <button type="button" className="btn btn-small btn-ghost-danger" disabled={busy} onClick={()=>void act(async()=>{const r=await api<View>("DELETE",path(selected));if(active.current){setView(r);setSelected("");setOutput("");setDraft("");}})}>{t("terminal.close")}</button>
      </div>
    </>}
    {error && <p role="alert" className="card-error">{error}</p>}
  </section>;
}
