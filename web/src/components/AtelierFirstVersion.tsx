import { useId, useState, type FormEvent } from "react";
import { errText } from "../api";
import { useT } from "../i18n";
import { firstVersionFile, firstVersionName, firstVersionPath, firstVersionText } from "../lib/atelier";
import { isFileChanged, writeLibraryText } from "../lib/atelierApi";
import { conflictOf, getCreation, saveCreationVersion } from "../lib/workApi";
import { useStore } from "../store";
import type { CreationDetail } from "../types";
import { CodeEditor } from "./AtelierCode";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";

/**
 * The Atelier of a création with no version yet (« Nouvelle création » makes one empty): « Créer la première version »
 * opens the Atelier's code editor on a new text file of the agent's library, written then pinned as version 1 with the
 * Atelier's own calls (lib/atelier.ts « The first version »); « Demander à l'agent » opens the agent's conversation with
 * the request ready to send (it records versions with its creation_save_version tool). Nothing is sent by itself.
 */
export function AtelierFirstVersion({ cr, onChange }: { cr: CreationDetail; onChange: (c: CreationDetail) => void }) {
  const t = useT();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(() => firstVersionPath(cr.title, cr.kind));
  const [text, setText] = useState(() => firstVersionText(cr.title, firstVersionPath(cr.title, cr.kind)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canEdit = cr.access.owner;
  const valid = firstVersionName(name);

  const askAgent = () => {
    const s = useStore.getState();
    const ask = t("creation.first.askText", { title: cr.title, id: cr.id });
    const before = s.drafts[cr.botId]?.trim();
    if (!before?.includes(ask)) s.setDraft(cr.botId, before ? `${before}\n\n${ask}` : ask);
    s.selectBot(cr.botId);
    if (useStore.getState().selectedId === cr.botId) useStore.getState().focusComposer();
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy || !canEdit) return;
    setBusy(true); setError(null);
    try {
      const written = await writeLibraryText(cr.botId, valid, text, null);
      const r = await saveCreationVersion(cr.id, { baseVersionId: null, summary: t("creation.first.summary"), files: [firstVersionFile(valid, written)] });
      onChange(r.creation);
      useStore.getState().showToast(t("atelier.savedToast", { n: r.version.n }));
    } catch (err) {
      if (isFileChanged(err) && !conflictOf(err)) setError(t("creation.first.exists"));
      else if (conflictOf(err)?.code === "version_conflict") onChange(await getCreation(cr.id).catch(() => cr));
      else setError(errText(err));
    } finally { setBusy(false); }
  };

  if (!open) {
    return (
      <div className="work-empty atelier-first">
        <p className="muted">{t("creations.noVersion")}</p>
        {canEdit ? <p className="muted small">{t("creation.first.explain")}</p> : <p className="muted small"><Icon name="lock" size={14} />{t("creation.first.readonly")}</p>}
        {canEdit && (
          <div className="row-gap">
            <button type="button" className="btn btn-primary btn-small" onClick={() => setOpen(true)}><Icon name="edit" size={15} />{t("creation.first.create")}</button>
            <button type="button" className="btn btn-small" onClick={askAgent}><Icon name="sparkle" size={15} />{t("creation.first.askAgent")}</button>
          </div>
        )}
      </div>
    );
  }
  return (
    <form className="atelier-first" onSubmit={(e) => void save(e)} aria-label={t("creation.first.create")}>
      <label className="field" htmlFor={`${uid}-name`}>
        <span className="field-label">{t("creation.first.file")}</span>
        <input id={`${uid}-name`} className="input" value={name} maxLength={120} required aria-invalid={!valid} aria-describedby={`${uid}-hint`} onChange={(e) => setName(e.target.value)} />
      </label>
      <p id={`${uid}-hint`} className={`field-hint${valid ? "" : " is-error"}`}>{valid ? t("creation.first.fileHint") : t("creation.first.badName")}</p>
      <CodeEditor label={t("creation.first.content")} value={text} readOnly={busy} onChange={setText} />
      <div className="row-gap">
        <button type="submit" className="btn btn-primary btn-small" disabled={busy || !valid}><Icon name="check" size={15} />{t(busy ? "common.saving" : "creation.first.save")}</button>
        <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>{t("creations.cancel")}</button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </form>
  );
}
