import { useEffect, useId, useState, type FormEvent } from "react";
import { api, enc, errText } from "../api";
import { useLocale, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { relTime } from "../lib/format";
import { commandLines, JOURNAL_WINDOW } from "../lib/devJournal";
import { DEV_STARTERS, starterHtml, starterPath, type DevStarter } from "../lib/devStarters";
import { isFileChanged, writeLibraryText } from "../lib/atelierApi";
import { createCreation, saveCreationVersion } from "../lib/workApi";
import { firstVersionFile } from "../lib/atelier";
import { openCreation } from "../lib/workRoute";
import type { JournalEntry } from "../types";
import { developerPreviewNotice, verifiedPreviewReason,type DeveloperPreviewAvailability } from "../../../server/src/clientshared/developerpreview";
import { JobsList } from "./GoalsAndJobs";
import { Icon } from "./Icon";
import { ErrorNote, Loading } from "./ui";

/** Server developerstudio.ts: what this server offers the bot, with the reason of anything off (DV10). */
export interface DeveloperStatus {
  computer: string; shell: boolean;
  terminal: { on: boolean; off: string | null };
  livePreview: DeveloperPreviewAvailability;
  staticPreview?:{on:boolean;mode:"static-snapshot"};
  runningJobs: number; sshComputers: number; ssh?: boolean; worktrees?: boolean; independentWorkspace?: boolean;
  export: { maxFiles: number; maxBytes: number; maxDepth: number };
}


/** The server's answer, checked: an older server or an unexpected body is no status (the tiles then say nothing more). */
export function asDeveloperStatus(x: unknown): DeveloperStatus | null {
  const s = x as Partial<DeveloperStatus> | null;
  return s && typeof s === "object" && s.terminal && typeof s.terminal.on === "boolean" && s.export && typeof s.export.maxFiles === "number" ? s as DeveloperStatus : null;
}

/**
 * « Nouveau projet » (DV05): a starter written into the agent's library and pinned as version 1 of a new création,
 * then the Atelier opens on it — preview, code, versions, ZIP and publication are the Atelier's. The same calls as the
 * Atelier's first version (lib/atelier.ts); a name already taken gets a suffix, nothing is overwritten.
 */
export function StarterPanel({ botId, account }: { botId: string; account: string }) {
  const t = useT();
  const uid = useId();
  const lang = useLocale();
  const [kind, setKind] = useState<DevStarter>("showcase");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = title.trim() || t(`devStudio.starter.${kind}` as Key);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || useStore.getState().user?.id !== account) return;
    setBusy(true); setError(null);
    try {
      const html = starterHtml(kind, name, {
        tagline: t("devStudio.tpl.tagline"), strengths: t("devStudio.tpl.strengths"), contact: t("devStudio.tpl.contact"), add: t("devStudio.tpl.add"),
        cart: t("devStudio.tpl.cart"), total: t("devStudio.tpl.total"), metrics: t("devStudio.tpl.metrics"), sample: t("devStudio.tpl.sample"),
      }, lang);
      let written: { path: string; version: string; size: number } | null = null;
      let file = "";
      for (let attempt = 1; !written && attempt <= 9; attempt++) {
        file = starterPath(name, attempt);
        try { written = await writeLibraryText(botId, file, html, null); } catch (err) { if (!isFileChanged(err)) throw err; }
      }
      if (!written) throw new Error(t("creation.first.exists"));
      const cr = await createCreation({ botId, title: name, kind: "app" });
      await saveCreationVersion(cr.id, { baseVersionId: null, summary: t("devStudio.projectSummary", { name: t(`devStudio.starter.${kind}` as Key) }), files: [firstVersionFile(file, written)] });
      if (useStore.getState().user?.id === account) openCreation(cr.id);
    } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  return <form className="dev-starters" onSubmit={(e) => void create(e)} aria-label={t("devStudio.new")}>
    <p className="muted small">{t("devStudio.newDesc")}</p>
    <div className="dev-grid" role="radiogroup" aria-label={t("devStudio.new")}>
      {DEV_STARTERS.map((k) => <button type="button" key={k} role="radio" aria-checked={kind === k} className="btn dev-entry" aria-pressed={kind === k} onClick={() => setKind(k)}>
        <span className="dev-icon"><Icon name={k === "showcase" ? "globe" : k === "shop" ? "star" : "chart"} size={22} /></span>
        <span className="dev-entry-copy"><strong>{t(`devStudio.starter.${k}` as Key)}</strong><small>{t(`devStudio.starter.${k}Desc` as Key)}</small></span>
      </button>)}
    </div>
    <label className="field" htmlFor={`${uid}-title`}>
      <span className="field-label">{t("devStudio.projectName")}</span>
      <input id={`${uid}-title`} className="input" value={title} maxLength={120} placeholder={t(`devStudio.starter.${kind}` as Key)} onChange={(e) => setTitle(e.target.value)} />
    </label>
    <div className="row-gap"><button type="submit" className="btn btn-primary btn-small" disabled={busy}><Icon name="sparkle" size={15} />{t(busy ? "common.working" : "devStudio.createProject")}</button></div>
    {error && <ErrorNote>{error}</ErrorNote>}
  </form>;
}

