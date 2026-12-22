/**
 * The account's agreement to the external free services (server freeservice.ts): they may keep and reuse messages, so
 * nothing reaches them before this button, or the switch in Settings → Models, was used. The agreement is for the services
 * named to the person, and no other.
 */
import { useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";

/** What the services may do with the messages, then the button. `explain` false under a card that already says it. */
export function FreeServiceAccept({ names, explain = true, onDone }: { names: string[]; explain?: boolean; onDone?: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accept = async () => {
    setBusy(true); setError(null);
    try { await api("PUT", "/reliability", { freeServiceAccepted: Object.fromEntries(names.map((name) => [name, true])) }); setDone(true); onDone?.(); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  return (
    <>
      {explain && <p className="muted small">{t("freeService.what", { names: names.join(", ") })}</p>}
      {done ? <span className="small" role="status">{t("freeService.accepted")}</span> : (
        <button type="button" className={`btn btn-small ${explain ? "" : "notice-action"}`} disabled={busy} onClick={() => void accept()}>
          <Icon name="check" size={13} /> {t("freeService.accept")}
        </button>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </>
  );
}
