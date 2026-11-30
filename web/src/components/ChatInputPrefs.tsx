import { useT } from "../i18n";
import { ENTER_MODES, useEnterMode } from "../lib/enterkey";

/** Settings → Raccourcis: what Enter does in the message box (lib/enterkey.ts), on this device. */
export function EnterKeySetting() {
  const t = useT();
  const { mode, set } = useEnterMode();
  return (
    <section className="settings-block enter-key" aria-labelledby="enter-key-title">
      <h3 id="enter-key-title" className="pane-heading">{t("enter.title")}</h3>
      <div className="choice-list" role="radiogroup" aria-labelledby="enter-key-title">
        {ENTER_MODES.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={`choice ${mode === m ? "is-selected" : ""}`} onClick={() => set(m)}>
            <span className="choice-title">{t(`enter.${m}`)}</span>
            <span className="choice-text">{t(`enter.${m}.hint`)}</span>
          </button>
        ))}
      </div>
      <p className="muted small">{t("enter.device")}</p>
    </section>
  );
}
