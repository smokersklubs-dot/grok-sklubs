import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import { ErrorNote, IconButton, Loading } from "./ui";
import "./MonService.css";

/**
 * Settings → Models → « Mon service » (server monservice.ts, monserviceroutes.ts): the owner's own OpenAI-compatible
 * service. The address, the key (write-only: the server only says whether one is saved) and the model names; « Tester la
 * connexion » says ok or the service's exact error. Its models are "monservice:<model>" in every bot's model picker.
 */
interface Slot { baseUrl: string; hasKey: boolean; models: string[] }
interface MsState { slot: Slot | null; server: boolean }

export function MonServiceSection({ onChanged }: { onChanged?: () => void }) {
  const t = useT();
  const [st, setSt] = useState<MsState | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([""]);
  const [busy, setBusy] = useState<"save" | "test" | "models" | "remove" | null>(null);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const fill = (s: MsState) => { setSt(s); setBaseUrl(s.slot?.baseUrl ?? ""); setModels(s.slot?.models.length ? s.slot.models : [""]); setKey(""); };
  useEffect(() => { api<MsState>("GET", "/monservice").then(fill, (e) => setError(errText(e))); }, []);
  if (!st) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const slot = st.slot;
  const keyBody = () => (key.trim() ? { key: key.trim() } : {});
  const canTry = !!baseUrl.trim() && (!!key.trim() || !!slot?.hasKey);
  const run = async (what: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(what); setError(null);
    try { await fn(); } catch (e) { setError(errText(e)); } finally { setBusy(null); }
  };
  const test = () => run("test", async () => {
    const r = await api<{ ok: boolean; detail: string }>("POST", "/monservice/test", { baseUrl, model: models.find((m) => m.trim()) ?? undefined, ...keyBody() });
    setCheck({ ok: r.ok, text: r.detail });
  });
  const fetchList = () => run("models", async () => {
    const r = await api<{ ok: boolean; models?: { id: string }[]; error?: string }>("POST", "/monservice/models", { baseUrl, ...keyBody() });
    if (!r.ok || !r.models) { setCheck({ ok: false, text: r.error ?? t("monservice.noList") }); return; }
    setModels(r.models.length ? r.models.map((m) => m.id) : [""]);
    setCheck({ ok: true, text: t("providers.listed", { n: r.models.length }) });
  });
  const save = () => run("save", async () => {
    const r = await api<{ slot: Slot }>("PUT", "/monservice", { baseUrl, models: models.map((m) => m.trim()).filter(Boolean), ...keyBody() });
    fill({ ...st, slot: r.slot });
    setCheck({ ok: true, text: t("monservice.saved") });
    onChanged?.();
  });
  const remove = () => {
    if (!confirmDel) { setConfirmDel(true); return; }
    void run("remove", async () => { await api("DELETE", "/monservice"); setConfirmDel(false); setCheck(null); fill({ ...st, slot: null }); onChanged?.(); });
  };
  const on = !!slot?.hasKey && slot.models.length > 0;
  return (
    <section className="monservice" aria-labelledby="monservice-title">
      <h3 className="pane-heading" id="monservice-title">
        <Icon name="plug" size={16} /> {t("monservice.title")}
        <span className={`monservice-state ${on ? "is-on" : ""}`}>{t(on ? "monservice.on" : st.server ? "monservice.serverOn" : "monservice.off")}</span>
      </h3>
      <p className="muted small">{t("monservice.intro")}</p>
      <form className="provider-form" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="field">
          <span className="field-label">{t("providers.baseUrl")}</span>
          <input className="input" value={baseUrl} onChange={(e) => { setBaseUrl(e.target.value); setCheck(null); }} placeholder="https://api.mon-service.example/v1" spellCheck={false} autoCapitalize="off" inputMode="url" required />
        </label>
        <label className="field">
          <span className="field-label">{t("providers.key")}</span>
          <input className="input" type="password" value={key} onChange={(e) => { setKey(e.target.value); setCheck(null); }} placeholder={slot?.hasKey ? t("providers.keySaved") : t("providers.keyPlaceholder")}
            autoComplete="off" spellCheck={false} data-1p-ignore="" data-lpignore="true" />
          <span className="field-hint">{t("providers.keyHint")}</span>
        </label>
        <div className="field">
          <span className="field-label">{t("providers.models")}</span>
          <span className="field-hint">{t("monservice.modelsHint")}</span>
          <div className="monservice-models">
            {models.map((m, i) => (
              <div key={i} className="monservice-model">
                <input className="input input-small" value={m} onChange={(e) => setModels(models.map((x, j) => (j === i ? e.target.value.trim() : x)))} aria-label={t("providers.model")} placeholder="mon-modele" spellCheck={false} autoCapitalize="off" />
                <IconButton icon="close" size={14} label={t("providers.removeModel", { model: m || "?" })} onClick={() => setModels(models.length > 1 ? models.filter((_, j) => j !== i) : [""])} />
              </div>
            ))}
          </div>
          <div className="provider-actions">
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setModels([...models, ""])}><Icon name="plus" size={14} /> {t("providers.addModel")}</button>
            <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null || !canTry} onClick={() => void fetchList()}><Icon name="refresh" size={14} /> {t(busy === "models" ? "common.working" : "providers.fetch")}</button>
          </div>
        </div>
        <div className="provider-actions">
          <button type="button" className="btn btn-small" disabled={busy !== null || !canTry} onClick={() => void test()}>{t(busy === "test" ? "common.working" : "monservice.test")}</button>
          {check && <span className={`provider-check ${check.ok ? "is-ok" : "is-bad"}`} role="status"><Icon name={check.ok ? "check" : "alert"} size={14} /> {check.text}</span>}
        </div>
        <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
        <div className="card-actions">
          {slot && <button type="button" className={`btn btn-small ${confirmDel ? "btn-danger" : "btn-ghost"}`} disabled={busy !== null} onClick={remove}>{t(confirmDel ? "common.confirmDelete" : "common.delete")}</button>}
          <span className="spacer" />
          <button type="submit" className="btn btn-accent" disabled={busy !== null || !baseUrl.trim() || (!slot && !key.trim())}>{t(busy === "save" ? "common.saving" : "common.save")}</button>
        </div>
      </form>
    </section>
  );
}
