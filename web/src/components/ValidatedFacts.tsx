import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { shortDate } from "../lib/format";
import { useStore } from "../store";
import type { Claim, ClaimsCard, Fact, FactCategory } from "../types";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote, Loading, Toggle } from "./ui";
import "./ValidatedFacts.css";

/**
 * « Faits validés » (server facts.ts, claimcheck.ts, agent/facttools.ts):
 *  - ValidatedFactsSection: Réglages → Pages. The account's facts (certifications, figures, client references, awards,
 *    guarantees…): proposals from the bots to validate, validated facts, retracted ones; add, correct, validate, retract,
 *    remove; the claims-check switch; a box to test a text.
 *  - ClaimsCardView: the card under a bot's marketing content whose claims no validated fact backs. The owner validates
 *    one as a fact (with its source) or dismisses the card. The claims are flagged, never removed.
 */
/**
 * Réglages → Pages, scrolled to « Faits validés » (focus on its heading). The section sits under the long brand charter:
 * opened at the top, a phone showed only the charter and the owner could not find the facts the card sends them to.
 */
export function openValidatedFacts(): void {
  useStore.getState().openAppSettings("pages");
  const until = performance.now() + 3000;
  const find = () => {
    const heading = document.querySelector<HTMLElement>(".app-settings-content section.facts .pane-heading");
    if (heading) { heading.scrollIntoView({ block: "start" }); heading.focus({ preventScroll: true }); return; }
    if (performance.now() < until) requestAnimationFrame(find);
  };
  requestAnimationFrame(find);
}

const CATEGORIES: readonly FactCategory[] = ["certification", "figure", "reference", "award", "guarantee", "superlative", "origin", "environment", "history", "other"];
const catKey = (c: FactCategory) => `facts.cat.${c}` as Key;

type Draft = { text: string; category: FactCategory; source: string };
const EMPTY: Draft = { text: "", category: "certification", source: "" };

function FactForm({ draft, onChange, onSubmit, busy, submitLabel, extra }: { draft: Draft; onChange: (d: Draft) => void; onSubmit: () => void; busy: boolean; submitLabel: string; extra?: ReactNode }) {
  const t = useT();
  const id = useId();
  return (
    <form className="facts-form" onSubmit={(e: FormEvent) => { e.preventDefault(); if (draft.text.trim().length >= 3) onSubmit(); }}>
      <label className="small facts-form-text-label" htmlFor={`${id}t`}>{t("facts.text")}</label>
      <input id={`${id}t`} className="input facts-form-text" value={draft.text} maxLength={400} placeholder={t("facts.textPlaceholder")} onChange={(e) => onChange({ ...draft, text: e.target.value })} />
      <label className="small" htmlFor={`${id}c`}>{t("facts.category")}</label>
      <select id={`${id}c`} className="input" value={draft.category} onChange={(e) => onChange({ ...draft, category: e.target.value as FactCategory })}>
        {CATEGORIES.map((c) => <option key={c} value={c}>{t(catKey(c))}</option>)}
      </select>
      <label className="small" htmlFor={`${id}s`}>{t("facts.source")}</label>
      <input id={`${id}s`} className="input" value={draft.source} maxLength={400} placeholder={t("facts.sourcePlaceholder")} onChange={(e) => onChange({ ...draft, source: e.target.value })} />
      <div className="facts-form-actions">
        <button type="submit" className="btn btn-small btn-primary" disabled={busy || draft.text.trim().length < 3}>{submitLabel}</button>
        {extra}
      </div>
    </form>
  );
}

