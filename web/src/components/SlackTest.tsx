import { useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { Icon, Spinner } from "./Icon";

/** Hermes line 69 — « Tester la connexion » of a bot's Slack app (server slacktest.ts): which permission is missing, in words. */
interface Result { ok: boolean; message: string; missing: { scope: string; why: string; optional: boolean }[] }

export function SlackTest({ botId }: { botId: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const test = async () => {
    setBusy(true); setError(null);
    try { setRes(await api<Result>("POST", `/bots/${enc(botId)}/channels/slack/test`)); } catch (e) { setError(errText(e)); setRes(null); } finally { setBusy(false); }
  };
  return (
    <div className="channels-test">
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void test()}>
        {busy ? <><Spinner size={12} /> {t("channels.slack.testing")}</> : <><Icon name="refresh" size={13} /> {t("channels.slack.test")}</>}
      </button>
      {res && <p className={`small ${res.ok ? "channels-test-ok" : "channels-error"}`} role="status">{res.message}</p>}
      {error && <p className="small channels-error" role="alert">{error}</p>}
    </div>
  );
}