/** « Exporter en ZIP » (DV08, server GET /bots/:id/developer/export): one folder of the library, bounded, never partial. */
export function ExportPanel({ botId, status }: { botId: string; status: DeveloperStatus | null }) {
  const t = useT();
  const uid = useId();
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const limits = status?.export ?? { maxFiles: 2000, maxBytes: 50 * 1024 * 1024 };
  const words = { files: limits.maxFiles, mb: Math.round(limits.maxBytes / (1024 * 1024)) };
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/bots/${enc(botId)}/developer/export?path=${enc(folder.trim())}`, { credentials: "same-origin" });
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null;
        setError(res.status === 413 ? t("devStudio.exportTooLarge", words) : data?.error ?? t("api.failed", { status: res.status }));
        return;
      }
      const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "projet.zip"); // filename* holds the accents (server/src/filenames.ts)
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  return <form className="dev-export" onSubmit={(e) => void go(e)} aria-label={t("devStudio.export")}>
    <label className="field" htmlFor={`${uid}-folder`}>
      <span className="field-label">{t("devStudio.exportFolder")}</span>
      <input id={`${uid}-folder`} className="input" dir="ltr" value={folder} maxLength={400} placeholder="mon-projet" onChange={(e) => setFolder(e.target.value)} />
    </label>
    <p className="muted small">{t("devStudio.exportNote", words)}</p>
    <div className="row-gap"><button type="submit" className="btn btn-primary btn-small" disabled={busy}><Icon name="download" size={15} />{t(busy ? "common.working" : "devStudio.exportGo")}</button></div>
    {error && <ErrorNote>{error}</ErrorNote>}
  </form>;
}

/**
 * « Journal des commandes » (DV03): every shell / SSH command of the agent from the action journal (journal.ts, the
 * owner's own lines), in order, with its result — a failure shows as such; then its background commands (jobs.ts),
 * which carry their duration and Stop. Nothing is filtered out besides tools that are not commands.
 */
export function JournalPanel({ botId }: { botId: string }) {
  const t = useT();
  const [lines, setLines] = useState<JournalEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    setLines(null); setError(null);
    api<{ entries: JournalEntry[] }>("GET", `/journal?bot=${enc(botId)}&limit=${JOURNAL_WINDOW}`, undefined, ctl.signal)
      .then((r) => setLines(commandLines(r.entries)), (err) => { if (!ctl.signal.aborted) setError(errText(err)); });
    return () => ctl.abort();
  }, [botId]);
  return <div className="dev-journal">
    <p className="muted small">{t("devStudio.journalNote", { n: JOURNAL_WINDOW })}</p>
    {error && <ErrorNote>{error}</ErrorNote>}
    {!lines && !error && <Loading />}
    {lines && (lines.length === 0 ? <p className="muted small">{t("devStudio.journalEmpty")}</p> :
      <ol className="jobs-list" aria-label={t("devStudio.journal")}>
        {lines.map((e) => <li key={e.id} className={`job is-${e.status}`}>
          <span className="job-text">
            <code className="job-cmd" dir="ltr">{e.label}</code>
            <span className="job-sub">{relTime(e.at)} · <code>{e.tool}</code> · <span className={e.status === "done" ? "" : "is-error"}>{t(`devStudio.status.${e.status}` as Key)}</span>{e.reason ? ` · ${e.reason}` : ""}</span>
          </span>
        </li>)}
      </ol>)}
    <JobsList botId={botId} withTerminal={false} />
  </div>;
}

/** What this studio does not offer yet, and what to use instead (DV10: no bare « Indisponible »). */
export function StudioLimits({status}:{status:DeveloperStatus|null}) {
  const t = useT(), locale=useLocale();
  const preview=verifiedPreviewReason(status?.livePreview);
  return <section className="dev-tool-surface dev-limits" aria-labelledby="dev-limits-title">
    <header><h2 id="dev-limits-title">{t("devStudio.limits")}</h2></header>
    <ul>
      <li><Icon name="eye" size={16} /><span>{preview==="origin"?t("devStudio.previewOff"):developerPreviewNotice(locale,preview)}</span></li>
      <li><Icon name="globe" size={16} /><span>{t("devStudio.deployOff")}</span></li>
      <li><Icon name="shield" size={16} /><span>{t("devStudio.gitNote")}</span></li>
    </ul>
  </section>;
}
