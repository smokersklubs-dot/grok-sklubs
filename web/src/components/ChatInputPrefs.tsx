import { useT } from "../i18n";
import { ENTER_MODES, useEnterMode } from "../lib/enterkey";
import { DICTATION_SILENCES, useDictationPrefs } from "../lib/dictationPrefs";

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

/** Settings → Raccourcis: mode dictée (lib/dictationPrefs.ts) — send by itself at the end, and the silence that ends it. */
export function DictationSetting() {
  const t = useT();
  const { autoSend, silenceMs, set } = useDictationPrefs();
  return (
    <section className="settings-block dictation-prefs" aria-labelledby="dictation-title">
      <h3 id="dictation-title" className="pane-heading">{t("dictation.title")}</h3>
      <label className="check-row">
        <input type="checkbox" checked={autoSend} onChange={(e) => set({ autoSend: e.target.checked })} />
        <span>{t("dictation.autoSend")}</span>
      </label>
      <p className="muted small">{t("dictation.autoSend.hint")}</p>
      <div className="choice-list" role="radiogroup" aria-label={t("dictation.silence")}>
        {DICTATION_SILENCES.map((ms) => (
          <button key={ms} type="button" role="radio" aria-checked={silenceMs === ms} className={`choice ${silenceMs === ms ? "is-selected" : ""}`} onClick={() => set({ silenceMs: ms })}>
            <span className="choice-title">{ms ? t("dictation.silence.after", { s: (ms / 1000).toLocaleString() }) : t("dictation.silence.button")}</span>
          </button>
        ))}
      </div>
      <p className="muted small">{t("dictation.privacy")}</p>
    </section>
  );
}
