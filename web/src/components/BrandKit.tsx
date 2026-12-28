import { useStore } from "../store";
import { ValidatedFactsSection } from "./ValidatedFacts";
import { DesignJournal } from "./PageKeep";
import { BrandCopySection } from "./BrandCopy";
import { useEffect, useId, useState, type FormEvent } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { ConfirmButton, ErrorNote, Field } from "./ui";
import "./BrandKit.css";

type Colors = { primary: string; accent: string; background: string; text: string };
type CreativeBrief = { audience: string; objective: string; identity: string; scene: string };
const EMPTY_BRIEF: CreativeBrief = { audience: "", objective: "", identity: "", scene: "" };
const BRIEF_KEYS = ["audience","objective","identity","scene"] as const;
interface Brand { creativeBrief?: CreativeBrief; briefRevision?: string; briefApproved?: boolean; name: string; colors: Colors; fonts: { heading: string; body: string }; logo: string; tone: string; avoid: string }

const EMPTY: Brand = { name: "", colors: { primary: "#1f3a5f", accent: "#0f9d6b", background: "#f7f4f0", text: "#1b1b1b" }, fonts: { heading: "", body: "" }, logo: "", tone: "", avoid: "" };
const KEYS = ["primary", "accent", "background", "text"] as const;
const HEX = /^#[0-9a-f]{6}$/i;

