import { useMemo, useState } from "react";
import { useT } from "../i18n";
import { isEditable } from "../lib/atelier";
import { renderMarkdown } from "../lib/markdown";
import type { Atelier } from "../lib/useAtelier";
import type { CreationDetail, VersionFile } from "../types";
import { VersionFileView } from "./CreationVersion";
import { Icon } from "./Icon";
import { ErrorNote, Loading } from "./ui";

/**
 * The Atelier's « Aperçu » tab: the current draft, live. A text file of the library is shown from the draft as it is
 * typed — Markdown through the app's sanitiser, HTML in a sandboxed frame (no same-origin: it can never reach the app;
 * the app's rules keep its scripts from running here, the published page runs them), other text as text; every other
 * file with the viewers that already exist (pictures, videos, sounds, a published page in its sandbox).
 */
export function AtelierPreview({ cr, a, onCode }: { cr: CreationDetail; a: Atelier; onCode: () => void }) {
  const t = useT();
  const files = a.base?.files ?? [];
  const [path, setPath] = useState<string | null>(null);
  const shown = files.find((f) => f.path === path) ?? files.find((f) => /\.html?$/i.test(f.path) && isEditable(f)) ?? files.find((f) => f.kind === "page") ?? files[0];
  if (a.baseError) return <ErrorNote>{a.baseError}</ErrorNote>;
  if (!a.base) return a.baseVersionId ? <Loading label={t("creation.version.loading")} /> : <p className="muted">{t("creations.noVersion")}</p>;
  if (!shown) return <p className="muted">{t("creation.version.noFiles")}</p>;
  return (
    <div className="atelier-preview">
      <div className="atelier-preview-bar">
        {files.length > 1 && (
          <label className="work-filter atelier-file-pick">
            <span className="work-filter-label">{t("atelier.file")}</span>
            <select className="input input-small" value={shown.path} onChange={(e) => setPath(e.target.value)}>
              {files.map((f) => <option key={f.path} value={f.path}>{f.path}{a.changed.includes(f.path) ? " •" : ""}</option>)}
            </select>
          </label>
        )}
        {a.changed.includes(shown.path) && <span className="status-chip is-warn"><Icon name="edit" size={13} />{t("atelier.draftPreview")}</span>}
        {isEditable(shown) && a.state !== "readonly" && <button type="button" className="btn btn-small btn-ghost" onClick={onCode}><Icon name="terminal" size={14} />{t("atelier.editThis")}</button>}
      </div>
      {isEditable(shown) ? <DraftView a={a} f={shown} /> : <VersionFileView botId={cr.botId} creationId={cr.id} f={shown} />}
    </div>
  );
}

function DraftView({ a, f }: { a: Atelier; f: VersionFile }) {
  const t = useT();
  const text = a.textOf(f.path);
  const kind = /\.(md|markdown)$/i.test(f.path) ? "md" : /\.html?$/i.test(f.path) ? "html" : "text";
  const html = useMemo(() => (text !== null && kind === "md" ? renderMarkdown(text) : ""), [text, kind]);
  const opened = a.texts[f.path];
  if (opened && "error" in opened) return <ErrorNote>{opened.error}</ErrorNote>;
  if (text === null) return <Loading />;
  if (kind === "md") return <div className="md version-text atelier-md" dangerouslySetInnerHTML={{ __html: html }} />;
  if (kind === "html") return (
    <>
      <iframe className="version-page atelier-frame" srcDoc={text} title={t("atelier.previewOf", { file: f.path })} sandbox="allow-scripts" referrerPolicy="no-referrer" />
      <p className="field-hint">{t("atelier.scriptsNote")}</p>
    </>
  );
  return <pre className="version-text"><code>{text}</code></pre>;
}
