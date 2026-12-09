import { useId, useRef, useState, type FormEvent } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { relTime } from "../lib/format";
import type { ChannelGroup, GroupRelayView, MentionKind, RelayStatus } from "../types";
import { ErrorNote } from "./ui";
import "./GroupRelays.css";

/**
 * Bot settings → "Canaux" → "Groupes", under a Slack or Discord group that is on (server channelhandoff.ts, Spec 09
 * V1-013): the relay chains in that channel (which bot handed whose request to which bot, and what came of it), and the
 * named groups of people the bot may call there (a Slack user group or a Discord role, or a list of people), by id:
 * Sklubot does not ask Slack for the right to list user groups. Loaded only when opened.
 */
const STATUS: Record<RelayStatus, Key> = { taken: "channels.relay.status.taken", held: "channels.relay.status.held", passed: "channels.relay.status.passed", answered: "channels.relay.status.answered" };

export function GroupRelays({ botId, group }: { botId: string; group: ChannelGroup }) {
  const t = useT();
  const uid = useId();
  const [view, setView] = useState<GroupRelayView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<MentionKind>("group");
  const [ids, setIds] = useState("");
  const [busy, setBusy] = useState(false);
  const loaded = useRef(false);
  const base = `/bots/${enc(botId)}/channel-groups/${enc(group.id)}`;
  const run = async (method: string, path: string, body?: unknown) => {
    setError(null);
    try { setView(await api<GroupRelayView>(method, `${base}${path}`, body)); return true; } catch (e) { setError(errText(e)); return false; }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await run("POST", "/mentions", { name, kind, ids })) { setName(""); setIds(""); }
    setBusy(false);
  };
  const slack = group.channel === "slack";
  return (
    <details className="channels-details group-relays" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open && !loaded.current) { loaded.current = true; void run("GET", "/relays"); } }}>
      <summary>{t("channels.relay.summary")}</summary>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      <h5 className="group-relays-sub">{t("channels.relay.chains")}</h5>
      {view && view.relays.length === 0 && <p className="muted small">{t("channels.relay.none")}</p>}
      {view && view.relays.length > 0 && (
        <ol className="group-relays-chains">
          {view.relays.map((chain) => (
            <li key={chain.id} className="group-relays-chain">
              <p className="group-relays-ask small">{t("channels.relay.asked", { who: chain.hops[0].asker, ask: chain.hops[0].ask })}</p>
              <ol className="group-relays-hops">
                {chain.hops.map((h) => (
                  <li key={h.id} className="group-relays-hop">
                    <div className="group-relays-line">
                      <span className="group-relays-who">{h.from} → {h.to}</span>
                      <span className={`chip group-relays-status is-${h.status}`}>{t(STATUS[h.status])}</span>
                      <span className="muted small">{relTime(h.at)}</span>
                    </div>
                    <p className="small group-relays-note">{t("channels.relay.note", { note: h.note })}</p>
                    {h.result && h.status === "answered" && <p className="small muted group-relays-note">{t("channels.relay.result", { result: h.result })}</p>}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      )}
      <h5 className="group-relays-sub">{t("channels.relay.people")}</h5>
      <p className="muted small">{t(slack ? "channels.relay.peopleHintSlack" : "channels.relay.peopleHintDiscord")}</p>
      {view && view.mentions.length > 0 && (
        <ul className="channels-list">
          {view.mentions.map((m) => (
            <li key={m.id} className="channels-item">
              <div className="channels-item-main">
                <span className="channels-name truncate">@{m.name}</span>
                <span className="chip">{t(m.kind === "group" ? (slack ? "channels.relay.kindSlackGroup" : "channels.relay.kindRole") : "channels.relay.kindPeople")}</span>
                <span className="muted small group-relays-ids">{m.ids.join(", ")}</span>
              </div>
              <div className="channels-item-actions">
                <button type="button" className="btn btn-small btn-ghost" onClick={() => void run("DELETE", `/mentions/${enc(m.id)}`)} aria-label={t("channels.relay.removeAria", { name: m.name })}>{t("channels.relay.remove")}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="group-relays-form" onSubmit={(e) => void add(e)}>
        <label className="field-label" htmlFor={`${uid}n`}>{t("channels.relay.name")}</label>
        <input id={`${uid}n`} className="input" value={name} maxLength={40} placeholder={t("channels.relay.namePlaceholder")} onChange={(e) => setName(e.target.value)} />
        <label className="field-label" htmlFor={`${uid}k`}>{t("channels.relay.kind")}</label>
        <select id={`${uid}k`} className="input" value={kind} onChange={(e) => setKind(e.target.value === "people" ? "people" : "group")}>
          <option value="group">{t(slack ? "channels.relay.kindSlackGroup" : "channels.relay.kindRole")}</option>
          <option value="people">{t("channels.relay.kindPeople")}</option>
        </select>
        <label className="field-label" htmlFor={`${uid}i`}>{t("channels.relay.ids")}</label>
        <input id={`${uid}i`} className="input" value={ids} placeholder={slack ? (kind === "group" ? "S0123ABCD" : "U0123ABCD, U0456EFGH") : "123456789012345678"} onChange={(e) => setIds(e.target.value)} />
        <button type="submit" className="btn btn-small" disabled={busy || !name.trim() || !ids.trim()}>{t("channels.relay.add")}</button>
      </form>
    </details>
  );
}
