/**
 * Social Studio — « Rédiger avec un agent »: the owner picks one of their agents (its live mascot shows it working),
 * writes a brief, and the request goes to that agent's conversation like any message. The agent writes DRAFTS with its
 * Social Studio tools (server/src/social-agent-tools.ts); it can ask for approval, never approve or publish. The new
 * drafts appear here as they are written.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { errText } from "../../api";
import { useSocialApi } from "./socialApi";
import { useT } from "../../i18n";
import { useBotState } from "../../lib/botState";
import { useStore } from "../../store";
import { BotAvatar } from "../Avatar";
import { Icon } from "../Icon";
import type { Account } from "./socialApi";

/** Nova first (the social agent of the team, when there is one), then the others by name. */
export function useSocialAgents() {
  const bots = useStore((s) => s.bots);
  return useMemo(() => Object.values(bots).filter((b) => b.kind === "agent" && !b.access && !b.listHidden)
    .sort((a, b) => Number(/nova/i.test(b.name)) - Number(/nova/i.test(a.name)) || a.name.localeCompare(b.name)), [bots]);
}

function Working({ botId }: { botId: string }) {
  const t = useT();
  const api=useSocialApi();
  const state = useBotState(botId);
  const busy = state === "working" || state === "thinking";
  return <p className={`sx-agent-state${busy ? " is-busy" : ""}`} role="status">{busy ? t("social.agent.working") : t("social.agent.sent")}</p>;
}

export function SocialAgentWriter({ accounts, remoteEnabled, onClose, onDrafts }: { accounts: Account[]; remoteEnabled: boolean; onClose: () => void; onDrafts: () => void }) {
  const t = useT();
  const api=useSocialApi();
  const agents = useSocialAgents();
  const [botId, setBotId] = useState(agents[0]?.id ?? "");
  const [brief, setBrief] = useState("");
  const [count, setCount] = useState(3);
  const [chosen, setChosen] = useState<string[]>(accounts.filter((a) => a.status === "connected").map((a) => a.id));
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false); const inFlight=useRef(false);
  const [error, setError] = useState("");
  useEffect(() => { if (!sent) return; const id = setInterval(onDrafts, 8000); return () => clearInterval(id); }, [sent, onDrafts]);
  const bot = agents.find((b) => b.id === botId);
  const send = async () => {
    if (!bot || !brief.trim() || inFlight.current) return;
    inFlight.current=true; setBusy(true);
    setError("");
    const list = accounts.filter((a) => chosen.includes(a.id)).map((a) => `${a.id} (${a.network} ${a.handle})`).join(", ") || t("social.agent.noAccounts");
    // The instruction names the tools and the rule: drafts only, approval requested, never published by the agent.
    const text = t(remoteEnabled ? "social.agent.prompt" : "social.agent.localPrompt", { n: count, brief: brief.trim(), accounts: list });
    try { await api("POST", `/bots/${encodeURIComponent(bot.id)}/messages`, { text }); setSent(true); } catch (e) { setError(errText(e)); } finally { inFlight.current=false; setBusy(false); }
  };
  if (!agents.length) return (
    <div className="sx-agent">
      <p>{t("social.agent.none")}</p>
      <button type="button" className="btn btn-small" onClick={onClose}>{t("common.close")}</button>
    </div>
  );
  return (
    <div className="sx-agent" role="group" aria-labelledby="sx-agent-title">
      <div className="home-section-head">
        <h3 id="sx-agent-title"><Icon name="sparkle" size={16} />{t("social.agent.title")}</h3>
        <button type="button" className="btn btn-small btn-ghost" onClick={onClose}>{t("common.close")}</button>
      </div>
      <fieldset className="sx-agent-pick">
        <legend>{t("social.agent.who")}</legend>
        {agents.slice(0, 8).map((b) => (
          <label key={b.id} className={`sx-agent-choice${botId === b.id ? " is-selected" : ""}`}>
            <input type="radio" name="sx-agent" value={b.id} checked={botId === b.id} onChange={() => setBotId(b.id)} />
            <BotAvatar bot={b} size={52} interactive named selected={botId === b.id} />
            <span>{b.name}</span>
          </label>
        ))}
      </fieldset>
      {sent && bot ? (
        <div className="sx-agent-sent">
          <BotAvatar bot={bot} size={96} interactive named />
          <Working botId={bot.id} />
          <p className="muted">{t("social.agent.after")}</p>
          <div className="sx-row">
            <button type="button" className="btn btn-small" onClick={() => useStore.getState().selectBot(bot.id)}><Icon name="chat" size={14} />{t("social.agent.open", { name: bot.name })}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => { setSent(false); setBrief(""); }}>{t("social.agent.again")}</button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="sx-field">
            <span>{t("social.agent.brief")}</span>
            <textarea className="input" rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder={t("social.agent.briefHint")} required />
          </label>
          <label className="sx-field sx-field-inline">
            <span>{t("social.agent.count")}</span>
            <input className="input" type="number" min={1} max={14} value={count} onChange={(e) => setCount(Math.max(1, Math.min(14, Number(e.target.value) || 1)))} />
          </label>
          {accounts.length > 0 && (
            <fieldset className="sx-accounts-mini">
              <legend>{t("social.agent.for")}</legend>
              {accounts.filter((a) => a.status === "connected").map((a) => (
                <label key={a.id}><input type="checkbox" checked={chosen.includes(a.id)} onChange={(e) => setChosen((c) => e.target.checked ? [...c, a.id] : c.filter((x) => x !== a.id))} />{a.handle}</label>
              ))}
            </fieldset>
          )}
          <p className="dest-note"><Icon name="shield" size={14} />{t(remoteEnabled ? "social.agent.rule" : "social.composer.localDraft")}</p>
          {error && <p className="sx-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={!brief.trim() || !bot || busy}><Icon name="send" size={15} />{t("social.agent.send", { name: bot?.name ?? "" })}</button>
        </form>
      )}
    </div>
  );
}
