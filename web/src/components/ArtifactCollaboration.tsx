import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, ApiError, enc, errText } from "../api";
import { useStore } from "../store";
import { askConfirm } from "../lib/ask";
import { dateTime } from "../lib/format";
import {
  canComment, guestPreview, guestRoles, proposalBody, MAX_SOURCE_BYTES,
  type Collaboration, type GuestRole, type Member,
} from "../lib/artifactCollaboration";
import { useSharingText } from "./artifactSharingText";
import { ArtifactDataEditor } from "./ArtifactDataEditor";
import { AppDataBackup } from "./AppDataBackup";
import { ArtifactFrame } from "./ArtifactFrame";
import { InstallAppButton } from "./InstallAppButton";
import { ConfirmButton, ErrorNote, Loading, Modal } from "./ui";

export function ArtifactCollaboration({ token, title = "" }: { token: string; title?: string }) {
  const [open, setOpen] = useState(false);
  const t = useSharingText();
  const account = useStore(s => s.user?.id);
  return <>
    <button className="btn btn-small" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("sharing")}</button>
    {open && account && <SharingDialog key={account + token} token={token} title={title} account={account} onClose={() => setOpen(false)} />}
  </>;
}

type ChangeRole = (id: string, role: GuestRole | null) => Promise<void>;
function Grant({ member, save, busy }: { member: Member; save: ChangeRole; busy: boolean }) {
  const t = useSharingText();
  const [role, setRole] = useState(member.role);
  return <div className="field">
    <label className="field">{member.name}
      <select className="input" value={role ?? ""} disabled={busy}
        onChange={e => setRole(guestRoles.find(r => r === e.target.value) ?? null)}>
        <option value="">{t("none")}</option>
        {guestRoles.map(r => <option value={r} key={r}>{t(r)}</option>)}
      </select>
    </label>
    {role !== member.role && <>
      {!role && <p className="field-hint is-error">{t("revoke")}</p>}
      <ConfirmButton key={role ?? "revoke"} className={role ? "btn btn-small" : "btn btn-small btn-ghost-danger"}
        disabled={busy} label={t(role ? "save" : "none")} onConfirm={() => save(member.id, role)} />
    </>}
  </div>;
}

type Copy = { token: string; title: string; botId: string };
interface DialogProps { token: string; title?: string; account: string; guest?: boolean; onClose: () => void }