function FactRow({ fact, scope, onSaved, onRemoved }: { scope: string; fact: Fact; onSaved: (f: Fact) => void; onRemoved: (id: string) => void }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ text: fact.text, category: fact.category, source: fact.source });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (method: "POST" | "PUT" | "DELETE", path: string, body?: unknown) => {
    setBusy(true); setError(null);
    try {
      if (method === "DELETE") { await api("DELETE", path + scope); onRemoved(fact.id); return; }
      const r = await api<{ fact: Fact }>(method, path + scope, body);
      onSaved(r.fact); setEditing(false);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const base = `/facts/${encodeURIComponent(fact.id)}`;
  const by = fact.proposedBy.kind === "bot" ? t("facts.byBot", { bot: fact.proposedBy.botName }) : t("facts.byYou");
  return (
    <li className={`facts-item is-${fact.status}`}>
      {editing ? (
        <FactForm draft={draft} onChange={setDraft} busy={busy}
          submitLabel={t(fact.status === "proposed" ? "facts.validate" : "facts.save")}
          onSubmit={() => void act("POST", `${base}/validate`, draft).then(() => undefined)}
          extra={<>
            {fact.status === "proposed" && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act("PUT", base, draft)}>{t("facts.saveOnly")}</button>}
            <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => { setEditing(false); setDraft({ text: fact.text, category: fact.category, source: fact.source }); }}>{t("common.cancel")}</button>
          </>} />
      ) : (
        <>
          <div className="facts-item-main">
            <p className="facts-item-text">{fact.text}</p>
            <p className="facts-item-meta">
              <span className="chip">{t(catKey(fact.category))}</span>
              <span>{by}</span>
              {fact.status === "validated" && fact.validatedAt && <span>· {t("facts.validatedOn", { date: shortDate(fact.validatedAt) })}</span>}
              {fact.status === "proposed" && <span>· {t("facts.proposedOn", { date: shortDate(fact.createdAt) })}</span>}
              {fact.status === "retracted" && fact.retractedAt && <span>· {t("facts.retractedOn", { date: shortDate(fact.retractedAt) })}</span>}
            </p>
            {fact.source ? <p className="facts-item-source"><Icon name="clip" size={12} /> {fact.source}</p> : fact.status !== "retracted" && <p className="facts-item-source is-missing">{t("facts.noSource")}</p>}
          </div>
          <div className="facts-item-actions">
            {fact.status === "proposed" && <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => void act("POST", `${base}/validate`, {})}><Icon name="check" size={13} /> {t("facts.validate")}</button>}
            {fact.status === "retracted" && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act("POST", `${base}/validate`, {})}><Icon name="undo" size={13} /> {t("facts.restore")}</button>}
            {fact.status !== "retracted" && <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => setEditing(true)}><Icon name="edit" size={13} /> {t("facts.edit")}</button>}
            {fact.status === "validated" && <ConfirmButton className="btn btn-small btn-ghost" label={t("facts.retract")} confirmLabel={t("facts.retractConfirm")} onConfirm={() => act("POST", `${base}/retract`)} />}
            {fact.status !== "validated" && <ConfirmButton className="btn btn-small btn-ghost-danger" icon="trash" ariaLabel={t("facts.remove")} label={t("facts.remove")} confirmLabel={t("facts.removeConfirm")} busyLabel="…" onConfirm={() => act("DELETE", base)} />}
          </div>
        </>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </li>
  );
}

