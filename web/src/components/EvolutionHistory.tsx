import { useEffect, useRef, useState } from "react";
import type { IdentitySnapshot, IdentityTimeline } from "../../../server/src/clientshared/evolution";
import { api, ApiError, enc, errText } from "../api";
import { intlLocale, useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { Bot } from "../types";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote, Loading } from "./ui";

type Props = { bot: Bot; onRestored?: () => void };
const labels = {
  name: "common.name", label: "bot.label", description: "bot.about", instructions: "bot.instructions",
  style: "c7.style.title", documents: "identityhistory.documents",
} satisfies Record<keyof IdentitySnapshot, Key>;
const fields = Object.keys(labels) as (keyof IdentitySnapshot)[];

// Bot/account switches must discard the previous preview and any armed confirmation.
export function EvolutionHistory({ bot, onRestored }: Props) {
  const owner = useStore(s => s.user?.id);
  if (!owner || bot.access || bot.kind !== "agent") return null;
  return <PrivateHistory key={`${owner}:${bot.id}`} owner={owner} id={bot.id} onRestored={onRestored} />;
}

function PrivateHistory({ owner, id, onRestored }: { owner: string; id: string; onRestored?: () => void }) {
  const t = useT();
  const url = `/bots/${enc(id)}/identity-files`;
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<IdentityTimeline | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [restored, setRestored] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const chosen = data?.versions.find(v => v.id === selected);
  const changes = data && chosen ? fields.filter(key => JSON.stringify(data.current[key]) !== JSON.stringify(chosen[key])) : [];
  const text = (value: IdentitySnapshot, key: keyof IdentitySnapshot) => {
    if (key === "style") return t(`c7.style.${value.style}`);
    if (key === "documents") return value.documents.map(d => `${d.title}\n${d.body}`).join("\n\n");
    return value[key];
  };

  const fetchTimeline = async (target?: { id: number; revision: string }) => {
    if (request.current || useStore.getState().user?.id !== owner) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setRestored(false);
    setError("");
    try {
      const timeline = await api<IdentityTimeline>(target ? "POST" : "GET",
        url + (target ? "/restore" : "/history"), target, controller.signal, owner);
      if (controller.signal.aborted || useStore.getState().user?.id !== owner) return;
      setData(timeline);
      setSelected(timeline.versions[0]?.id ?? null);
      if (target) {
        setRestored(true);
        // Keep the summary current on clients whose live bot event may be delayed.
        const store = useStore.getState();
        const bot = store.bots[id];
        const { name, label, description, instructions } = timeline.current;
        if (bot && !bot.access) store.upsertBot({ ...bot, name, label, description, instructions });
        void store.loadBundle(id);
        onRestored?.();
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      // Never replay an uncertain write. A new read and confirmation are required.
      setData(null);
      setSelected(null);
      setError(e instanceof ApiError && e.status === 409 ? t("identityhistory.conflict")
        : target && (!(e instanceof ApiError) || !e.status || e.status >= 500) ? t("identityhistory.uncertain") : errText(e));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return (
    <section aria-label={t("identityhistory.title")} aria-busy={busy}>
      <div className="identity-tabs">
        <button type="button" className="btn btn-small" aria-expanded={open} disabled={busy} onClick={() => {
          setOpen(!open);
          if (!open) void fetchTimeline();
          else { setData(null); setSelected(null); }
        }}>
          <Icon name="history" size={14} /> {t("identityhistory.title")}
        </button>
        {open && <button type="button" className="btn btn-small" disabled={busy} onClick={() => void fetchTimeline()}>
          {t("library.refresh")}
        </button>}
      </div>
      {open && <>
        <ErrorNote>{error}</ErrorNote>
        {restored && <p className="field-hint" role="status">{t("identityhistory.restored")}</p>}
        {busy && !data && <Loading />}
        {data && !chosen && <p className="field-hint">{t("identityhistory.empty")}</p>}
        {data && chosen && <>
          <label className="field">
            <span>{t("identityhistory.version")}</span>
            <select className="input" value={chosen.id} disabled={busy} onChange={(e) => {
              setSelected(Number(e.target.value));
              setRestored(false);
            }}>
              {data.versions.map((v, i) => <option value={v.id} key={v.id}>
                {i + 1} · {new Date(v.at).toLocaleString(intlLocale())} · {v.name}
              </option>)}
            </select>
          </label>
          {!changes.length && <p className="field-hint">{t("identityhistory.same")}</p>}
          {changes.map(key => <div key={key} className="identity-proposal">
            <h4 className="identity-proposal-head">{t(labels[key])}</h4>
            <div className="identity-proposal-cols">
              {[data.current, chosen].map((snap, i) => <div key={i} style={{ minWidth: 0 }}>
                <span className="muted small">{i ? t("identityhistory.selected") : t("creation.current")}</span>
                <pre className="identity-render" dir="auto">{text(snap, key) || "—"}</pre>
              </div>)}
            </div>
          </div>)}
          {!!changes.length && <>
            <p className="field-hint">{t("identityhistory.notice")}</p>
            <ConfirmButton key={`${data.revision}:${chosen.id}`} disabled={busy}
              label={t("creation.restore")} confirmLabel={t("identityhistory.confirm")}
              onConfirm={() => fetchTimeline({ id: chosen.id, revision: data.revision })} />
          </>}
        </>}
      </>}
    </section>
  );
}