export function SharingDialog({ token, title = "", account, guest = false, onClose }: DialogProps) {
  const t = useSharingText();
  const [info, setInfo] = useState<Collaboration | null>(null);
  const [draft, setDraft] = useState<{ text: string; version: number } | null>(null);
  const [comment, setComment] = useState("");
  const [dirtyScopes, setDirty] = useState({ personal: false, shared: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copy, setCopy] = useState<Copy | null>(null);
  const [bot, setBot] = useState("");
  const [ticks, setTicks] = useState(0);
  const mounted = useRef(false);
  const bots = useStore(s => s.bots);
  const destinations = Object.values(bots).filter(b => !b.access && b.kind === "agent");
  const path = "/pages/" + enc(token);
  const refresh = () => { setError(""); setSaved(false); setTicks(n => n + 1); };
  const denied = () => { setInfo(null); setDraft(null); setComment(""); setDirty({ personal: false, shared: false }); };
  useEffect(() => {
    const controller = new AbortController();
    mounted.current = true;
    setBusy(true);
    void api<Collaboration>("GET", path + "/collaboration", undefined, controller.signal, account).then(next => {
      if (controller.signal.aborted) return;
      if (guest === (next.role === "owner") || (guest && !guestRoles.some(r => r === next.role))) { denied(); throw Error(t("none")); }
      setInfo(next);
    }).catch(e => {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) denied();
      setError(errText(e));
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => { mounted.current = false; controller.abort(); };
  }, [path, guest, account, ticks]);
  const post = async (suffix: string, payload: unknown, done?: (result: unknown) => void) => {
    if (busy || !info || useStore.getState().user?.id !== account) return;
    setBusy(true); setError(""); setSaved(false);
    try {
      const result = await api("POST", path + suffix, payload, undefined, account);
      if (!mounted.current) return;
      done?.(result); setSaved(true);
      if (suffix === "/duplicate") setBusy(false);
      else setTicks(n => n + 1);
    } catch (e) {
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) denied();
      setError(e instanceof ApiError && e.status === 409 ? t("stale") : errText(e));
      setBusy(false);
    }
  };
  const leave = async (action: () => void) => {
    if (comment.trim() || draft || dirtyScopes.personal || dirtyScopes.shared) {
      if (!await askConfirm(t("discard"), { danger: true })) return;
    }
    if (mounted.current && useStore.getState().user?.id === account) action();
  };
  const preview = info && guest && guestPreview(info.preview, location.origin, token, info.version);
  const proposal = info && draft ? proposalBody(info, draft) : null;
  return createPortal(<Modal size={guest ? "xl" : "lg"} title={info?.title || t("sharing")} onClose={() => void leave(onClose)}>
    <div className="modal-body">
      <div className="modal-foot">
        {info && <span className="chip">{t(info.role)}</span>}
        {info && preview && <InstallAppButton token={token} title={info.title} />}
        <button type="button" className="btn btn-small" onClick={refresh} disabled={busy}>{t("refresh")}</button>
        {busy ? <Loading /> : saved && !error && <span role="status">{t("saved")}</span>}
      </div>
      <ErrorNote>{error}</ErrorNote>
      {info && <>
        {guest && (preview
          ? <ArtifactFrame guest={true} token={token} title={info.title} src={preview} style={{width:"100%", minHeight:320}} />
          : <ErrorNote>{t("none")}</ErrorNote>)}
        {info.role === "owner" && <details open>
          <summary>{t("access")}</summary>
          <p className="field-hint">{t("warning")}</p>
          <p className="field-hint">{t("permissions")}</p>
          {info.members.length === 0 && <p className="muted small">{t("noMembers")}</p>}
          {info.members.map(m => <Grant key={m.id + ":" + m.role} member={m} busy={busy}
            save={(userId, role) => post("/collaboration", { userId, role })} />)}
        </details>}
        <details>
          <summary>{t("comments")} ({info.comments.length})</summary>
          {info.comments.map((item, index) => <div key={index} className="field">
            <span className="field-label">{item.name} · {dateTime(item.at)}</span>
            <p className="work-card-note">{item.text}</p>
          </div>)}
          {canComment(info.role) && <div className="field">
            <textarea className="input" rows={3} value={comment} aria-label={t("comments")} maxLength={2000}
              onChange={e => setComment(e.target.value)} disabled={busy} />
            <button type="button" className="btn btn-small" disabled={busy || !comment.trim()}
              onClick={() => void post("/comments", { text: comment.trim() }, () => setComment(""))}>{t("send")}</button>
          </div>}
        </details>
        {info.role === "editor" && (info.source || draft) && <details>
          <summary>{t("propose")} · {info.format === "react" ? "React JSON" : "HTML"}</summary>
          <textarea className="input" rows={10} spellCheck={false} aria-label={t("proposal")} disabled={busy}
            value={draft?.text ?? info.source ?? ""} maxLength={MAX_SOURCE_BYTES + 1}
            onChange={e => setDraft(e.target.value === info.source ? null : { text: e.target.value, version: draft?.version ?? info.version })} />
          {draft && !proposal && <ErrorNote>{draft.version !== info.version ? t("stale") : t("invalid")}</ErrorNote>}
          <div className="modal-foot">
            <button type="button" className="btn btn-small" disabled={busy || !proposal}
              onClick={() => proposal && void post("/proposals", proposal, () => setDraft(null))}>{t("propose")}</button>
            {draft && <ConfirmButton label={t("refresh")} className="btn btn-small" disabled={busy} onConfirm={() => setDraft(null)} />}
          </div>
        </details>}
        {(info.role === "owner" || info.role === "editor") && info.proposals.length > 0 && <details>
          <summary>{t("changes")} ({info.proposals.length})</summary>
          {info.source && <label className="field">{t("source")} · v{info.version}
            <textarea className="input" readOnly rows={7} value={info.source} />
          </label>}
          {info.proposals.map(p => <div className="field" key={p.id}>
            <label className="field">{t("proposal")} · {p.name} · v{p.version}
              <textarea className="input" readOnly rows={7} value={p.text} />
            </label>
            {info.role === "owner" && <div className="modal-foot">
              <ConfirmButton className="btn btn-small" label={t("accept")} disabled={busy || !info.source || p.version !== info.version}
                onConfirm={() => post("/proposals/" + p.id, { accept: true })} />
              <ConfirmButton className="btn btn-small btn-ghost-danger" label={t("reject")} disabled={busy}
                onConfirm={() => post("/proposals/" + p.id, { accept: false })} />
            </div>}
          </div>)}
        </details>}
        {(["personal", "shared"] as const).map(scope => <ArtifactDataEditor key={scope} role={info.role} token={token} scope={scope}
          onDraft={dirty => setDirty(old => ({ ...old, [scope]: dirty }))} onDenied={() => { denied(); setError(t("none")); }} />)}
        {info.role === "owner" && <div className="app-install-bar"><AppDataBackup token={token} title={title} /></div>}
        <details>
          <summary>{t("copy")}</summary>
          <p className="field-hint">{t("empty")}</p>
          <label className="field">{t("destination")}
            <select className="input" value={bot} onChange={e => { setBot(e.target.value); setCopy(null); }} disabled={busy}>
              <option value="">—</option>
              {destinations.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          {copy ? <button className="btn btn-small" type="button" onClick={() => void leave(() => {
            useStore.getState().selectBot(copy.botId);
            if (useStore.getState().selectedId === copy.botId) { onClose(); useStore.getState().showArtifact(copy); }
          })}>{t("open")} · {copy.title}</button>
            : <button type="button" className="btn btn-small" disabled={busy || !destinations.some(b => b.id === bot)}
              onClick={() => void post("/duplicate", { botId: bot }, result => setCopy(result as Copy))}>{t("copy")}</button>}
        </details>
      </>}
    </div>
  </Modal>, document.body);
}
