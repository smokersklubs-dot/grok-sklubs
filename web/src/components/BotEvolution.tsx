import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { relTime } from "../lib/format";
import type { Bot } from "../types";

/**
 * « Intelligence et évolution » (server/src/evolution.ts, chantier 9 of the 2026-12-20 learning plan): what this bot
 * learned from its own work and how it fares — lessons tied to their proof, kept « à valider » until the owner answers
 * (a rejected one is never shown to the bot again); its methods with reads, failures and « à revoir »; and every kept
 * version of its settings, each one restorable (the text it replaces is kept in turn). Same look as the Identity tab.
 */
interface Lesson { id: number; goalId: string; outcome: "success" | "failure"; objective: string; reason: string; nextSteps: string; lesson: string; proof: string; status: "proposed" | "accepted" | "rejected"; at: number }
interface Method { id: string; name: string; uses: number; failures: number; failsSinceSave: number; recentFailures: string[]; state: string; needsRevision: boolean }
interface Version { id: string; createdAt: number; undoneAt: number | null; fields: string[] }
interface Evolution { lessons: Lesson[]; counts: { success30: number; failure30: number; proposed: number; accepted: number }; skills: Method[]; skillCount: number; maxSkills: number; revisions: Version[] }

export function BotEvolution({ bot }: { bot: Bot }) {
  const t = useT();
  const [view, setView] = useState<Evolution | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setError("");
    api<Evolution>("GET", `/bots/${enc(bot.id)}/evolution`).then((v) => { if (live) setView(v); }, (e) => { if (live) setError(errText(e)); });
    return () => { live = false; };
  }, [bot.id, n]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await fn(); setN((x) => x + 1); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const answer = (id: number, status: Lesson["status"]) => act(() => api("PATCH", `/work-lessons/${id}`, { status }));
  const restore = (id: string) => act(() => api("POST", `/bots/${enc(bot.id)}/revisions/${enc(id)}/restore`, { side: "before" }));

  if (!view) return <div className="settings-pane">{error ? <p className="error-text" role="alert">{error}</p> : <p className="muted">{t("common.loading")}</p>}</div>;
  const shown = view.lessons.filter((l) => l.status !== "rejected");
  return (
    <div className="settings-pane identity-pane">
      <p className="field-hint">{t("evolution.hint")}</p>
      <div className="identity-strip" aria-label={t("botSettings.tab.evolution")}>
        <span className="chip">{t("evolution.strip.success", { n: view.counts.success30 })}</span>
        <span className="chip">{t("evolution.strip.failure", { n: view.counts.failure30 })}</span>
        <span className="chip">{t("evolution.strip.proposed", { n: view.counts.proposed })}</span>
        <span className="chip">{t("evolution.strip.methods", { n: view.skillCount, max: view.maxSkills })}</span>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}

      <h4 className="identity-h">{t("evolution.lessons.title")}</h4>
      {shown.length === 0 ? <p className="field-hint">{t("evolution.lessons.empty")}</p> : shown.map((l) => (
        <div key={l.id} className="identity-proposal">
          <p className="identity-proposal-head">
            <strong>{l.objective}</strong> — {t(l.outcome === "success" ? "evolution.outcome.success" : "evolution.outcome.failure")} · {relTime(l.at)} · <span className="chip">{t(l.status === "accepted" ? "evolution.status.accepted" : "evolution.status.proposed")}</span>
          </p>
          {l.lesson && <p>{l.lesson}</p>}
          {l.reason && <p className="field-hint">{t("evolution.reason", { text: l.reason })}</p>}
          {l.proof && <p className="field-hint">{t("evolution.proof", { text: l.proof })}</p>}
          <div className="identity-actions">
            {l.status !== "accepted" && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void answer(l.id, "accepted")}>{t("evolution.accept")}</button>}
            <button type="button" className="btn btn-small" disabled={busy} onClick={() => void answer(l.id, "rejected")}>{t("evolution.reject")}</button>
          </div>
        </div>
      ))}

      <h4 className="identity-h">{t("evolution.methods.title")}</h4>
      {view.skills.length === 0 ? <p className="field-hint">{t("evolution.methods.empty")}</p> : (
        <ul className="identity-list">
          {view.skills.map((m) => (
            <li key={m.id}>
              <strong>{m.name}</strong> — {t("evolution.methods.line", { uses: m.uses, failures: m.failures })}
              {m.needsRevision && <> · <span className="chip">{t("evolution.methods.revise", { n: m.failsSinceSave })}</span></>}
              {m.state === "archived" && <> · <span className="chip">{t("evolution.methods.archived")}</span></>}
            </li>
          ))}
        </ul>
      )}

      <h4 className="identity-h">{t("evolution.versions.title")}</h4>
      {view.revisions.length === 0 ? <p className="field-hint">{t("evolution.versions.empty")}</p> : view.revisions.map((v) => (
        <div key={v.id} className="identity-actions">
          <span className="grow">{relTime(v.createdAt)} — {v.fields.join(", ")}{v.undoneAt ? ` · ${t("evolution.versions.undone")}` : ""}</span>
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void restore(v.id)}>{t("evolution.versions.restore")}</button>
        </div>
      ))}
    </div>
  );
}
