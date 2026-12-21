import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { t as tr } from "../i18n";
import { errText } from "../api";
import { useStore } from "../store";
import type { Story } from "../lib/studioStory";
import { adviceFor, applyQualityFix, editMessage, MAX_REQUEST, QUICK, type Advice } from "../lib/studioCompanion";
import { askBot } from "../lib/studioAsk";
import { Character } from "./Character";
import { Icon } from "./Icon";
import "./StudioCompanion.css";

type Phase = "idle" | "sent" | "working" | "done";
const keep = (key: string, on: boolean) => { try { localStorage.setItem(key, on ? "1" : "0"); } catch { /* private mode */ } };
const stored = (key: string): boolean | null => { try { const v = localStorage.getItem(key); return v === null ? null : v === "1"; } catch { return null; } };

/**
 * The bot's companion beside the montage: say what to change in plain words (« Raccourcis le début », « passe en
 * vertical pour TikTok »), tap a quick request, or follow its advice (a long shot, a hidden caption…). A request is one
 * message to the bot, which changes the montage with its studio tools; while it works the companion says so, and the
 * editor reloads the new version by itself. Advice that the studio can fix alone is one click, undone with « Annuler ».
 */
export function StudioCompanion({ bot, name, story, version, editable, phone, thread, onSeek, onChange }: {
  bot: string; name: string; story: Story; /** The version on screen: a new one after a request means the bot changed the montage. */ version: number; editable: boolean; phone?: boolean; thread?: number;
  onSeek: (time: number) => void; onChange: (story: Story) => void;
}) {
  const look = useStore(s => s.bots[bot]);
  const live = useStore(s => s.live[bot]);
  const rows = useStore(s => s.threads[bot]?.rows);
  // Open on a desktop, closed on a phone (the tracks need the room) until the owner chooses otherwise.
  const [chosen, setChosen] = useState<boolean | null>(() => stored("studio.companion"));
  const open = chosen ?? !phone;
  const [text, setText] = useState(""), [phase, setPhase] = useState<Phase>("idle"), [error, setError] = useState("");
  const [sentSeq, setSentSeq] = useState(0), [sentVersion, setSentVersion] = useState(version), [hidden, setHidden] = useState<string[]>([]), [more, setMore] = useState(false);
  const running = !!live?.running;
  const botName = look?.name ?? "";
  const input = useRef<HTMLInputElement>(null);
  const advice = useMemo(() => adviceFor(tr, story).filter(a => !hidden.includes(a.id)), [story, hidden]);
  // One tip at a time keeps the montage in view; « N autres conseils » shows the rest.
  const shown = more ? advice : advice.slice(0, 1);
  // sent → working (the bot started) → done (it stopped). A bot that answered before this page saw it start is done after a moment.
  useEffect(() => {
    if (phase === "sent" && running) setPhase("working");
    else if (phase === "working" && !running) setPhase("done");
  }, [phase, running]);
  useEffect(() => {
    if (phase !== "sent") return;
    const timer = setTimeout(() => setPhase(p => p === "sent" ? "done" : p), 20_000);
    return () => clearTimeout(timer);
  }, [phase]);
  const reply = useMemo(() => {
    if (phase !== "done" || !rows) return "";
    for (let i = rows.length - 1; i >= 0; i--) {
      const b = rows[i].body;
      if (rows[i].seq <= sentSeq) break;
      if (b.kind === "message" && b.role === "assistant" && !b.streaming && b.text.trim()) return b.text.trim().replace(/\s+/g, " ").slice(0, 280);
    }
    return "";
  }, [phase, rows, sentSeq]);
  const busy = phase === "sent" || phase === "working";
  async function send(request: string) {
    const words = request.trim().slice(0, MAX_REQUEST);
    if (!words || busy || !editable) return;
    setError(""); setPhase("sent");
    try {
      const row = await askBot(bot, editMessage(tr, { title: story.title, name, request: words }), { thread });
      setSentSeq(row.seq); setSentVersion(version); setText("");
    } catch (e) { setPhase("idle"); setError(errText(e)); }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void send(text); };
  const toggle = (next: boolean) => { setChosen(next); keep("studio.companion", next); };
  const take = (a: Advice) => {
    if (a.fix) { onChange(applyQualityFix(story, a.fix)); setHidden(h => [...h, a.id]); }
    else if (a.ask) void send(a.ask);
  };
  const face = look ? <Character bot={look} size={phone ? 30 : 36} label={null} state={busy ? "working" : "idle"} /> : <Icon name="sparkle" size={20} />;
  if (!open) return <div className="studio-companion is-closed" data-phone={phone || undefined}>
    <button type="button" className="studio-companion-open" onClick={() => toggle(true)} aria-expanded={false}>
      <span aria-hidden="true">{face}</span><span className="studio-companion-open-label">{tr("studio.companion.open", { name: botName })}</span>
      {!!advice.length && <b className="studio-companion-count" aria-label={tr("studio.companion.adviceCount", { count: advice.length })}>{advice.length}</b>}
    </button>
  </div>;
  return <section className="studio-companion" aria-label={tr("studio.companion.title", { name: botName })} data-phase={phase}>
    <div className="studio-companion-row">
      <span className="studio-companion-face" aria-hidden="true">{face}</span>
      <form className="studio-companion-form" onSubmit={submit}>
        <input ref={input} className="input" value={text} maxLength={MAX_REQUEST} disabled={!editable || busy}
          onChange={e => setText(e.target.value)} placeholder={tr("studio.companion.placeholder")} aria-label={tr("studio.companion.placeholder")} enterKeyHint="send" />
        <button type="submit" className="btn btn-primary btn-small" disabled={!editable || busy || !text.trim()}>{tr("studio.companion.send")}</button>
      </form>
      <button type="button" className="btn btn-small studio-companion-close" onClick={() => toggle(false)} aria-label={tr("studio.companion.close")} title={tr("studio.companion.close")}><Icon name="close" size={14} /></button>
    </div>
    {editable && <div className="studio-companion-quick" role="group" aria-label={tr("studio.companion.quick")}>
      {QUICK.map(id => <button key={id} type="button" className="btn btn-small" disabled={busy}
        onClick={() => void send(tr(`studio.companion.quick.${id}.ask` as Parameters<typeof tr>[0]))}>{tr(`studio.companion.quick.${id}` as Parameters<typeof tr>[0])}</button>)}
    </div>}
    <p className="studio-companion-status" role="status" aria-live="polite">
      {phase === "sent" && tr("studio.companion.sent", { name: botName })}
      {phase === "working" && (live?.caption || tr("studio.companion.working", { name: botName }))}
      {phase === "done" && (reply || tr(version !== sentVersion ? "studio.companion.done" : "studio.companion.unchanged", { name: botName }))}
    </p>
    {error && <p className="studio-companion-error" role="alert">{error}</p>}
    {!!advice.length && !busy && <ul className="studio-companion-advice" aria-label={tr("studio.companion.advice")}>
      {shown.map(a => <li key={a.id}>
        <span>{a.text}</span>
        <div className="studio-companion-actions">
          {a.kind !== "loudness" && a.kind !== "slideshow" && <button type="button" className="btn btn-small" onClick={() => onSeek(a.time)}>{tr("studio.companion.see")}</button>}
          {(a.fix || a.ask) && editable && <button type="button" className="btn btn-small btn-primary" onClick={() => take(a)}>
            {a.fix ? tr(`studio.quality.fix.${a.fix}` as Parameters<typeof tr>[0]) : tr("studio.companion.fixIt", { name: botName })}</button>}
          <button type="button" className="btn btn-small" onClick={() => setHidden(h => [...h, a.id])} aria-label={tr("studio.companion.dismiss")}>×</button>
        </div>
      </li>)}
      {!more && advice.length > 1 && <li className="studio-companion-more"><button type="button" className="btn btn-small" onClick={() => setMore(true)}>{tr("studio.companion.more", { count: advice.length - 1 })}</button></li>}
    </ul>}
  </section>;
}
