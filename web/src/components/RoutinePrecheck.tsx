import { useEffect, useId, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Routine } from "../types";
import { Icon, Spinner } from "./Icon";
import { ErrorNote } from "./ui";

/**
 * Routines économes (server routineprecheck.ts, docs/ROUTINES-ECONOMES.md): a check before a scheduled routine wakes the
 * model. « Toujours » (no check), « Seulement s'il y a du nouveau » (no code), or a short script run on the bot's own
 * computer — if the last line it prints is `sklubot: rien`, the run is skipped (« Sautée : rien à faire »), zero tokens.
 * « Essayer » runs the check now without recording anything. Only for scheduled routines.
 */
type Kind = "none" | "new" | "script";
export interface Precheck { kind: Kind; script: string; timeoutSec: number; skipped: number; savedTokens: number; lastAt: number | null; lastResult: string; scriptAvailable: boolean }
interface Tried { skip: boolean; why: string; output?: string }

const SCRIPT_MAX = 4000;
const EXAMPLE = 'if [ -z "$(ls -A ~/files/entrants 2>/dev/null)" ]; then\n  echo "sklubot: rien"\nelse\n  ls ~/files/entrants\nfi';

export function RoutinePrecheck({ r, startOpen }: { r: Routine; startOpen?: boolean }) {
  const t = useT();
  const ids = { kind: useId(), script: useId(), timeout: useId() };
  const [open, setOpen] = useState(!!startOpen);
  const [saved, setSaved] = useState<Precheck | null>(null);
  const [form, setForm] = useState<Pick<Precheck, "kind" | "script" | "timeoutSec"> | null>(null);
  const [busy, setBusy] = useState<"save" | "try" | null>(null);
  const [tried, setTried] = useState<Tried | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let dead = false;
    api<Precheck>("GET", `/routines/${enc(r.id)}/precheck`).then((p) => { if (!dead) { setSaved(p); setForm({ kind: p.kind, script: p.script, timeoutSec: p.timeoutSec }); } }, (e: unknown) => { if (!dead) setError(errText(e)); });
    return () => { dead = true; };
  }, [open, r.id]);
  if (r.trigger !== "cron") return null;
  const dirty = !!form && !!saved && (form.kind !== saved.kind || form.script !== saved.script || form.timeoutSec !== saved.timeoutSec);
  const save = async () => {
    if (!form) return;
    setBusy("save"); setError(null); setTried(null);
    try { const p = await api<Precheck>("PUT", `/routines/${enc(r.id)}/precheck`, form); setSaved(p); setForm({ kind: p.kind, script: p.script, timeoutSec: p.timeoutSec }); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(null); }
  };
  const tryNow = async () => {
    setBusy("try"); setError(null); setTried(null);
    try { setTried(await api<Tried>("POST", `/routines/${enc(r.id)}/precheck/try`)); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(null); }
  };
  return (
    <div className="routine-edit">
      <button type="button" className="link small" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="eye" size={12} /> {t("precheck.open")}{saved && saved.kind !== "none" ? ` · ${t(`precheck.kind.${saved.kind}`)}` : ""}
      </button>
      {open && (
        <form className="routine-edit-form" onSubmit={(e) => { e.preventDefault(); if (dirty && !busy) void save(); }}>
          {!form || !saved ? <p className="small muted"><Spinner size={11} /> {t("common.loading")}</p> : (
            <>
              <div className="field">
                <label className="field-label" htmlFor={ids.kind}>{t("precheck.label")}</label>
                <select id={ids.kind} className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })}>
                  <option value="none">{t("precheck.kind.none")}</option>
                  <option value="new">{t("precheck.kind.new")}</option>
                  <option value="script" disabled={!saved.scriptAvailable && saved.kind !== "script"}>{t("precheck.kind.script")}</option>
                </select>
                <p className="field-hint">{t(`precheck.hint.${form.kind}`)}</p>
                {!saved.scriptAvailable && <p className="field-hint">{t("precheck.noComputer")}</p>}
              </div>
              {form.kind === "script" && (
                <>
                  <div className="field">
                    <label className="field-label" htmlFor={ids.script}>{t("precheck.script")}</label>
                    <textarea id={ids.script} className="input precheck-script" rows={6} spellCheck={false} maxLength={SCRIPT_MAX} value={form.script} placeholder={EXAMPLE} onChange={(e) => setForm({ ...form, script: e.target.value })} />
                    <p className="field-hint">{t("precheck.convention")}</p>
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor={ids.timeout}>{t("precheck.timeout")}</label>
                    <input id={ids.timeout} className="input input-small precheck-timeout" type="number" inputMode="numeric" min={1} max={120} value={form.timeoutSec}
                      onChange={(e) => setForm({ ...form, timeoutSec: Math.min(120, Math.max(1, Number(e.target.value) || 1)) })} />
                  </div>
                </>
              )}
              {saved.skipped > 0 && <PrecheckSavings p={saved} />}
              {tried && (
                <div className="precheck-tried" role="status">
                  <p className="small"><strong>{t(tried.skip ? "precheck.triedSkip" : "precheck.triedRun")}</strong> — {tried.why}</p>
                  {tried.output && <pre className="precheck-output">{tried.output}</pre>}
                </div>
              )}
            </>
          )}
          <ErrorNote>{error}</ErrorNote>
          <div className="row-end">
            {saved && saved.kind !== "none" && (
              <button type="button" className="btn btn-small btn-ghost" disabled={!!busy || dirty} title={dirty ? t("precheck.saveFirst") : undefined} onClick={() => void tryNow()}>
                {busy === "try" ? <><Spinner size={12} /> {t("precheck.trying")}</> : t("precheck.try")}
              </button>
            )}
            <span className="spacer" />
            <button type="submit" className="btn btn-small btn-primary" disabled={!dirty || !!busy}>
              {busy === "save" ? <><Spinner size={12} /> {t("routineEdit.saving")}</> : t("routineEdit.save")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** « 12 passages sautés · environ 48 000 tokens économisés » (tokens only when they could be measured). */
export function PrecheckSavings({ p }: { p: Pick<Precheck, "skipped" | "savedTokens"> }) {
  const t = useT();
  const locale = useStore((s) => s.locale);
  return (
    <p className="small muted precheck-savings"><Icon name="eye" size={12} />
      <span>{t("precheck.skippedCount", { n: p.skipped })}{p.savedTokens > 0 && <> · {t("precheck.savedTokens", { tokens: p.savedTokens.toLocaleString(locale) })}</>}</span></p>
  );
}

/** The savings line under a routine's history (shown once a run was skipped by its pre-check). */
export function RoutineSavings({ r }: { r: Routine }) {
  const tick = useStore((s) => s.routineTicks[r.botId] ?? 0);
  const [p, setP] = useState<Precheck | null>(null);
  useEffect(() => {
    if (r.trigger !== "cron") return;
    let dead = false;
    api<Precheck>("GET", `/routines/${enc(r.id)}/precheck`).then((x) => { if (!dead) setP(x); }, () => undefined);
    return () => { dead = true; };
  }, [r.id, r.trigger, tick]);
  return p && p.skipped > 0 ? <PrecheckSavings p={p} /> : null;
}
