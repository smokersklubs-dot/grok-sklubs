import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { dateTime } from "../lib/format";
import { Icon } from "./Icon";
import { Empty, ErrorNote, Loading } from "./ui";
import "./SecretMasking.css";

/**
 * Settings → « Masquage des secrets » (magpie audit item 5, docs/audits/AUDIT-MAGPIE.md lines 52 and 54). What the
 * last-moment masking (server/src/secretmask.ts) kept from the models for this account: kind, which bot, when — never the
 * value. « Essayer » shows what a text would look like for the model; « Ne jamais masquer » and « Bloquer » act on one
 * value (kept on the server as a keyed hash), and a whole kind can be blocked.
 */
type Kind = "vault" | "key" | "token" | "password" | "private-key" | "email";
const KINDS: Kind[] = ["vault", "key", "token", "password", "private-key", "email"];
interface Found { kind: Kind; hash: string; placeholder: string; blocked: boolean; hint: string }
interface State {
  settings: { emails: boolean; blockKinds: Kind[] };
  rules: { id: string; action: "allow" | "block"; kind: Kind; hint: string; createdAt: number }[];
  events: { id: number; botId: string | null; kind: Kind; action: "masked" | "blocked"; count: number; at: number }[];
  week: Partial<Record<Kind, number>>;
  bots: Record<string, string>;
}
const kindKey = (k: Kind) => `mask.kind.${k}` as Key;

export function SecretMaskingSection() {
  const t = useT();
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [tried, setTried] = useState<{ masked: string; found: Found[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<State>("GET", "/secret-masking").then(setState, (e) => setError(errText(e))); }, []);
  const run = async (fn: () => Promise<State | void>) => {
    setBusy(true); setError(null);
    try { const s = await fn(); if (s) setState(s); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  if (!state) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const week = KINDS.reduce((n, k) => n + (state.week[k] ?? 0), 0);
  const toggleBlock = (k: Kind, on: boolean) => run(() => api<State>("PUT", "/secret-masking", { blockKinds: on ? [...state.settings.blockKinds, k] : state.settings.blockKinds.filter((x) => x !== k) }));
  const rule = (f: Found, action: "allow" | "block") => run(async () => {
    const s = await api<State>("POST", "/secret-masking/rules", { hash: f.hash, action, kind: f.kind, hint: f.hint });
    setTried(null);
    return s;
  });
  return (
    <>
      <h2>{t("settings.section.masking")}</h2>
      <p className="muted small">{t("mask.intro")}</p>
      <div className="callout" role="status"><Icon name="shield" size={16} /><span>{week ? t("mask.week", { n: week }) : t("mask.weekNone")}</span></div>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>

      <h3 className="pane-heading">{t("mask.tryHeading")}</h3>
      <form className="mask-try" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void run(async () => { setTried(await api("POST", "/secret-masking/try", { text })); }); }}>
        <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("mask.tryPlaceholder")} aria-label={t("mask.tryHeading")} spellCheck={false} autoComplete="off" data-1p-ignore="" data-lpignore="true" />
        <button type="submit" className="btn btn-small" disabled={busy || !text.trim()}>{t(busy ? "common.working" : "mask.try")}</button>
      </form>
      {tried && (
        <div className="mask-result">
          <p className="field-label">{t("mask.modelSees")}</p>
          <pre className="mask-preview">{tried.masked}</pre>
          {tried.found.length === 0 ? <p className="muted small">{t("mask.nothing")}</p> : (
            <ul className="list">
              {tried.found.map((f) => (
                <li key={f.hash} className="list-row is-card mask-found">
                  <span className="list-row-text">
                    <span className="list-row-title">{t(kindKey(f.kind))} <code>{f.placeholder}</code></span>
                    <span className="list-row-sub">{f.hint ? t("mask.hint", { hint: f.hint }) : ""}{f.blocked ? ` · ${t("mask.wouldBlock")}` : ""}</span>
                  </span>
                  {f.kind !== "vault" && <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void rule(f, "allow")}>{t("mask.never")}</button>}
                  <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={() => void rule(f, "block")}>{t("mask.block")}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <h3 className="pane-heading">{t("mask.kindsHeading")}</h3>
      <p className="muted small">{t("mask.kindsIntro")}</p>
      <div className="mask-kinds">
        {KINDS.map((k) => (
          <label key={k} className="check-row">
            <input type="checkbox" checked={state.settings.blockKinds.includes(k)} disabled={busy} onChange={(e) => void toggleBlock(k, e.target.checked)} />
            <span>{t("mask.blockKind", { kind: t(kindKey(k)) })}</span>
          </label>
        ))}
        <label className="check-row">
          <input type="checkbox" checked={state.settings.emails} disabled={busy} onChange={(e) => void run(() => api<State>("PUT", "/secret-masking", { emails: e.target.checked }))} />
          <span>{t("mask.emails")}</span>
        </label>
      </div>

      <h3 className="pane-heading">{t("mask.rulesHeading")}</h3>
      {state.rules.length === 0 ? <p className="muted small">{t("mask.noRules")}</p> : (
        <ul className="list">
          {state.rules.map((r) => (
            <li key={r.id} className="list-row is-card">
              <Icon name={r.action === "block" ? "close" : "check"} size={16} />
              <span className="list-row-text">
                <span className="list-row-title">{t(r.action === "block" ? "mask.ruleBlock" : "mask.ruleNever", { kind: t(kindKey(r.kind)) })}</span>
                <span className="list-row-sub">{r.hint ? t("mask.hint", { hint: r.hint }) : ""}</span>
              </span>
              <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void run(() => api<State>("DELETE", `/secret-masking/rules/${enc(r.id)}`))}>{t("common.delete")}</button>
            </li>
          ))}
        </ul>
      )}

      <h3 className="pane-heading">{t("mask.eventsHeading")}</h3>
      {state.events.length === 0 ? <Empty icon="shield" title={t("mask.noEvents")} /> : (
        <ul className="list mask-events">
          {state.events.map((e) => (
            <li key={e.id} className="list-row">
              <Icon name={e.action === "blocked" ? "alert" : "lock"} size={14} />
              <span className="list-row-text">
                <span className="list-row-title">{t(e.action === "blocked" ? "mask.eventBlocked" : "mask.eventMasked", { n: e.count, kind: t(kindKey(e.kind)) })}</span>
                <span className="list-row-sub">{(e.botId && state.bots[e.botId]) || t("mask.noBot")} · {dateTime(e.at)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