function CheckBox({ scope }: { scope: string }) {
  const t = useT();
  const id = useId();
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ claims: Claim[]; marketing: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { setResult(await api<{ claims: Claim[]; marketing: boolean }>("POST", "/facts/check" + scope, { text })); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  const bad = result?.claims.filter((c) => !c.supported).length ?? 0;
  return (
    <details className="facts-check">
      <summary>{t("facts.checkTitle")}</summary>
      <form onSubmit={run} className="facts-check-form">
        <label className="small" htmlFor={`${id}x`}>{t("facts.checkHint")}</label>
        <textarea id={`${id}x`} className="input" rows={3} value={text} maxLength={20000} onChange={(e) => { setText(e.target.value); setResult(null); }} />
        <div><button type="submit" className="btn btn-small" disabled={busy || !text.trim()}>{t(busy ? "common.working" : "facts.checkRun")}</button></div>
      </form>
      <ErrorNote>{error}</ErrorNote>
      {result && (
        <div className="facts-check-result" role="status">
          <p className="small">{result.claims.length === 0 ? t("facts.checkNone") : t("facts.checkSummary", { n: result.claims.length, bad })}{!result.marketing && result.claims.length > 0 ? ` ${t("facts.checkNotMarketing")}` : ""}</p>
          <ul className="facts-claims">
            {result.claims.map((c, i) => (
              <li key={i} className={`facts-claim ${c.supported ? "is-ok" : "is-bad"}`}>
                <Icon name={c.supported ? "check" : "alert"} size={14} />
                <span className="facts-claim-text">{c.text}</span>
                <span className="chip">{t(catKey(c.kinds[0] ?? "other"))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}

export function ValidatedFactsSection({ scope = "" }: { scope?: string }) {
  const t = useT();
  const id = useId();
  const tick = useStore((s) => s.pagesTick);
  const [list, setList] = useState<Fact[] | null>(null);
  const [checkOn, setCheckOn] = useState(true);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    api<{ facts: Fact[]; checkClaims: boolean }>("GET", "/facts" + scope).then((r) => { if (dead) return; setList(r.facts ?? []); setCheckOn(r.checkClaims !== false); }, (e) => !dead && (setError(errText(e)), setList([])));
    return () => { dead = true; };
  }, [tick, scope]);
  const saved = (f: Fact) => setList((cur) => (cur ?? []).some((x) => x.id === f.id) ? (cur ?? []).map((x) => (x.id === f.id ? f : x)) : [f, ...(cur ?? [])]);
  const removed = (fid: string) => setList((cur) => cur?.filter((x) => x.id !== fid) ?? null);
  const add = async () => {
    setBusy(true); setError(null);
    try { const r = await api<{ fact: Fact }>("POST", "/facts" + scope, draft); saved(r.fact); setDraft({ ...EMPTY, category: draft.category }); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  const toggle = async (on: boolean) => {
    setCheckOn(on); setError(null);
    try { const r = await api<{ checkClaims: boolean }>("PUT", "/facts-settings", { checkClaims: on }); setCheckOn(r.checkClaims); } catch (err) { setCheckOn(!on); setError(errText(err)); }
  };
  const group = (status: Fact["status"]) => (list ?? []).filter((f) => f.status === status);
  const proposed = group("proposed"), validated = group("validated"), retracted = group("retracted");
  const rowsOf = (fs: Fact[]) => <ul className="facts-list">{fs.map((f) => <FactRow key={f.id} fact={f} scope={scope} onSaved={saved} onRemoved={removed} />)}</ul>;
  return (
    <section className="facts" aria-labelledby={`${id}h`}>
      <h3 className="pane-heading" id={`${id}h`} tabIndex={-1}>{t("facts.title")}</h3>
      <p className="muted small">{t("facts.hint")}</p>
      <div className="facts-toggle">
        <div><p className="facts-toggle-label">{t("facts.checkClaims")}</p><p className="field-hint">{t("facts.checkClaimsHint")}</p></div>
        <Toggle checked={checkOn} onChange={(v) => void toggle(v)} label={t("facts.checkClaims")} disabled={list === null} />
      </div>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {!list && <Loading />}
      {list && proposed.length > 0 && (
        <div className="facts-group is-proposed">
          <p className="facts-group-title"><Icon name="bell" size={13} /> {t("facts.groupProposed", { n: proposed.length })}</p>
          {rowsOf(proposed)}
        </div>
      )}
      {list && (
        <div className="facts-group">
          <p className="facts-group-title">{t("facts.groupValidated", { n: validated.length })}</p>
          {validated.length ? rowsOf(validated) : <p className="muted small">{t("facts.empty")}</p>}
        </div>
      )}
      {list && retracted.length > 0 && (
        <details className="facts-group">
          <summary className="facts-group-title">{t("facts.groupRetracted", { n: retracted.length })}</summary>
          {rowsOf(retracted)}
        </details>
      )}
      <div className="facts-add">
        <p className="facts-group-title">{t("facts.addTitle")}</p>
        <FactForm draft={draft} onChange={setDraft} onSubmit={() => void add()} busy={busy} submitLabel={t("facts.add")} />
      </div>
      <CheckBox scope={scope} />
    </section>
  );
}

/* ---------- The card under flagged marketing content ---------- */

export function ClaimsCardView({ card, botId, seq }: { card: ClaimsCard; botId: string; seq: number }) {
  const t = useT();
  const own = useStore((s) => !s.bots[botId]?.access);
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ text: string; source: string }>({ text: "", source: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const post = async (body: Record<string, unknown>) => {
    setBusy(true); setError(null);
    try { await api("POST", `/bots/${encodeURIComponent(botId)}/rows/${seq}/claims`, body); setOpen(null); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const pending = card.status === "pending";
  const left = card.claims.filter((c) => !c.validated).length + Math.max(0, card.total - card.claims.length);
  return (
    <div className={`card claims-card ${pending ? "is-pending" : ""}`}>
      <div className="card-head">
        <span className="logo-tile is-warn" aria-hidden="true"><Icon name="shield" size={18} /></span>
        <div className="card-head-text">
          <p className="card-title">{t("claims.title")}</p>
          <p className="card-sub">{t("claims.sub", { n: left, where: card.where })}</p>
        </div>
      </div>
      <ul className="facts-claims">
        {card.claims.map((c, i) => (
          <li key={i} className={`facts-claim ${c.validated ? "is-ok" : "is-bad"}`}>
            <Icon name={c.validated ? "check" : "alert"} size={14} />
            <span className="facts-claim-text">{c.text}</span>
            <span className="chip">{t(catKey(c.kinds[0] ?? "other"))}</span>
            {pending && own && !c.validated && open !== i && <button type="button" className="link small" onClick={() => { setOpen(i); setDraft({ text: c.text, source: "" }); }}>{t("claims.validate")}</button>}
            {c.validated && <span className="small claims-validated">{t("claims.validated")}</span>}
            {open === i && (
              <form className="claims-validate" onSubmit={(e) => { e.preventDefault(); void post({ action: "validate", index: i, text: draft.text, source: draft.source }); }}>
                <label className="small" htmlFor={`cv${seq}-${i}t`}>{t("claims.factText")}</label>
                <input id={`cv${seq}-${i}t`} className="input" value={draft.text} maxLength={400} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
                <label className="small" htmlFor={`cv${seq}-${i}s`}>{t("facts.source")}</label>
                <input id={`cv${seq}-${i}s`} className="input" value={draft.source} maxLength={400} placeholder={t("facts.sourcePlaceholder")} onChange={(e) => setDraft({ ...draft, source: e.target.value })} />
                <div className="facts-form-actions">
                  <button type="submit" className="btn btn-small btn-primary" disabled={busy || draft.text.trim().length < 3}><Icon name="check" size={13} /> {t("claims.confirm")}</button>
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => setOpen(null)}>{t("common.cancel")}</button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
      {card.total > card.claims.length && <p className="muted small">{t("claims.more", { n: card.total - card.claims.length })}</p>}
      {pending ? (
        <>
          <p className="card-reason">{t("claims.reason")}</p>
          {own && (
            <div className="card-actions">
              <button type="button" className="btn" onClick={openValidatedFacts}><Icon name="shield" size={15} /> {t("claims.open")}</button>
              <span className="spacer" />
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void post({ action: "dismiss" })}>{t("claims.dismiss")}</button>
            </div>
          )}
          {error && <p className="card-error" role="alert">{error}</p>}
        </>
      ) : (
        <p className={`card-outcome is-${card.status === "done" ? "allowed" : "denied"}`}>
          <Icon name={card.status === "done" ? "check" : "close"} size={14} />
          {t(card.status === "done" ? "claims.done" : "claims.dismissed")}
        </p>
      )}
    </div>
  );
}
