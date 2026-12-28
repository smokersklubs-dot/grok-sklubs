import { useEffect, useMemo, useState } from "react";
import { useT } from "../../i18n";
import { errText, useDesignApi, type DesignFull, type DesignVersion } from "./designApi";
import { initialCompareSlots, variantSvg } from "./designCompareModel.ts";
import type { DesignDocData } from "./designModel.ts";
import "./DesignCompare.css";

type Action = "edit" | "export";
interface Props {
  design: DesignFull;
  doc: DesignDocData;
  pageId: string;
  dirty: boolean;
  onOpen: (pageId: string, mode: Action) => void;
  onCopy: (source: DesignDocData, pageId: string, mode: Action) => void;
}

export function DesignCompare(props: Props) {
  const { design, doc, pageId } = props;
  const t = useT(), api = useDesignApi();
  const [slots, setSlots] = useState<string[]>(() => initialCompareSlots(doc, pageId));
  const [versions, setVersions] = useState<DesignVersion[]>([]);
  const [versionError, setVersionError] = useState(false);
  useEffect(() => {
    let active = true;
    setVersionError(false);
    api.versions(design.id).then(v => { if (active) { if (Array.isArray(v)) setVersions(v.filter(x => Number.isInteger(x?.n) && x.n > 0)); else setVersionError(true); } }, () => { if (active) setVersionError(true); });
    return () => { active = false; };
  }, [api, design.id, design.version]);

  return <section className="ds-variant-board" aria-label={t("trajectory.compare")} data-testid="design-compare">
    <header className="ds-variant-head"><h2>{t("trajectory.compare")}</h2><span className="ds-pill">{slots.length}/4</span>
      <button type="button" className="ds-btn" disabled={slots.length >= 4} onClick={() => setSlots(s => s.length < 4 ? [...s, ""] : s)}>{t("design.page.add")}</button>
      <button type="button" className="ds-btn" disabled={slots.length <= 2} onClick={() => setSlots(s => s.length > 2 ? s.slice(0, -1) : s)}>{t("design.page.remove")}</button>
    </header>
    {versionError && <p role="alert" className="ds-note">{t("design.err.generic")}</p>}
    <div className="ds-variant-grid">
      {slots.map((initial, i) => <VariantCard key={i} {...props} initial={initial} slot={i + 1} versions={versions} />)}
    </div>
  </section>;
}

function VariantCard({ design, doc, dirty, initial, slot, versions, onOpen, onCopy }: Props & { initial: string; slot: number; versions: DesignVersion[] }) {
  const api = useDesignApi(), t = useT();
  const [source, setSource] = useState("current");
  const [chosenPage, setChosenPage] = useState(initial);
  const [loaded, setLoaded] = useState<{ designId: string; n: string; doc: DesignDocData } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (source === "current") return;
    let active = true;
    setError("");
    api.version(design.id, Number(source)).then(d => {
      if (!active) return;
      if (!d || d.v !== 1 || !Array.isArray(d.pages) || !d.pages.length || !Number.isFinite(d.width) || !Number.isFinite(d.height)) { setError(t("design.err.generic")); return; }
      setLoaded({ designId: design.id, n: source, doc: d });
    }, e => { if (active) setError(errText(t, e)); });
    return () => { active = false; };
  }, [api, design.id, source, t]);
  const variant = source === "current" ? doc : loaded?.designId === design.id && loaded.n === source ? loaded.doc : null;
  const page = variant?.pages.find(p => p.id === chosenPage);
  const preview = useMemo(() => {
    if (!variant || !page) return null;
    try { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(variantSvg(variant, page.id)); }
    catch { return null; }
  }, [variant, page]);
  const sameSize = !!variant && variant.width === doc.width && variant.height === doc.height;
  const label = source === "current" ? t("design.version.current") + (dirty ? " · " + t("design.save.dirty") : "") : t("design.version", { n: Number(source) });
  return <article className="ds-variant-card" data-testid="design-compare-card">
    <strong>{slot} · {label}</strong>
    <label className="ds-field"><span className="ds-label">{t("design.tab.versions")}</span>
      <select className="ds-input" value={source} onChange={e => { setSource(e.target.value); setChosenPage(""); setLoaded(null); setError(""); }}>
        <option value="current">{t("design.version.current")}{dirty ? " · " + t("design.save.dirty") : ""}</option>
        {versions.map(v => <option key={v.n} value={v.n}>{t("design.version", { n: v.n })}</option>)}
      </select>
    </label>
    {error ? <p role="alert" className="ds-note">{error}</p> : !variant ? <p role="status">{t("design.loading")}</p> : <>
      <label className="ds-field"><span className="ds-label">{t("design.pages")}</span>
        <select className="ds-input" value={page?.id ?? ""} onChange={e => setChosenPage(e.target.value)}>
          <option value="">—</option>
          {variant.pages.map((p, i) => <option key={p.id} value={p.id}>{p.name || t("design.page.n", { n: i + 1 })}</option>)}
        </select>
      </label>
      {page && <><span className="ds-muted">{variant.width} × {variant.height}</span>
        {preview ? <img className="ds-variant-preview" src={preview} alt={label + " · " + page.name} /> : <p role="alert">{t("design.err.generic")}</p>}
        {!sameSize && <p className="ds-note" role="status">{t("design.err.size")}</p>}
        <div className="ds-variant-actions">
          {source === "current" && <button type="button" className="ds-btn" onClick={() => onOpen(page.id, "edit")}>{t("trajectory.open")}</button>}
          <button type="button" className="ds-btn" disabled={!sameSize || !preview} onClick={() => onCopy(variant, page.id, "edit")}>{t("design.page.duplicate")}</button>
          {source === "current"
            ? <button type="button" className="ds-btn is-primary" onClick={() => onOpen(page.id, "export")}>{t("design.tab.export")}</button>
            : <button type="button" className="ds-btn is-primary" disabled={!sameSize || !preview} onClick={() => onCopy(variant, page.id, "export")}>{t("design.page.duplicate")} → {t("design.tab.export")}</button>}
        </div>
      </>}
    </>}
  </article>;
}
