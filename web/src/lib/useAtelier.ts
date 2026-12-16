import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, enc, errText } from "../api";
import { t as tt } from "../i18n";
import { useStore } from "../store";
import type { CreationDetail, CreationVersion } from "../types";
import {
  changedPaths, clearDrafts, editFile, incoming, isEditable, readDraft, rebase, saveState, versionPaths, writeDraft,
  type AtelierDraft, type SaveState,
} from "./atelier";
import { isFileChanged, versionText, writeLibraryText, type VersionText } from "./atelierApi";
import { conflictOf, getCreation, getCreationVersion, saveCreationVersion } from "./workApi";

/**
 * The Atelier's single editing context (lib/atelier.ts has the rules): the base version, the texts of its files as that
 * version recorded them, the person's draft (kept in this browser across reloads), the save (library files written
 * first, then a version on the base: a 409 shows the latest and the choice), and the versions that arrive meanwhile.
 */
const storage = (): Storage | null => { try { return window.localStorage; } catch { return null; } };

export interface AtelierConflict { latest: CreationVersion | null; file: string | null }
export interface Atelier {
  baseVersionId: string | null;
  base: CreationVersion | null;
  baseError: string | null;
  texts: Record<string, VersionText | { error: string }>;
  draft: AtelierDraft;
  changed: string[];
  dirty: boolean;
  state: SaveState;
  error: string | null;
  conflict: AtelierConflict | null;
  /** A version made by someone else while the person edits (the banner). */
  arrived: CreationVersion | null;
  /** The version the Atelier moved to by itself (nothing was edited): a short notice. */
  followed: CreationVersion | null;
  /** A page of the version edited in the page's own editor (ReactArtifactEditor): counts as « non enregistré ». */
  pageDirty: boolean;
  textOf: (path: string) => string | null;
  edit: (path: string, text: string) => void;
  setSummary: (s: string) => void;
  save: () => Promise<void>;
  keepMine: () => Promise<void>;
  discard: () => void;
  dismissArrived: () => void;
  dismissFollowed: () => void;
  setPageDirty: (d: boolean) => void;
  /** After the page's editor saved a new page version: a version of the création pinning it, on the same base. */
  savePage: (pageSummary: string) => Promise<void>;
  retryText: () => void;
}

const emptyDraft = (creationId: string, baseVersionId: string | null): AtelierDraft => ({ creationId, baseVersionId, files: {}, summary: "", at: Date.now() });

