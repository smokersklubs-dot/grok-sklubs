/**
 * Platform item 3: « Fournisseur » — fills the server, port and encryption from the provider's official settings
 * (server/src/clientshared/mailpresets.ts, each with its help page). « Autre » keeps what is typed by hand.
 */
import { useId } from "react";
import { MAIL_PRESETS, presetById, type MailPreset } from "../../../server/src/clientshared/mailpresets";
import { useT } from "../i18n";
import { Icon } from "./Icon";

export function MailPresetPicker({ value, onPick }: { value: string; onPick: (p: MailPreset | null) => void }) {
  const t = useT();
  const id = useId();
  const p = presetById(value);
  return (
    <div className="field mail-preset">
      <label className="field-label" htmlFor={id}>{t("mailPreset.label")}</label>
      <select id={id} className="input" value={p ? p.id : ""} onChange={(e) => onPick(presetById(e.target.value))}>
        <option value="">{t("mailPreset.other")}</option>
        {MAIL_PRESETS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
      </select>
      {p && (
        <p className="field-hint">
          {p.appPassword && <><Icon name="key" size={12} /> {t("mailPreset.appPassword")} </>}
          <a href={p.doc} target="_blank" rel="noreferrer">{t("mailPreset.doc", { name: p.label })}</a>
        </p>
      )}
    </div>
  );
}
