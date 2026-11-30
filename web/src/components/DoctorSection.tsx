import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { intlLocale, t as tt, useT, type Key } from "../i18n";
import type { DoctorFinding, DoctorSeverity } from "../../../server/src/doctor";
import { pasteText } from "../../../server/src/doctor";
import { Icon } from "./Icon";
import { useStore } from "../store";
import "./DoctorSection.css";

/**
 * L153 Settings → « Docteur »: a read-only check (server doctor.ts / doctorroutes.ts, GET /doctor) — each line « OK » or
 * « À corriger » with what to do, the installation lines for the instance owner only. The models line comes from
 * GET /models (what the composer can use). « Copier le résumé » copies a text without any path, address, e-mail or secret.
 */
interface Build { version: string; commit: string; builtAt: string }
interface Report { findings: DoctorFinding[]; install: boolean; node: string | null; build?: Build }
/** « Cette version »: which build answers (server buildinfo.ts, the same as GET /api/health; docs/RECETTE.md). */
const short = (commit: string) => (commit === "unknown" ? "" : commit.slice(0, 7));

const label = (k: string) => tt(k as Key);

export function DoctorSection() {
  const t = useT();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const [r, m] = await Promise.all([api<Report>("GET", "/doctor"), api<{ models: unknown[] }>("GET", "/models").catch(() => null)]);
      const findings = [...r.findings];
      if (m) findings.push(m.models.length ? { checkId: "models.available", severity: "ok", title: "doctor.models.ok", detail: "", scope: "account" } : { checkId: "models.available", severity: "critical", title: "doctor.models", detail: "doctor.models.detail", scope: "account" });
      const rank: Record<DoctorSeverity, number> = { critical: 0, warn: 1, info: 2, ok: 3 };
      setReport({ ...r, findings: findings.sort((a, b) => rank[a.severity] - rank[b.severity]) });
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  useEffect(() => { void run(); }, []);
  // « Corriger »: only the safe, reversible fixes the server lists (doctorfix.ts); every other line keeps its step card.
  const [safe, setSafe] = useState<string[]>([]);
  useEffect(() => { api<{ safe: string[] }>("GET", "/doctor/fixes").then((r) => setSafe(r.safe), () => setSafe([])); }, []);
  const problems = report?.findings.filter((f) => f.severity !== "ok").length ?? 0;
  const copy = async () => {
    if (!report) return;
    try { await navigator.clipboard.writeText(pasteText(report.findings, { app: report.build ? `Sklubot ${report.build.version} ${short(report.build.commit)}`.trim() : "Sklubot", node: report.node ?? undefined, words: label })); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { setError(t("msg.copyFailed")); }
  };
  return (
    <div className="doctor">
      <h2>{t("settings.section.doctor")}</h2>
      <p className="muted">{t(report?.install ? "doctor.introOwner" : "doctor.intro")}</p>
      <div className="doctor-actions">
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void run()}><Icon name="refresh" size={14} /> {t(busy ? "doctor.running" : "doctor.again")}</button>
        <button type="button" className="btn btn-small" disabled={!report} onClick={() => void copy()}><Icon name={copied ? "check" : "copy"} size={14} /> {t(copied ? "msg.copied" : "doctor.copy")}</button>
      </div>
      {error && <p className="card-error" role="alert">{error}</p>}
      {report && (
        <>
          <p className={`doctor-verdict ${problems ? "is-bad" : "is-good"}`} role="status">
            <Icon name={problems ? "alert" : "check"} size={16} /> {problems ? t("doctor.toFix", { n: problems }) : t("doctor.allGood")}
          </p>
          <ul className="doctor-list">
            {report.findings.map((f) => (
              <li key={f.checkId} className={`doctor-row is-${f.severity}`}>
                <span className={`doctor-state is-${f.severity}`}>{t(f.severity === "ok" ? "doctor.state.ok" : f.severity === "info" ? "doctor.state.info" : "doctor.state.fix")}</span>
                <span className="doctor-text">
                  <span className="doctor-title">{label(f.title)}</span>
                  {f.detail && <span className="doctor-detail">{label(f.detail)}</span>}
                  {f.remediation && <code className="doctor-fix">{f.remediation}</code>}
                  {f.severity !== "ok" && safe.includes(f.checkId) && <FixButton checkId={f.checkId} onDone={() => void run()} />}
                  {f.severity !== "ok" && <GuideButton checkId={f.checkId} />}
                </span>
                <span className="doctor-scope muted">{t(f.scope === "install" ? "doctor.scope.install" : "doctor.scope.account")}</span>
              </li>
            ))}
          </ul>
          {report.build && <BuildLine build={report.build} />}
          <p className="muted small">{t("doctor.readOnly")}</p>
        </>
      )}
    </div>
  );
}

/** L153 « Pas à pas »: the fix for this line as a step-by-step card in the main bot's chat (server stepguide.ts). */
function GuideButton({ checkId }: { checkId: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api<{ botId?: unknown }>("POST", `/doctor/guides/${encodeURIComponent(checkId)}`);
      const s = useStore.getState();
      if (typeof r?.botId === "string" && s.bots[r.botId]) { s.closeAppSettings(); s.selectBot(r.botId); s.showToast(t("guide.inChat", { name: s.bots[r.botId].name })); }
    } catch (e) { useStore.getState().showToast(errText(e)); } finally { setBusy(false); }
  };
  return <button type="button" className="btn btn-small doctor-guide" disabled={busy} onClick={() => void go()}><Icon name="tasks" size={13} /> {t(busy ? "common.working" : "guide.stepByStep")}</button>;
}

/** « Corriger » on a safe line (server doctorfix.ts): done at once, « Annuler » in the toast puts the old setting back. */
function FixButton({ checkId, onDone }: { checkId: string; onDone: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api<{ before: number }>("POST", "/doctor/fix", { checkId });
      onDone();
      useStore.getState().showToast(t("doctorx.fixed"), { label: t("common.undo"), run: async () => { try { await api("POST", "/doctor/fix/undo", { checkId, before: r.before }); useStore.getState().showToast(t("doctorx.undone")); } catch (e) { useStore.getState().showToast(errText(e)); } onDone(); } });
    } catch (e) { useStore.getState().showToast(errText(e)); } finally { setBusy(false); }
  };
  return <button type="button" className="btn btn-small btn-accent doctor-autofix" disabled={busy} title={t("doctorx.fixHint")} onClick={() => void go()}><Icon name="wrench" size={13} /> {t(busy ? "common.working" : "doctorx.fix")}</button>;
}

function BuildLine({ build }: { build: Build }) {
  const t = useT();
  const unknown = t("doctor.build.unknown");
  const date = build.builtAt === "unknown" ? unknown : new Date(build.builtAt).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="doctor-build">
      <h3>{t("doctor.build.title")}</h3>
      <p className="muted small" data-testid="doctor-build">{t("doctor.build.line", { version: build.version, commit: short(build.commit) || unknown, date })}</p>
    </div>
  );
}
