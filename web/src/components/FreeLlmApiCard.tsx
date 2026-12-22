import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { shownFreeKeys } from "../lib/serverOffers";
import { useStore } from "../store";
import { FreeServiceAccept } from "./FreeService";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";

type Status = {
  available: boolean; accepted: boolean; freeRef: string; dailyLimit: number;
  providers: { id: string; name: string; link: string; ref: string; connected: boolean }[];
};

export function FreeLlmApiCard({ botId, onChanged }: { botId: string; onChanged?: () => void }) {
  const t = useT();
  const model = useStore((state) => state.bots[botId]?.model);
  const [status, setStatus] = useState<Status | null>(null);
  const [provider, setProvider] = useState("openrouter");
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    api<Status>("GET", "/freellmapi").then((value) => { if (active) setStatus(value); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const selected = status?.providers.find((item) => item.id === provider);

  async function save(action: "connect" | "disconnect", target = selected) {
    if (!target) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const path = `/freellmapi/${enc(target.id)}`;
      const next = action === "connect" ? await api<Status>("PUT", path, { key: key.trim() }) : await api<Status>("DELETE", path);
      setStatus(next); setKey(""); setEditing(false);
      setMessage(t(action === "connect" ? "freeLlm.keyVerified" : "freeLlm.keyRemoved"));
      onChanged?.();
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  }

  async function useModel(ref: string) {
    if (!botId) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await api("PATCH", `/bots/${enc(botId)}`, { model: ref });
      await useStore.getState().loadBots();
      setMessage(t("common.saved"));
      onChanged?.();
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  }

  const shown = shownFreeKeys(status);
  if (!status || !selected || (shown === "off" && !message)) return null;
  if (shown !== "on") return <article className="ai-account">
    <div className="ai-account-head">
      <span className="ai-account-icon" aria-hidden="true"><Icon name="key" size={18} /></span>
      <h4>FreeLLMAPI</h4>
    </div>
    <p className="muted small">{t("freeLlm.off")}</p>
    {status.providers.filter((item) => item.connected).map((item) => <div className="ai-actions" key={item.id}>
      <span className="small">{item.name}</span>
      <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => void save("disconnect", item)}>{t("freeLlm.removeKey")}</button>
    </div>)}
    {message && <span className="small" role="status">{message}</span>}
    {error && <ErrorNote>{error}</ErrorNote>}
  </article>;
  return <article className="ai-account">
    <div className="ai-account-head">
      <span className="ai-account-icon" aria-hidden="true"><Icon name="key" size={18} /></span>
      <h4>FreeLLMAPI</h4>
    </div>
    <p className="muted small">{t("freeLlm.freeLimit", { n: status.dailyLimit })}</p>
    {status.accepted ? <button type="button" className="btn btn-small" disabled={busy || !botId || model === status.freeRef} onClick={() => void useModel(status.freeRef)}>
      {t(model === status.freeRef ? "freeLlm.inUse" : "freeLlm.tryFree")}
    </button> : <FreeServiceAccept names={["Kilo"]} onDone={() => { setStatus({ ...status, accepted: true }); onChanged?.(); void useModel(status.freeRef); }} />}
    <label className="field ai-key">
      <span className="field-label">{t("freeLlm.provider")}</span>
      <select className="input" disabled={busy} value={provider} onChange={(e) => { setProvider(e.target.value); setKey(""); setEditing(false); setError(""); setMessage(""); }}>
        {status.providers.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select>
    </label>
    {selected.connected && !editing && <div className="ai-actions">
      <span className="ai-account-ok">{t("coarena.connected")}</span>
      <button type="button" className="btn btn-small" disabled={busy || !botId || model === selected.ref} onClick={() => void useModel(selected.ref)}>
        {t(model === selected.ref ? "freeLlm.inUse" : "freeLlm.useProvider")}
      </button>
      <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => setEditing(true)}>{t("coarena.replace")}</button>
      <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => void save("disconnect")}>{t("freeLlm.removeKey")}</button>
    </div>}
    {(!selected.connected || editing) && <form className="ai-key" onSubmit={(e) => { e.preventDefault(); if (!busy && key.trim()) void save("connect"); }}>
      <a href={selected.link} target="_blank" rel="noopener noreferrer">{t("presets.createKeyAt", { name: selected.name })}</a>
      <label className="field"><span className="field-label">{t("providers.key")}</span>
        <input required className="input" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={t("providers.keyPlaceholder")} />
      </label>
      <div className="ai-actions">
        <button type="submit" className="btn btn-small btn-primary" disabled={busy || !key.trim()}>{t(busy ? "common.working" : "freeLlm.testSave")}</button>
        {editing && <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => { setEditing(false); setKey(""); }}>{t("common.cancel")}</button>}
      </div>
    </form>}
    <p className="muted small">{t("freeLlm.personalCosts")}</p>
    {message && <span className="small" role="status">{message}</span>}
    {error && <ErrorNote>{error}</ErrorNote>}
  </article>;
}
