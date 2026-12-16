import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { useT } from "../i18n";
import { dateTime } from "../lib/format";
import type { GuestRole } from "../lib/artifactCollaboration";
import { useSharingText } from "./artifactSharingText";
import { SharingDialog } from "./ArtifactCollaboration";
import { ErrorNote } from "./ui";

type Invitation = { token: string; title: string; role: GuestRole; createdAt: number };
type Results = { artifacts: Invitation[]; hasMore: boolean };
const limit = 20;

/** Invitations don't confer ownership of the original bot or open an owner conversation. */
export function SharedArtifacts() {
  const account = useStore(s => s.user?.id);
  return account ? <Invitations key={account} account={account} /> : null;
}

function Invitations({ account }: { account: string }) {
  const t = useSharingText();
  const ui = useT();
  const online = useStore(s => s.online);
  const [offset, setOffset] = useState(0);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Results | null>(null);
  const [available, setAvailable] = useState(false);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!online || selected) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ offset: String(offset), limit: String(limit), q: q.trim() });
    const timer = setTimeout(() => {
      void api<Results>("GET", "/artifact-invitations?" + params, undefined, controller.signal, account)
        .then(result => {
          if (controller.signal.aborted || !Array.isArray(result?.artifacts)) return;
          if (!q && !offset) setAvailable(!!result.artifacts.length);
          setError(""); setItems(result);
          if (!result.artifacts.length && offset) setOffset(0);
        })
        .catch(e => { if (!controller.signal.aborted) { setItems(null); setError(errText(e)); } });
    }, q ? 200 : 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [account, online, offset, q, selected, tick]);
  if (!available && !error) return null;
  return <>
    <details>
      <summary>{t("invited")}</summary>
      <div className="work-toolbar">
        <div className="modal-foot">
          <label className="work-search">
            <input className="input" type="search" aria-label={ui("creations.search")} placeholder={ui("creations.search")}
              maxLength={200} value={q} onChange={e => { setOffset(0); setQ(e.target.value); setItems(null); }} />
          </label>
          <button type="button" className="btn btn-small" onClick={() => setTick(n => n + 1)} disabled={!online}>{t("refresh")}</button>
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {items && !items.artifacts.length && q && <p className="muted small">{ui("creations.noMatch")}</p>}
        {items?.artifacts.map(i => <button key={i.token} className="work-card is-compact" type="button"
          disabled={!online} aria-haspopup="dialog" onClick={() => setSelected(i.token)}>
          <span className="work-card-title">{i.title}</span>
          <span className="work-card-meta">{t(i.role)} · {dateTime(i.createdAt)}</span>
        </button>)}
        {(!!offset || items?.hasMore) && <div className="modal-foot">
          <button type="button" className="btn btn-small" disabled={!online || !offset} onClick={() => setOffset(n => Math.max(0, n - limit))}>{t("previous")}</button>
          <button type="button" className="btn btn-small" disabled={!online || !items?.hasMore} onClick={() => setOffset(n => n + limit)}>{t("next")}</button>
        </div>}
      </div>
    </details>
    {selected && <SharingDialog key={selected} token={selected} guest account={account} onClose={() => setSelected("")} />}
  </>;
}
