import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import type { Bot } from "../types";
import { Icon } from "./Icon";

/** Server sshcomputers.ts: the owner's own machine attached to this bot over SSH (key sealed server-side). */
interface SshTargetItem { id: string; label: string; host: string; port: number; user: string; createdAt: number; lastOkAt: number | null }

/**
 * « Ordinateurs SSH » (server sshcomputers.ts): attach your own machine to this bot — host, port, SSH user and
 * private key. The key is sealed on the server and never resent; the bot runs commands there via `ssh_exec`.
 * Test connects once (and pins the host key) so a refused machine says so here, not mid-task.
 * `removeOnly`: this server cannot connect (no ssh program); the saved keys are listed, only to be removed.
 */
export function BotSshComputers({ bot, removeOnly = false }: { bot: Bot; removeOnly?: boolean }) {
  const t = useT();
  const [label, setLabel] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("22");
  const [user, setUser] = useState("");
  const [key, setKey] = useState("");
  const [list, setList] = useState<SshTargetItem[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/bots/${enc(bot.id)}/ssh-computers`;
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); setNote(null); try { await work(); } catch (e) { setError(errText(e)); } finally { setBusy(false); } };
  const refresh = () => run(async () => { const r = await api<{ targets: SshTargetItem[] }>("GET", base); setList(r.targets); });
  useEffect(() => { if (removeOnly) void refresh(); }, [bot.id, removeOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = () => run(async () => {
    const r = await api<{ targets: SshTargetItem[] }>("POST", base, { label: label.trim(), host: host.trim(), port: Number(port) || 22, user: user.trim(), privateKey: key });
    setList(r.targets); setKey(""); setLabel("");
  });
  const test = (id: string) => run(async () => { const r = await api<{ ok: boolean; detail: string }>("POST", `${base}/${enc(id)}/test`, {}); setNote(r.detail); await refresh(); });
  const remove = (id: string) => run(async () => { await api("DELETE", `${base}/${enc(id)}`); await refresh(); });
  const field = (labelText: string, value: string, set: (v: string) => void, placeholder = "") => (
    <label className="small conv-share-days">{labelText}
      <input className="input input-small" value={value} onChange={(e) => set(e.target.value)} disabled={busy} placeholder={placeholder} />
    </label>
  );
  return (
    <>
      <h3 className="pane-heading">{t("botssh.title")}</h3>
      <p className="muted small">{t(removeOnly ? "botssh.off" : "botssh.hint")}</p>
      {!removeOnly && <div className="conv-share">
        {field(t("botssh.label"), label, setLabel)}
        {field(t("botssh.host"), host, setHost, "pc.example")}
        {field(t("botssh.port"), port, setPort, "22")}
        {field(t("botssh.user"), user, setUser)}
        <label className="small conv-share-days">{t("botssh.key")}
          <textarea className="input input-small" value={key} onChange={(e) => setKey(e.target.value)} disabled={busy} rows={3} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" />
        </label>
        <button type="button" className="btn btn-small" disabled={busy || !host.trim() || !user.trim() || !key.trim()} onClick={() => void add()}><Icon name="external" size={13} /> {t("botssh.add")}</button>
        <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void refresh()}>{t("botann.list")}</button>
      </div>}
      {note && <p className="muted small" role="status">{note}</p>}
      {list && list.length === 0 && <p className="muted small">{t("botssh.empty")}</p>}
      {list && list.length > 0 && (
        <ul className="conv-share-list">
          {list.map((x) => (
            <li key={x.id}><span className="muted small">{x.label} · {x.user}@{x.host}:{x.port}</span>
              {!removeOnly && <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void test(x.id)}>{t("botssh.test")}</button>}
              <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void remove(x.id)}>{t("botssh.remove")}</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </>
  );
}
