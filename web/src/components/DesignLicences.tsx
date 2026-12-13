import { useT } from "../i18n";
import { NOTICES } from "../lib/creative-graphics/licences";
import canvix from "../lib/creative-graphics/vendor/canvix/LICENSE?raw";
import konva from "../lib/creative-graphics/vendor/konva/LICENSE?raw";
import reactKonva from "../lib/creative-graphics/vendor/react-konva/LICENSE?raw";

const TEXT = { canvix, konva, "react-konva": reactKonva } as const;

/** « Licences » page of the Design Studio: who the studio belongs to, and the third-party notices it must keep. */
export function DesignLicences({ onBack }: { onBack: () => void }) {
  const t = useT();
  return (
    <section className="ds-lic" data-testid="design-licences" aria-label={t("design.licences")}>
      <div className="ds-lic-head">
        <button className="btn" onClick={onBack} autoFocus>{t("design.licBack")}</button>
        <h2>{t("design.licences")}</h2>
      </div>
      <p>{t("design.licOwner")}</p>
      <p>{t("design.licThirdParty")}</p>
      <ul className="ds-lic-list">
        {NOTICES.map((n) => (
          <li key={n.id}>
            <div className="ds-lic-row"><a href={n.href} target="_blank" rel="noreferrer noopener">{n.name}</a><small>{n.licence}</small></div>
            <span className="ds-hint">{t(n.role)} · {n.copyright}</span>
            <details><summary>{t("design.licFullText")}</summary><pre>{TEXT[n.id]}</pre></details>
          </li>
        ))}
      </ul>
      <p className="ds-hint">{t("design.licAssets")}</p>
    </section>
  );
}
