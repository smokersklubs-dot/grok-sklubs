import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { tn, useT } from "../i18n";
import { useStore } from "../store";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";
import "./TeamAskPolicy.css";

/**
 * « Qui peut demander quoi à qui » (Settings → Team, under TeamAskPolicy): the rule read out for every pair of bots
 * (server agent/askmatrix.ts, GET /team/ask-matrix — the same check the bots go through). A table on a wide screen
 * (rows: who asks, columns: whom), one card per bot on a phone. `revision` reloads it after a change above.
 */
interface Cell { ok: boolean; via: string | null }
export interface AskMatrixView {
  mode: "open" | "hierarchy";
  bots: { id: string; name: string; sectionId: string | null; lead: boolean; primary: boolean }[];
  cells: Record<string, Record<string, Cell>>;
  maxHelpers: number; queued: number;
}

export function TeamAskMatrix({ revision = 0, initial }: { revision?: number; /** Gallery: a fixed state, no server call. */ initial?: AskMatrixView }) {
  const t = useT();
  const all = useStore((s) => s.bots);
  const [m, setM] = useState<AskMatrixView | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (initial) return;
    let dead = false;
    api<AskMatrixView>("GET", "/team/ask-matrix").then((v) => { if (!dead) setM(v); }, (e) => { if (!dead) setError(errText(e)); });
    return () => { dead = true; };
  }, [revision, initial]);
  if (!m || !Array.isArray(m.bots)) return <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>; // an answer without the matrix (an older server) shows nothing
  const name = (id: string | null) => m.bots.find((b) => b.id === id)?.name ?? t("teamAsk.matrix.main");
  const avatar = (id: string, nm: string) => { const b = all[id]; return <Avatar shape={b?.shape ?? "circle"} color={b?.color ?? "blue"} character={b?.character} name={nm} size={22} />; };
  const tag = (b: AskMatrixView["bots"][number]) => b.primary ? t("teamAsk.matrix.mainTag") : b.lead ? t("teamAsk.matrix.leadTag") : "";
  const cellText = (c: Cell | undefined) => !c || c.ok ? t("teamAsk.matrix.yes") : t("teamAsk.matrix.via", { name: name(c.via) });

  return (
    <section className="team-ask-matrix" aria-labelledby="team-ask-matrix-title">
      <p className="action-title" id="team-ask-matrix-title">{t("teamAsk.matrix.title")}</p>
      <p className="muted small">{t(m.mode === "open" ? "teamAsk.matrix.openHint" : "teamAsk.matrix.hierarchyHint")}</p>
      {m.bots.length < 2 ? <p className="muted small">{t("teamAsk.matrix.alone")}</p> : (
        <>
          <div className="team-ask-table-wrap" tabIndex={0} role="region" aria-label={t("teamAsk.matrix.title")}>
            <table className="team-ask-table">
              <caption className="sr-only">{t("teamAsk.matrix.caption")}</caption>
              <thead>
                <tr><th scope="col"><span className="muted small">{t("teamAsk.matrix.corner")}</span></th>{m.bots.map((b) => <th key={b.id} scope="col"><span className="team-ask-who">{avatar(b.id, b.name)}<span>{b.name}</span></span></th>)}</tr>
              </thead>
              <tbody>
                {m.bots.map((from) => (
                  <tr key={from.id}>
                    <th scope="row"><span className="team-ask-who">{avatar(from.id, from.name)}<span>{from.name}{tag(from) && <span className="muted small"> · {tag(from)}</span>}</span></span></th>
                    {m.bots.map((to) => {
                      if (to.id === from.id) return <td key={to.id} className="is-self" aria-label={t("teamAsk.matrix.self")}>—</td>;
                      const c = m.cells[from.id]?.[to.id];
                      return <td key={to.id} className={c && !c.ok ? "is-via" : "is-ok"}>{c && !c.ok ? <span className="team-ask-via" title={cellText(c)}><Icon name="chevronRight" size={12} /><span className="sr-only">{cellText(c)}</span><span aria-hidden="true">{name(c.via)}</span></span> : <><Icon name="check" size={13} /><span className="sr-only">{cellText(c)}</span></>}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="team-ask-cards">
            {m.bots.map((from) => {
              const others = m.bots.filter((b) => b.id !== from.id);
              const direct = others.filter((to) => m.cells[from.id]?.[to.id]?.ok !== false);
              const through = others.filter((to) => m.cells[from.id]?.[to.id]?.ok === false);
              return (
                <li key={from.id} className="team-ask-card">
                  <span className="team-ask-who">{avatar(from.id, from.name)}<strong>{from.name}</strong>{tag(from) && <span className="muted small">{tag(from)}</span>}</span>
                  <span className="small">{direct.length ? t("teamAsk.matrix.asks", { names: direct.map((b) => b.name).join(", ") }) : t("teamAsk.matrix.asksNobody")}</span>
                  {through.map((to) => <span key={to.id} className="small muted">{t("teamAsk.matrix.throughLine", { to: to.name, via: name(m.cells[from.id][to.id].via) })}</span>)}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="muted small">{t("teamAsk.matrix.what")}</p>
      <p className="muted small">{t("teamAsk.matrix.queue", { n: m.maxHelpers })}{m.queued > 0 && ` ${tn("teamAsk.matrix.queued", m.queued)}`}</p>
    </section>
  );
}
