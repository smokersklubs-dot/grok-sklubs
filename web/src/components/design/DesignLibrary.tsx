/**
 * Design Studio — the design-systems library: the account's brand kit (or « à configurer » with where to write it),
 * the house look and the Open Design systems imported by DS01. Each card shows its colours and fonts; « Lire » opens its
 * DESIGN.md (the guidance agents follow). The attribution and the Apache-2.0 licence text are one click away.
 */
import { useMemo, useState } from "react";
import { useT } from "../../i18n";
import { useDesignApi, type DesignSystem } from "./designApi";

export function DesignLibrary({ systems }: { systems: DesignSystem[] }) {
  const t = useT();
  const designApi=useDesignApi();
  const [q, setQ] = useState("");
  const [reading, setReading] = useState<DesignSystem | null>(null);
  const [licence, setLicence] = useState<{ license: string; notice: string } | null>(null);
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const list = useMemo(() => systems.filter((s) => fold(`${s.name} ${s.category} ${s.description}`).includes(fold(q))), [systems, q]);
  const brand = systems.some((s) => s.source === "brand");

  return (
    <section className="ds-section" aria-labelledby="ds-lib-h">
      <div className="ds-section-head">
        <h2 id="ds-lib-h" className="ds-h2">{t("design.lib.title")} <span className="ds-count">{systems.length}</span></h2>
        <label className="ds-search"><span className="ds-sr">{t("design.lib.search")}</span><input className="ds-input" type="search" placeholder={t("design.lib.search")} value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      {!brand && <p className="ds-note is-warn">{t("design.lib.brandMissing")}</p>}
      <ul className="ds-systems">
        {list.slice(0, 60).map((s) => (
          <li key={s.id} className="ds-system">
            <div className="ds-system-art" style={{ background: s.tokens.bg }} aria-hidden="true">
              <span style={{ background: s.tokens.surface }} /><span style={{ background: s.tokens.accent }} /><span style={{ background: s.tokens.fg }} />
              <b style={{ color: s.tokens.fg, fontFamily: s.tokens.fontDisplay }}>Aa</b>
            </div>
            <h3>{s.name}</h3>
            <p className="ds-muted">{s.source === "brand" ? t("design.lib.brand") : s.source === "sklubot" ? t("design.lib.house") : s.category}</p>
            {s.attribution && <p className="ds-attrib">{t("design.lib.from")}</p>}
            {s.source === "open-design" && <button type="button" className="ds-btn is-small" onClick={async () => setReading(await designApi.system(s.id))}>{t("design.lib.read")}</button>}
          </li>
        ))}
      </ul>
      <p className="ds-muted">
        {t("design.lib.credit")}{" "}
        <button type="button" className="ds-link" onClick={async () => setLicence(licence ? null : await designApi.attribution())} aria-expanded={!!licence}>{licence ? t("design.lib.hideLicence") : t("design.lib.showLicence")}</button>
      </p>
      {licence && <pre className="ds-licence" tabIndex={0}>{licence.notice}{"\n\n"}{licence.license}</pre>}
      {reading && (
        <div className="ds-reader" role="region" aria-labelledby="ds-reader-h">
          <div className="ds-section-head"><h3 id="ds-reader-h">{reading.name} — DESIGN.md</h3><button type="button" className="ds-btn is-small" onClick={() => setReading(null)}>{t("design.close")}</button></div>
          <p className="ds-attrib">{reading.attribution}</p>
          <pre tabIndex={0}>{reading.design}</pre>
        </div>
      )}
    </section>
  );
}