export function useAtelier(cr: CreationDetail, onChange: (c: CreationDetail) => void): Atelier {
  const online = useStore((s) => s.online);
  const canEdit = cr.access.owner;
  const [draft, setDraft] = useState<AtelierDraft>(() => readDraft(storage(), cr.id) ?? emptyDraft(cr.id, cr.currentVersionId));
  const baseVersionId = draft.baseVersionId;
  const [base, setBase] = useState<CreationVersion | null>(null);
  const [baseError, setBaseError] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, VersionText | { error: string }>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<AtelierConflict | null>(null);
  const [arrived, setArrived] = useState<CreationVersion | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [followed, setFollowed] = useState<CreationVersion | null>(null);
  const [pageDirty, setPageDirty] = useState(false);
  const [reloadText, setReloadText] = useState(0);
  const changed = useMemo(() => changedPaths(draft), [draft]);
  const dirty = changed.length > 0 || pageDirty;

  // The base version and the texts of its editable files, as that version recorded them.
  useEffect(() => {
    let live = true;
    setBase(null); setBaseError(null); setTexts({});
    if (!baseVersionId) return;
    getCreationVersion(cr.id, baseVersionId).then((v) => {
      if (!live) return;
      setBase(v);
      for (const f of v.files.filter(isEditable).slice(0, 40)) {
        versionText(cr.id, v.id, f.path).then(
          (r) => { if (live) setTexts((m) => ({ ...m, [f.path]: r })); },
          (e: unknown) => { if (live) setTexts((m) => ({ ...m, [f.path]: { error: errText(e) } })); },
        );
      }
    }, (e: unknown) => { if (live) setBaseError(errText(e)); });
    return () => { live = false; };
  }, [cr.id, baseVersionId, reloadText]);

  // The draft is kept in this browser (per création and base version) and removed once nothing differs.
  useEffect(() => {
    const timer = window.setTimeout(() => writeDraft(storage(), draft), 250);
    return () => window.clearTimeout(timer);
  }, [draft]);
  // Leaving with unsaved changes asks first (the draft is kept anyway).
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // A version that arrives (a bot, another tab): followed when nothing is edited, else the banner.
  useEffect(() => {
    if (saving) return;
    const inc = incoming(cr, baseVersionId, dirty);
    if (inc.kind === "follow") { setDraft(emptyDraft(cr.id, inc.version.id)); if (baseVersionId) setFollowed(inc.version); setArrived(null); }
    else if (inc.kind === "banner") setArrived(inc.version.id === dismissed ? null : inc.version);
    else setArrived(null);
  }, [cr.currentVersionId, cr.versions.length, baseVersionId, dirty, saving, dismissed]); // eslint-disable-line react-hooks/exhaustive-deps

  const textOf = useCallback((path: string): string | null => {
    const d = draft.files[path];
    if (d) return d.text;
    const o = texts[path];
    return o && "text" in o ? o.text : null;
  }, [draft, texts]);

  const edit = useCallback((path: string, text: string) => {
    const o = texts[path];
    if (!canEdit || !o || !("text" in o) || o.text === null) return;
    setDraft((d) => editFile(d, path, text, { text: o.text!, libraryVersion: o.libraryVersion }));
    setError(null);
  }, [texts, canEdit]);

  const finish = (r: { version: CreationVersion; creation: CreationDetail }, pageOnly = false) => {
    // Saving a React page must not commit or erase the separate library text draft.
    if (!pageOnly) clearDrafts(storage(), cr.id);
    setDraft((d) => pageOnly && changedPaths(d).length ? rebase(d, r.version) : emptyDraft(cr.id, r.version.id));
    setConflict(null); setArrived(null); setFollowed(null); setPageDirty(false);
    onChange(r.creation);
    useStore.getState().showToast(tt("atelier.savedToast", { n: r.version.n }));
  };
  const latestOf = (c: CreationDetail) => c.versions.find((v) => v.id === c.currentVersionId) ?? null;

  const saveWith = async (d: AtelierDraft, files: readonly CreationVersion["files"][number][]) => {
    const fresh = await getCreation(cr.id);
    if (fresh.currentVersionId !== d.baseVersionId) { onChange(fresh); setConflict({ latest: latestOf(fresh), file: null }); return; }
    let next = d;
    for (const p of changedPaths(d)) {
      const f = next.files[p];
      try {
        const w = await writeLibraryText(cr.botId, p, f.text, f.libraryVersion);
        // Written: a retry after a refused version does not trip over its own write.
        next = { ...next, files: { ...next.files, [p]: { ...f, libraryVersion: w.version } } };
        setDraft(next);
      } catch (e) {
        if (isFileChanged(e)) { onChange(fresh); setConflict({ latest: latestOf(fresh), file: p }); return; }
        throw e;
      }
    }
    try { finish(await saveCreationVersion(cr.id, { baseVersionId: d.baseVersionId, summary: d.summary.trim() || tt("atelier.defaultSummary"), files: versionPaths(files, changedPaths(d)) })); }
    catch (e) {
      const c = conflictOf(e);
      if (c?.code === "version_conflict") { onChange(await getCreation(cr.id).catch(() => fresh)); setConflict({ latest: c.latest, file: null }); return; }
      throw e;
    }
  };

  const save = async () => {
    if (!canEdit || pageDirty || !changed.length || saving || !base) return;
    setSaving(true); setError(null);
    try { await saveWith(draft, base.files); } catch (e) { setError(errText(e)); } finally { setSaving(false); }
  };

  /** The draft on the latest version, each edited file's library version read again (the bot may have written it). */
  const rebaseOnto = async (latest: CreationVersion): Promise<AtelierDraft> => {
    const moved = rebase(draft, latest);
    const files = { ...moved.files };
    for (const p of Object.keys(files)) {
      const now = await api<{ version: string }>("GET", `/bots/${enc(cr.botId)}/files/text?path=${enc(p)}`).catch(() => null);
      files[p] = { ...files[p], libraryVersion: now?.version ?? null };
    }
    return { ...moved, files };
  };

  const keepMine = async () => {
    const latest = conflict?.latest ?? arrived ?? latestOf(cr);
    if (!latest || saving) return;
    setSaving(true); setError(null);
    try {
      const next = await rebaseOnto(latest);
      setDraft(next); setArrived(null); setConflict(null);
      const v = await getCreationVersion(cr.id, latest.id);
      await saveWith(next, v.files);
    } catch (e) { setError(errText(e)); } finally { setSaving(false); }
  };

  const discard = () => {
    clearDrafts(storage(), cr.id);
    setDraft(emptyDraft(cr.id, cr.currentVersionId));
    setConflict(null); setArrived(null); setError(null); setPageDirty(false);
  };

  const savePage = async (pageSummary: string) => {
    if (!base || saving) return;
    setSaving(true); setError(null);
    try { finish(await saveCreationVersion(cr.id, { baseVersionId: base.id, summary: pageSummary, files: versionPaths(base.files, []) }), true); }
    catch (e) {
      const c = conflictOf(e);
      if (c?.code === "version_conflict") setConflict({ latest: c.latest, file: null }); else setError(errText(e));
    } finally { setSaving(false); }
  };

  const state = saveState({ dirty, saving, conflict: !!conflict, error: !!error, online, canEdit });
  return {
    baseVersionId, base, baseError, texts, draft, changed, dirty, state, error, conflict, arrived, followed, pageDirty,
    textOf, edit, setSummary: (s) => setDraft((d) => ({ ...d, summary: s.slice(0, 300) })), save, keepMine, discard,
    dismissArrived: () => { setDismissed(arrived?.id ?? null); setArrived(null); }, dismissFollowed: () => setFollowed(null),
    setPageDirty, savePage, retryText: () => setReloadText((n) => n + 1),
  };
}
