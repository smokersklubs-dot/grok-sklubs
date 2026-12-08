import { useCallback, useEffect, useState } from "react";
import { api, ApiError, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import "../styles/learning-center.css";

/**
 * « Centre d'apprentissage » (server learningcenter.ts): the owner's own Qwen, at night — the day's know-how cards to
 * accept or dismiss, and the day's exam with its curve. Shown in « Bilan de la semaine » to the owner and operators only
 * (another account gets 403: nothing is shown).
 */
export interface ExamDay { day: string; total: number; answered: number; passed: number; meanLatencyMs: number | null; categories: Record<string, { answered: number; passed: number }> }
export interface KnowHowCard { id: string; botId: string; botName: string; text: string; evidence: string[]; status: string; day: string; at: number }
export interface LearningView { qwen: string; running: boolean; lastRun: { at: number; state: string } | null; examTotal: number; exam: ExamDay[]; cards: KnowHowCard[] }

const CATEGORIES = ["reasoning", "comprehension", "memory", "planning", "tools", "computer", "verification", "security", "recovery", "behavior"] as const;
const READY = new Set(["ready", "busy"]);
/** « 8 décembre » in the page's language. */
const niceDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(document.documentElement.lang || undefined, { day: "numeric", month: "long" });
const QWEN_STATES = new Set(["unreachable", "no_token", "unauthorized", "invalid", "off"]);

const toast = (e: unknown) => useStore.getState().showToast(typeof e === "string" ? e : errText(e));

export function LearningCenter({ data }: { data?: LearningView }) {
  const t = useT();
  const [view, setView] = useState<LearningView | null>(data ?? null);
  const [hidden, setHidden] = useState(false);
  const [starting, setStarting] = useState(false);
  const load = useCallback(() => {
    if (data) return;
    api<LearningView>("GET", "/learning").then(setView, (e) => { if (e instanceof ApiError && e.status === 403) setHidden(true); else toast(e); });
  }, [data]);
  useEffect(load, [load]);
  if (hidden || !view) return null;
  const usable = READY.has(view.qwen);
  const run = async () => {
    setStarting(true);
    try { await api("POST", "/learning/run"); toast(t("learn.started")); window.setTimeout(load, 4000); } catch (e) { toast(e); }
    setStarting(false);
  };
  const answer = async (id: string, accept: boolean) => {
    try { await api("POST", `/learning/cards/${id}`, { accept }); if (accept) toast(t("learn.accepted")); load(); } catch (e) { toast(e); }
  };
  const latest = view.exam[0];
  const days = [...view.exam].slice(0, 14).reverse();
  const pct = (d: ExamDay) => Math.round((d.passed / Math.max(1, d.total)) * 100);
  return (
    <section className="learn" aria-labelledby="learn-title">
      <header className="learn-head">
        <div>
          <h4 id="learn-title">{t("learn.title")}</h4>
          <p className="muted wb-small">{t("learn.intro")}</p>
        </div>
        <button type="button" className="btn btn-small" disabled={!usable || view.running || starting} onClick={() => void run()}>
          {t(view.running || starting ? "learn.running" : "learn.runNow")}
        </button>
      </header>
      {!usable && <p className="learn-state" role="status">{t((QWEN_STATES.has(view.qwen) ? `learn.qwen.${view.qwen}` : "learn.qwen.unreachable") as Key)}</p>}

      <div className="learn-block">
        <h5>{t("learn.examTitle", { n: view.examTotal })}</h5>
        {!latest ? <p className="muted wb-small">{t("learn.examNone")}</p> : (
          <div className="learn-exam">
            <div className="learn-score">
              <strong>{latest.passed}<span>/{latest.total}</span></strong>
              <span className="muted wb-small">{t("learn.examOf", { day: niceDay(latest.day) })}{latest.answered < latest.total ? ` · ${t("learn.examPartial", { n: latest.answered })}` : ""}</span>
            </div>
            {days.length > 1 && (
              <ol className="learn-bars" aria-label={t("learn.curve")}>
                {days.map((d) => (
                  <li key={d.day} title={`${niceDay(d.day)} : ${d.passed}/${d.total}`}>
                    <span className="learn-bar" style={{ height: `${Math.max(4, pct(d))}%` }} />
                    <span className="sr-only">{niceDay(d.day)} : {d.passed}/{d.total}</span>
                  </li>
                ))}
              </ol>
            )}
            <ul className="learn-cats">
              {CATEGORIES.filter((c) => latest.categories[c]).map((c) => {
                const s = latest.categories[c];
                return <li key={c} className={s.passed < s.answered ? "is-weak" : ""}><span>{t(`learn.cat.${c}` as Key)}</span><strong>{s.passed}/{s.answered}</strong></li>;
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="learn-block">
        <h5>{t("learn.cardsTitle")}</h5>
        {!view.cards.length && <p className="muted wb-small">{t("learn.cardsNone")}</p>}
        {view.cards.map((c) => (
          <article key={c.id} className="chantier-section">
            <p><strong>{c.botName}</strong> — {c.text}</p>
            <p className="muted wb-small">{t("lessons.evidence")} : {c.evidence.join(" · ")}</p>
            <div className="chantier-actions">
              <button type="button" className="btn btn-small btn-primary" onClick={() => void answer(c.id, true)}>{t("lessons.accept")}</button>
              <button type="button" className="btn btn-small" onClick={() => void answer(c.id, false)}>{t("lessons.dismiss")}</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
