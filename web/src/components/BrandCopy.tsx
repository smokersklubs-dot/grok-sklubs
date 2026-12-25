/**
 * « Reprendre la charte du compte » (server brand-copy.ts). A project keeps its own brand and never reads the account's by
 * itself; an account that had a kit, facts or a design journal before its bots were in projects chooses which of them take
 * it over:
 *  - BrandCopyPrompt: asked once, at the first opening (User.brandCopy). "Non merci" or closing is an answer too.
 *  - BrandCopySection: the same choice, any time, in Réglages → Pages partagées.
 */
import { useEffect, useId, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { ErrorNote, Modal } from "./ui";

interface Offer { kit: boolean; facts: number; journal: number; sections: { id: string; name: string }[] }
type Done = Offer & { copied: number; full: boolean };

function useOffer(wanted: boolean) {
  const [offer, setOffer] = useState<Offer | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    api<Offer>("GET", "/brand/copy").then((r) => live && setOffer(r), () => {}); // no answer: nothing is offered, nothing is lost
    return () => { live = false; };
  }, [wanted]);
  return [offer, setOffer] as const;
}

function Projects({ offer, picked, onChange, busy }: { offer: Offer; picked: string[]; onChange: (ids: string[]) => void; busy: boolean }) {
  const t = useT();
  return (
    <fieldset className="brand-copy-list" disabled={busy}>
      <legend className="sr-only">{t("brand.copyProjects")}</legend>
      {offer.sections.map((s) => (
        <label key={s.id} className="check-row">
          <input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => onChange(e.target.checked ? [...picked, s.id] : picked.filter((id) => id !== s.id))} /> <span>{s.name}</span>
        </label>
      ))}
    </fieldset>
  );
}

const send = (sectionIds: string[]) => api<Done>("POST", "/brand/copy", { sectionIds });

export function BrandCopyPrompt() {
  const asked = useStore((s) => !!s.user?.brandCopy && !s.user?.onboarding);
  const [offer] = useOffer(asked);
  if (!asked || !offer?.sections.length) return null;
  return <BrandCopyDialog offer={offer} />;
}

export function BrandCopyDialog({ offer }: { offer: Offer }) {
  const t = useT();
  const toast = useStore((s) => s.showToast);
  const [picked, setPicked] = useState(() => offer.sections.map((s) => s.id)); // they all followed it before the update
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = async (ids: string[]) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const r = await send(ids);
      toast(t(r.full ? "brand.copyFull" : ids.length ? "brand.copyDone" : "brand.copyLater"), { label: t("settings.title"), run: () => useStore.getState().openAppSettings("pages") });
      useStore.setState((s) => ({ user: s.user ? { ...s.user, brandCopy: undefined } : s.user }));
    } catch (e) { setError(errText(e)); setBusy(false); }
  };
  return (
    <Modal title={t("brand.copyAsk")} onClose={() => void answer([])} size="sm">
      <div className="modal-body">
        <p className="muted">{t("brand.copyText")}</p>
        <Projects offer={offer} picked={picked} onChange={setPicked} busy={busy} />
        <ErrorNote>{error}</ErrorNote>
        <div className="modal-foot">
          <button type="button" className="btn" disabled={busy} onClick={() => void answer([])}>{t("brand.copyNo")}</button>
          <button type="button" className="btn btn-primary" disabled={busy || !picked.length} onClick={() => void answer(picked)}>{t("brand.copyDo")}</button>
        </div>
      </div>
    </Modal>
  );
}

export function BrandCopySection({ onCopied }: { onCopied: () => void }) {
  const t = useT();
  const id = useId();
  const [offer, setOffer] = useOffer(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!offer?.sections.length && !note) return null;
  const copy = async () => {
    setBusy(true); setNote(null); setError(null);
    try {
      const r = await send(picked);
      setOffer(r); setPicked([]); setNote(t(r.full ? "brand.copyFull" : "brand.copyDone"));
      useStore.setState((s) => ({ user: s.user ? { ...s.user, brandCopy: undefined } : s.user }));
      onCopied();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <section className="brand-kit" aria-labelledby={id}>
      <h3 className="pane-heading" id={id}>{t("brand.copyTitle")}</h3>
      {!!offer?.sections.length && <>
        <p className="muted small">{t("brand.copyText")}</p>
        <Projects offer={offer} picked={picked} onChange={setPicked} busy={busy} />
        <div className="action-row"><button type="button" className="btn btn-small" disabled={busy || !picked.length} onClick={() => void copy()}>{t("brand.copyDo")}</button></div>
      </>}
      {note && <p className="muted small" role="status">{note}</p>}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