/** WCAG contrast of two #rrggbb colours (same formula as the server, botthemes.ts). */
function contrast(a: string, b: string) {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * « Charte de marque » (Settings → Pages): a project's colours, fonts, logo and tone, given to its companions so their pages,
 * artifacts, pictures and videos look like the brand (server brandkit.ts). The text colour must stay readable.
 */
export function BrandSettings() {
  const t = useT();
  const id = useId();
  const sections = useStore((s) => s.sections);
  const [picked, setPicked] = useState(() => {
    const s = useStore.getState();
    return s.selectedId ? s.bots[s.selectedId]?.sectionId ?? "" : "";
  });
  const selected = sections.some((p) => p.id === picked) ? picked : "";
  const scope = selected ? "?sectionId=" + encodeURIComponent(selected) : "";
  const [copies, setCopies] = useState(0); // the account's brand was copied into projects: read the open one again
  // Remount the three editors together. A delayed response cannot refill another project's form.
  return <>
    {sections.length > 0 && <Field label={t("brand.project")} htmlFor={id} hint={t("brand.projectHint")}>
      <select className="input" id={id} value={selected} onChange={(e) => setPicked(e.target.value)}>
        <option value="">{t("sections.noProject")}</option>
        {sections.map((s) => <option key={s.id} value={s.id}>{t("sections.project", { name: s.name })}</option>)}
      </select>
    </Field>}
    {sections.length > 0 && <BrandCopySection onCopied={() => setCopies((n) => n + 1)} />}
    <BrandKitSection key={"brand" + scope + copies} scope={scope} />
    <ValidatedFactsSection key={"facts" + scope + copies} scope={scope} />
    <DesignJournal key={"journal" + scope + copies} scope={scope} />
  </>;
}

export function BrandKitSection({ scope = "", onChanged }: { scope?: string; onChanged?: () => void }) {
  const account=useStore(s=>s.user?.id);
  return account ? <BrandKitForm key={account+scope} account={account} scope={scope} onChanged={onChanged}/> : null;
}
function BrandKitForm({scope,account,onChanged}:{scope:string;account:string;onChanged?:()=>void}) {
  const t = useT();
  const id = useId();
  const ownApi = async <T,>(method:string, body?:unknown):Promise<T> => {
    if(useStore.getState().user?.id!==account)throw Error("Account changed");
    const result=await api<T>(method,"/brand"+scope,body,undefined,account);
    if(useStore.getState().user?.id!==account)throw Error("Account changed");
    return result;
  };
  const [brand, setBrand] = useState<Brand>(EMPTY);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    ownApi<{ brand: Brand | null }>("GET").then((r) => { if (dead) return; if (r.brand) setBrand(r.brand); setSaved(!!r.brand); }, (e) => !dead && setError(errText(e)));
    return () => { dead = true; };
  }, [scope]);

  const set = <K extends keyof Brand>(k: K, v: Brand[K]) => { setBrand((b) => ({ ...b, [k]: v, briefRevision: undefined, briefApproved: false })); setNote(null); };
  const setColor = (k: keyof Colors, v: string) => set("colors", { ...brand.colors, [k]: v });
  const allHex = KEYS.every((k) => HEX.test(brand.colors[k]));
  const ratio = allHex ? contrast(brand.colors.text, brand.colors.background) : 0;
  const readable = ratio >= 4.5;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await ownApi<{ brand: Brand }>("PUT", brand);
      setBrand(r.brand); setSaved(true); setNote(t("brand.saved")); onChanged?.();
    } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  const decideBrief = async (approve: boolean) => {
    if (!brand.briefRevision) return;
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await ownApi<{brand: Brand}>("PUT", { ...brand, ...(approve ? {approveBrief: brand.briefRevision} : {revokeBrief: brand.briefRevision}) });
      setBrand(r.brand); setNote(t(approve ? "brand.brief.approved" : "brand.brief.draft"));
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const clear = async () => {
    setError(null);
    try { await ownApi("DELETE"); setBrand(EMPTY); setSaved(false); setNote(t("brand.cleared")); onChanged?.(); } catch (err) { setError(errText(err)); }
  };

  const fontStack = (f: string) => (f ? `"${f}", system-ui, sans-serif` : undefined);
  return (
    <section className="brand-kit" aria-labelledby={`${id}h`}>
      <h3 className="pane-heading" id={`${id}h`}>{t("brand.title")}</h3>
      <p className="muted small">{t("brand.hint")}</p>
      <form className="editor" onSubmit={submit}>
        <Field label={t("brand.name")} htmlFor={`${id}n`}>
          <input id={`${id}n`} className="input" value={brand.name} maxLength={60} onChange={(e) => set("name", e.target.value)} disabled={saved === null || busy} />
        </Field>
        <fieldset className="brand-colors">
          <legend className="field-label">{t("brand.colors")}</legend>
          {KEYS.map((k) => (
            <div className="brand-color" key={k}>
              <input type="color" aria-label={t(`brand.color.${k}`)} value={HEX.test(brand.colors[k]) ? brand.colors[k] : "#000000"} onChange={(e) => setColor(k, e.target.value)} disabled={saved === null || busy} />
              <label className="small" htmlFor={`${id}c${k}`}>{t(`brand.color.${k}`)}</label>
              <input id={`${id}c${k}`} className="input input-narrow num" value={brand.colors[k]} maxLength={7} spellCheck={false} onChange={(e) => setColor(k, e.target.value.trim())} aria-invalid={!HEX.test(brand.colors[k]) || undefined} disabled={saved === null || busy} />
            </div>
          ))}
          {allHex && <p className={`field-hint ${readable ? "" : "is-error"}`}>{t(readable ? "brand.contrastOk" : "brand.contrastLow", { ratio: ratio.toFixed(1) })}</p>}
        </fieldset>
        <div className="form-cols is-even">
          <Field label={t("brand.fontHeading")} htmlFor={`${id}fh`} hint={t("brand.fontHint")}>
            <input id={`${id}fh`} className="input" value={brand.fonts.heading} maxLength={60} onChange={(e) => set("fonts", { ...brand.fonts, heading: e.target.value })} disabled={saved === null || busy} />
          </Field>
          <Field label={t("brand.fontBody")} htmlFor={`${id}fb`}>
            <input id={`${id}fb`} className="input" value={brand.fonts.body} maxLength={60} onChange={(e) => set("fonts", { ...brand.fonts, body: e.target.value })} disabled={saved === null || busy} />
          </Field>
        </div>
        <Field label={t("brand.logo")} htmlFor={`${id}l`} hint={t("brand.logoHint")}>
          <input id={`${id}l`} className="input" value={brand.logo} maxLength={200} spellCheck={false} placeholder="brand/logo.svg" onChange={(e) => set("logo", e.target.value)} disabled={saved === null || busy} />
        </Field>
        <Field label={t("brand.tone")} htmlFor={`${id}t`} hint={t("brand.toneHint")}>
          <textarea id={`${id}t`} className="input" rows={2} maxLength={400} value={brand.tone} onChange={(e) => set("tone", e.target.value)} disabled={saved === null || busy} />
        </Field>
        <Field label={t("brand.avoid")} htmlFor={`${id}a`} hint={t("brand.avoidHint")}>
          <textarea id={`${id}a`} className="input" rows={2} maxLength={300} value={brand.avoid} onChange={(e) => set("avoid", e.target.value)} disabled={saved === null || busy} />
        </Field>
        <fieldset className="editor">
          <legend className="field-label">{t("brand.brief.title")}</legend>
          <p className="field-hint">{t("brand.brief.hint")}</p>
          {BRIEF_KEYS.map((key) => <Field key={key} label={t(`brand.brief.${key}`)} htmlFor={`${id}-brief-${key}`}>
            <textarea id={`${id}-brief-${key}`} className="input" rows={2} maxLength={500}
              value={(brand.creativeBrief ?? EMPTY_BRIEF)[key]}
              onChange={(e) => set("creativeBrief", {...(brand.creativeBrief ?? EMPTY_BRIEF), [key]:e.target.value})}
              disabled={saved === null || busy} />
          </Field>)}
          <div className="action-row">
            <span className="muted small" role="status">{t(brand.briefApproved ? "brand.brief.approved" : "brand.brief.draft")}</span>
            {brand.briefRevision && (brand.briefApproved || (brand.creativeBrief?.audience && brand.creativeBrief.objective && brand.creativeBrief.identity)) &&
             <button type="button" className="btn btn-small" onClick={()=>void decideBrief(!brand.briefApproved)} disabled={busy}>
               {t(brand.briefApproved ? "brand.brief.revoke" : "brand.brief.approve")}
             </button>}
          </div>
        </fieldset>
        {allHex && (
          <div className="brand-preview" aria-hidden="true" style={{ background: brand.colors.background, color: brand.colors.text, fontFamily: fontStack(brand.fonts.body) }}>
            <span className="brand-preview-title" style={{ fontFamily: fontStack(brand.fonts.heading) }}>{brand.name || t("brand.previewTitle")}</span>
            <span className="brand-preview-body">{t("brand.previewBody")}</span>
            <span className="brand-preview-cta" style={{ background: brand.colors.primary, color: contrast(brand.colors.primary, "#ffffff") >= 4.5 ? "#ffffff" : "#111111" }}>{t("brand.previewCta")}</span>
            <span className="brand-preview-rule" style={{ background: brand.colors.accent }} />
          </div>
        )}
        <div className="action-row">
          <button type="submit" className="btn btn-primary btn-small" disabled={busy || saved === null || !allHex || !readable}>{t("brand.save")}</button>
          {saved && <ConfirmButton className="btn btn-small" label={t("brand.clear")} confirmLabel={t("brand.clearConfirm")} onConfirm={clear} />}
          {note && <span className="muted small" role="status">{note}</span>}
        </div>
      </form>
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
