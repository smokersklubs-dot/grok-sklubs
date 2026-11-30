import { useEffect, useId, useRef, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { ConfirmButton, ErrorNote } from "./ui";
import { PORTABLE_IMPORT_LIMITS, type ArchiveSummary, type PortableArchiveList, type PortableArchiveRecord, type PortablePreview, type SourceTimestamp } from "../../../server/src/clientshared/portablearchives";
import "./portable-import.css";

function date(value: SourceTimestamp): string {
  if (value === null) return "—";
  const d = new Date(typeof value === "number" && Math.abs(value) < 1e12 ? value * 1000 : value);
  return Number.isFinite(d.getTime()) ? d.toLocaleString() : String(value);
}

function ArchiveDetail({ record }: { record: PortableArchiveRecord }) {
  const t = useT();
  const [page, setPage] = useState(0);
  const size = 50;
  useEffect(() => setPage(0), [record.digest]);
  return <section className="portable-detail" aria-label={t("portableImport.contents")}>
    <h4>{record.title}</h4>
    <p className="muted small">{t("portableImport.untrusted")}</p>
    <details><summary>{t("portableImport.provenance")}</summary>
      <dl className="portable-provenance">
        <dt>{t("portableImport.sourceId")}</dt><dd><code>{record.sourceId}</code></dd>
        <dt>{t("portableImport.source")}</dt><dd>{record.provider} · {record.kind}</dd>
        <dt>{t("portableImport.createdAt")}</dt><dd>{date(record.createdAt)}</dd>
        <dt>{t("portableImport.currentNode")}</dt><dd><code>{record.currentNode ?? "—"}</code></dd>
        <dt>SHA-256</dt><dd><code>{record.digest}</code></dd>
      </dl>
      {record.sources.map((source, i) => <div key={`${source.sha256}-${i}`} className="portable-source">
        <p>{source.filename} · {source.bytes.toLocaleString()} bytes</p>
        <p className="small">{source.label}</p>
        <code>{source.sha256}</code>
      </div>)}
    </details>
    {!!record.warnings.length && <ul className="muted small">{record.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
    <ol className="portable-messages" start={page * size + 1}>
      {record.nodes.slice(page * size, (page + 1) * size).map(node => <li key={node.id}>
        <p><strong>{node.message?.role ?? t("portableImport.structureNode")}</strong> · {date(node.message?.createdAt ?? null)}</p>
        <details><summary>{t("portableImport.branch")}</summary>
          <pre>{JSON.stringify({ nodeId: node.id, sourceNodeId: node.sourceNodeId, messageId: node.message?.id ?? null, parent: node.parent, children: node.children, current: record.currentNode === node.id }, null, 2)}</pre>
        </details>
        {node.message && <>
          {node.message.redacted && <p className="small">{t("portableImport.masked")}</p>}
          <pre className="portable-message-text">{node.message.text || t("portableImport.noText")}</pre>
          {!!(node.message.omittedParts || node.message.attachmentReferences) && <p className="muted small">{t("portableImport.attachmentsOmitted")}</p>}
        </>}
      </li>)}
    </ol>
    {record.nodes.length > size && <nav className="portable-actions" aria-label={t("portableImport.messagePages")}>
      <button type="button" className="btn btn-small" disabled={page === 0} onClick={() => setPage(p => p - 1)}>{t("portableImport.previous")}</button>
      <span>{page + 1} / {Math.ceil(record.nodes.length / size)}</span>
      <button type="button" className="btn btn-small" disabled={(page + 1) * size >= record.nodes.length} onClick={() => setPage(p => p + 1)}>{t("portableImport.next")}</button>
    </nav>}
  </section>;
}

function RecordCounts({ record }: { record: ArchiveSummary }) {
  const t = useT();
  return <span className="muted small">{t("portableImport.counts", { messages: record.messages, nodes: record.nodes, characters: record.characters })}
    {record.redactedMessages > 0 && ` · ${t("portableImport.redactions", { n: record.redactedMessages })}`}
    {record.attachmentReferences > 0 && ` · ${t("portableImport.attachmentCount", { n: record.attachmentReferences })}`}
  </span>;
}

/** Owner-only archival import: no model call or activation of imported memories. Key this component by botId. */
export function PortableImport({ botId }: { botId: string }) {
  const t = useT(), uid = useId();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [pasted, setPasted] = useState("");
  const [preview, setPreview] = useState<PortablePreview | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [archives, setArchives] = useState<PortableArchiveList | null>(null);
  const [detail, setDetail] = useState<PortableArchiveRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const root = `/bots/${enc(botId)}`;
  useEffect(() => () => abort.current?.abort(), []);
  const run = async (fn: (signal: AbortSignal) => Promise<void>) => {
    abort.current?.abort();
    const controller = new AbortController(); abort.current = controller;
    setBusy(true); setError(null);
    try { await fn(controller.signal); }
    catch (e) { if (!controller.signal.aborted) setError(errText(e)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  };
  const load = async (offset: number, signal?: AbortSignal) => setArchives(await api<PortableArchiveList>("GET", `${root}/portable-archives?offset=${offset}`, undefined, signal));
  useEffect(() => { if (open) void run(signal => load(0, signal)); }, [open, botId]); // eslint-disable-line react-hooks/exhaustive-deps
  const resetPreview = () => { setPreview(null); setChosen(new Set()); setDetail(null); setDone(null); };
  const inspect = (record: ArchiveSummary, fromPreview = false) => run(async signal => {
    const path = fromPreview && preview ? `${root}/portable-import/previews/${enc(preview.previewId)}/${enc(record.id)}` : `${root}/portable-archives/${enc(record.id)}`;
    setDetail((await api<{ record: PortableArchiveRecord }>("GET", path, undefined, signal)).record);
  });
  const makePreview = () => run(async signal => {
    resetPreview();
    const extraBytes = new TextEncoder().encode(pasted).byteLength;
    if (files.length + (pasted.trim() ? 1 : 0) > PORTABLE_IMPORT_LIMITS.files || files.reduce((n, file) => n + file.size, extraBytes) > PORTABLE_IMPORT_LIMITS.bytes) throw new Error(t("portableImport.limits"));
    const inputs = await Promise.all(files.map(async file => ({ name: file.name, text: await file.text() })));
    if (pasted.trim()) inputs.push({ name: "pasted-export.json", text: pasted });
    if (signal.aborted) return;
    setPreview(await api<PortablePreview>("POST", `${root}/portable-import/preview`, { files: inputs }, signal));
  });
  const commit = () => run(async signal => {
    if (!preview || !chosen.size) return;
    const report = await api<{ imported: number; duplicates: number }>("POST", `${root}/portable-import/commit`, { previewId: preview.previewId, selected: [...chosen] }, signal);
    setDone(t("portableImport.imported", report));
    setPreview(null); setChosen(new Set()); setDetail(null); setPasted(""); setFiles([]);
    if (fileInput.current) fileInput.current.value = "";
    await load(0, signal);
  });
  const discard = () => run(async signal => {
    if (preview) await api("DELETE", `${root}/portable-import/previews/${enc(preview.previewId)}`, undefined, signal);
    resetPreview();
  });

  return <details className="portable-import" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{t("portableImport.title")}</summary>
    <p className="muted small">{t("portableImport.intro")}</p>
    <p className="muted small">{t("portableImport.limits")}</p>
    <div className="portable-inputs">
      <label htmlFor={`${uid}-files`}>{t("portableImport.files")}</label>
      <input id={`${uid}-files`} ref={fileInput} type="file" accept="application/json,.json" multiple disabled={busy} onChange={e => { setFiles(Array.from(e.target.files ?? [])); resetPreview(); }} />
      <label htmlFor={`${uid}-paste`}>{t("portableImport.paste")}</label>
      <textarea id={`${uid}-paste`} className="input" rows={4} value={pasted} maxLength={PORTABLE_IMPORT_LIMITS.bytes} disabled={busy} onChange={e => { setPasted(e.target.value); resetPreview(); }} spellCheck={false} />
    </div>
    <p className="muted small">{t("portableImport.formats")}</p>
    <div className="portable-actions"><button type="button" className="btn btn-small" disabled={busy || (!files.length && !pasted.trim())} onClick={() => void makePreview()}>{t(busy ? "common.working" : "portableImport.preview")}</button></div>
    <ErrorNote>{error}</ErrorNote>
    {done && <p role="status">{done}</p>}
    {preview && <section aria-label={t("portableImport.selection")}>
      <p className="small">{t("portableImport.expires", { date: new Date(preview.expiresAt).toLocaleTimeString() })} · {t("portableImport.batchDuplicates", { n: preview.duplicatesInBatch })}</p>
      <p className="muted small">{t("portableImport.review")}</p>
      <div className="portable-actions">
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => setChosen(new Set(preview.records.filter(r => !r.duplicate).map(r => r.id)))}>{t("portableImport.selectAll")}</button>
        <button type="button" className="btn btn-small" disabled={busy || !chosen.size} onClick={() => setChosen(new Set())}>{t("portableImport.selectNone")}</button>
      </div>
      <ul className="portable-records">{preview.records.map(record => <li key={record.id}>
        <label><input type="checkbox" checked={chosen.has(record.id)} disabled={busy || record.duplicate} onChange={e => { const checked = e.target.checked; setChosen(old => { const next = new Set(old); if (checked) next.add(record.id); else next.delete(record.id); return next; }); }} />
          <span><strong>{record.title}</strong> {record.duplicate && <span className="chip">{t("portableImport.duplicate")}</span>}<br /><RecordCounts record={record} /></span>
        </label>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void inspect(record, true)}>{t("portableImport.inspect")}</button>
      </li>)}</ul>
      <div className="portable-actions">
        <button type="button" className="btn btn-primary btn-small" disabled={busy || !chosen.size} onClick={() => void commit()}>{t("portableImport.importSelected", { n: chosen.size })}</button>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void discard()}>{t("common.cancel")}</button>
      </div>
    </section>}
    <h4>{t("portableImport.saved")}</h4>
    <p className="muted small">{t("portableImport.archiveOnly")}</p>
    <p className="muted small">{t("portableImport.askExample")}</p>
    {archives && !archives.total && <p className="muted small">{t("portableImport.empty")}</p>}
    <ul className="portable-records">{archives?.records.map(record => <li key={record.id}>
      <div><strong>{record.title}</strong><br /><RecordCounts record={record} /></div>
      <div className="portable-actions">
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void inspect(record)}>{t("portableImport.inspect")}</button>
        <a className="btn btn-small" href={`/api${root}/portable-archives/${enc(record.id)}/download`} download>{t("portableImport.download")}</a>
        <ConfirmButton className="btn btn-small btn-ghost-danger" label={t("common.delete")} confirmLabel={t("common.confirmDelete")} onConfirm={() => run(async signal => { await api("DELETE", `${root}/portable-archives/${enc(record.id)}`, undefined, signal); setDetail(null); await load(0, signal); })} />
      </div>
    </li>)}</ul>
    {archives && archives.total > archives.limit && <nav className="portable-actions" aria-label={t("portableImport.archivePages")}>
      <button type="button" className="btn btn-small" disabled={busy || archives.offset === 0} onClick={() => void run(signal => load(Math.max(0, archives.offset - archives.limit), signal))}>{t("portableImport.previous")}</button>
      <span>{archives.offset + 1}–{Math.min(archives.total, archives.offset + archives.limit)} / {archives.total}</span>
      <button type="button" className="btn btn-small" disabled={busy || archives.offset + archives.limit >= archives.total} onClick={() => void run(signal => load(archives.offset + archives.limit, signal))}>{t("portableImport.next")}</button>
    </nav>}
    {detail && <><button type="button" className="btn btn-small" onClick={() => setDetail(null)}>{t("common.close")}</button><ArchiveDetail record={detail} /></>}
  </details>;
}
