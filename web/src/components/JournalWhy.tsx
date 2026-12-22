import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { relTime } from "../lib/format";
import { promptPartTitle } from "../lib/promptparts";
import { ErrorNote, Loading } from "./ui";
import "./JournalWhy.css";

/**
 * L137 « Pourquoi ? » on a line of the detailed journal (server agent/turnknow.ts): what allowed the action, the
 * owner's last words before it, and what the bot knew at that moment (its notes, the parts of its instructions).
 */
interface Why {
  entry: { decision: string; quote: string; reason: string; botName: string };
  userWords: { text: string; at: number } | null;
  knew: { at: number; parts: { title: string; chars: number }[]; notes: string[] } | null;
}

export function WhyButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const t = useT();
  return <button type="button" className="btn btn-ghost btn-small journal-why-btn" aria-expanded={open} onClick={onToggle}>{t("journal.why")}</button>;
}

export function JournalWhy({ id }: { id: number }) {
  const t = useT();
  const [w, setW] = useState<Why | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    api<Why>("GET", `/journal/${id}/why`).then((r) => !dead && setW(r), (e) => !dead && setError(errText(e)));
    return () => { dead = true; };
  }, [id]);
  return (
    <div className="journal-why" role="row">
      <div role="cell">
        <ErrorNote>{error}</ErrorNote>
        {!w && !error && <Loading />}
        {w && (
          <>
            <p><strong>{t("journal.why.allowed")}</strong> {t(`journal.d.${w.entry.decision}` as Key)}{w.entry.quote ? ` — « ${w.entry.quote} »` : w.entry.reason ? ` — ${w.entry.reason}` : ""}</p>
            <p><strong>{t("journal.why.words")}</strong> {w.userWords ? <>« {w.userWords.text} » <span className="muted">({relTime(w.userWords.at)})</span></> : <span className="muted">{t("journal.why.noWords")}</span>}</p>
            {w.knew ? (
              <details>
                <summary>{t("journal.why.knew", { name: w.entry.botName, n: w.knew.notes.length, parts: w.knew.parts.length })}</summary>
                {w.knew.notes.length > 0 ? <ul className="journal-why-notes">{w.knew.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : <p className="muted small">{t("journal.why.noNotes")}</p>}
                <p className="muted small">{t("journal.why.parts")} {w.knew.parts.map((p) => promptPartTitle(p.title, t)).join(" · ")}</p>
              </details>
            ) : <p className="muted small">{t("journal.why.noSnapshot")}</p>}
          </>
        )}
      </div>
    </div>
  );
}

/** Server journalask.ts JournalAnswer (the entries are the journal's own lines). */
interface JournalAnswer {
  question: string; period: "today" | "yesterday" | "week" | "month" | "default"; bot: string | null; decision: string | null; kinds: string[]; words: string[];
  matched: number; byDecision: Record<string, number>; cited: { id: number; at: number; botName: string; label: string; tool: string; decision: string; quote: string; reason: string }[];
}

/**
 * « Demander au journal », next to « Pourquoi ? »: a free question about the journal, answered from its lines only
 * (server journalask.ts — read-only, no model, nothing changed); the answer gives the counts and cites the lines (#123).
 */
export function JournalAsk() {
  const t = useT();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<JournalAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    if (!question.trim()) return;
    setBusy(true); setError(null);
    try { setAnswer((await api<{ answer: JournalAnswer }>("POST", "/journal/ask", { question })).answer); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const parts = answer ? Object.entries(answer.byDecision).sort((a, b) => b[1] - a[1]).map(([d, n]) => `${n} ${t(`journal.d.${d}` as Key)}`).join(", ") : "";
  return (
    <section className="journal-ask" aria-labelledby="journal-ask-title">
      <h3 id="journal-ask-title" className="pane-heading">{t("journalx.title")}</h3>
      <form className="journal-ask-row" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <input className="input" value={question} maxLength={300} placeholder={t("journalx.placeholder")} aria-label={t("journalx.title")} onChange={(e) => setQuestion(e.target.value)} />
        <button type="submit" className="btn btn-small" disabled={busy || !question.trim()}>{t(busy ? "common.loading" : "journalx.ask")}</button>
      </form>
      <ErrorNote>{error}</ErrorNote>
      {answer && (
        <div className="journal-ask-answer" role="status">
          <p>{answer.matched === 0 ? t("journalx.none", { period: t(`journalx.p.${answer.period}`) }) : t("journalx.found", { n: answer.matched, period: t(`journalx.p.${answer.period}`), parts })}{answer.bot ? ` ${t("journalx.bot", { name: answer.bot })}` : ""}</p>
          {answer.cited.length > 0 && <ol>{answer.cited.map((e) => (
            <li key={e.id}><span className="journal-cite">#{e.id}</span> <span className="muted">{relTime(e.at)} · {e.botName}</span> — {e.label || e.tool} <span className="muted">({t(`journal.d.${e.decision}` as Key)}{e.quote ? ` · « ${e.quote} »` : ""})</span></li>
          ))}</ol>}
          {answer.matched > answer.cited.length && <p className="muted small">{t("journalx.more", { n: answer.matched - answer.cited.length })}</p>}
          <p className="muted small">{t("journalx.readOnly")}</p>
        </div>
      )}
    </section>
  );
}
