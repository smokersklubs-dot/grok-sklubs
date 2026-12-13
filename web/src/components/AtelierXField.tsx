import { useMemo, useRef, useState, type ReactNode } from "react";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import type { Atelier } from "../lib/useAtelier";
import type { CreationDetail } from "../types";
import { Icon, type IconName } from "./Icon";

/**
 * The Atelier's pieces drawn after the owner's mockup (docs/experience/XFIELD-PAGES.md): the page shown in a browser frame
 * (its path, desktop / tablet / phone widths, a zoom, full screen — all real, on the sandboxed preview), the « Édition
 * rapide » of an HTML page (its main title, subtitle, text and button, written into the draft like the code editor does:
 * saved only with « Enregistrer »), and « Aperçu & actions » (compare the versions, ask the responsible agent for a
 * variant in its conversation). Nothing here calls a model by itself.
 */
type Device = "desktop" | "tablet" | "phone";
const DEVICE_W: Record<Device, number | null> = { desktop: null, tablet: 768, phone: 390 };
const DEVICE_ICON: Record<Device, IconName> = { desktop: "monitor", tablet: "aspect", phone: "smartphone" };
const ZOOMS = [50, 75, 100, 125] as const;

export function BrowserFrame({ path, children }: { path: string; children: (style: React.CSSProperties) => ReactNode }) {
  const t = useT();
  const [device, setDevice] = useState<Device>("desktop");
  const [zoom, setZoom] = useState<number>(100);
  const box = useRef<HTMLDivElement>(null);
  const width = DEVICE_W[device];
  const k = zoom / 100;
  const style: React.CSSProperties = { width: width ? `${width}px` : `${100 / k}%`, transform: k !== 1 ? `scale(${k})` : undefined, transformOrigin: "top left" };
  const full = () => { const el = box.current; if (!el) return; if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen?.().catch(() => undefined); };
  return (
    <div className={`xf-browser is-${device}`} ref={box}>
      <div className="xf-browser-bar">
        <span className="xf-browser-dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="xf-browser-url" dir="ltr">{path}</span>
        <span className="xf-browser-tools">
          <span className="xf-seg" role="group" aria-label={t("xf.atelier.device")}>
            {(Object.keys(DEVICE_W) as Device[]).map((d) => (
              <button key={d} type="button" className={device === d ? "is-active" : ""} aria-pressed={device === d} title={t(`xf.atelier.device.${d}` as Key)} aria-label={t(`xf.atelier.device.${d}` as Key)} onClick={() => setDevice(d)}><Icon name={DEVICE_ICON[d]} size={17} /></button>
            ))}
          </span>
          <label className="xf-zoom"><span className="sr-only">{t("xf.atelier.zoom")}</span>
            <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>{ZOOMS.map((z) => <option key={z} value={z}>{z} %</option>)}</select>
          </label>
          <button type="button" className="icon-btn" aria-label={t("xf.atelier.fullscreen")} title={t("xf.atelier.fullscreen")} onClick={full}><Icon name="fullscreen" size={17} /></button>
        </span>
      </div>
      <div className="xf-browser-view">{children(style)}</div>
    </div>
  );
}

/** The texts an « Édition rapide » can change in a page: its first title, subtitle, text and button. */
const QUICK: { key: "title" | "subtitle" | "text" | "button"; sel: string }[] = [
  { key: "title", sel: "h1" },
  { key: "subtitle", sel: "h1 ~ p, h2" },
  { key: "text", sel: "h1 ~ p ~ p, h2 ~ p" },
  { key: "button", sel: "a.cta, .cta, button, a.button, a.btn" },
];

function quickFields(html: string): { key: (typeof QUICK)[number]["key"]; value: string }[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const used = new Set<Element>();
  const out: { key: (typeof QUICK)[number]["key"]; value: string }[] = [];
  for (const q of QUICK) {
    const el = [...doc.querySelectorAll(q.sel)].find((e) => !used.has(e) && e.textContent?.trim());
    if (!el) continue;
    used.add(el);
    out.push({ key: q.key, value: el.textContent!.trim() });
  }
  return out;
}

function applyQuick(html: string, key: (typeof QUICK)[number]["key"], value: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const used = new Set<Element>();
  for (const q of QUICK) {
    const el = [...doc.querySelectorAll(q.sel)].find((e) => !used.has(e) && e.textContent?.trim());
    if (!el) continue;
    used.add(el);
    if (q.key !== key) continue;
    // Only the element's own text changes: an icon or a nested tag inside it stays.
    const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    if (text) text.textContent = value; else el.textContent = value;
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return `${doctype ? `${doctype.trim()}\n` : ""}${doc.documentElement.outerHTML}\n`;
}

export function QuickEdit({ a, path }: { a: Atelier; path: string }) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const html = a.textOf(path);
  const fields = useMemo(() => (html ? quickFields(html) : []), [html]);
  if (!html || !fields.length) return null;
  const readonly = a.state === "readonly";
  return (
    <section className="xf-card xf-section xf-quick-edit" aria-labelledby="xf-quick-edit">
      <header className="xf-section-head">
        <h2 id="xf-quick-edit"><span className="xf-section-icon" aria-hidden="true"><Icon name="sparkle" size={20} /></span><span>{t("xf.atelier.quick")}</span></h2>
        <button type="button" className="icon-btn" aria-expanded={open} aria-controls="xf-quick-fields" aria-label={t("xf.atelier.quick")} onClick={() => setOpen((v) => !v)}><Icon name="chevronDown" size={18} className={open ? "is-up" : ""} /></button>
      </header>
      {open && (
        <div id="xf-quick-fields" className="xf-quick-fields">
          {fields.map((f) => (
            <label key={f.key} className="xf-field">
              <span>{t(`xf.atelier.field.${f.key}` as Key)}</span>
              {f.key === "subtitle" || f.key === "text"
                ? <textarea className="input" rows={2} value={f.value} readOnly={readonly} onChange={(e) => a.edit(path, applyQuick(html, f.key, e.target.value))} />
                : <input className="input" value={f.value} readOnly={readonly} onChange={(e) => a.edit(path, applyQuick(html, f.key, e.target.value))} />}
            </label>
          ))}
          <p className="field-hint">{t("xf.atelier.quickHint")}</p>
        </div>
      )}
    </section>
  );
}

/** « Aperçu & actions »: compare the versions; ask the responsible agent for a variant, in its conversation. */
export function AtelierActions({ cr, onVersions }: { cr: CreationDetail; onVersions: () => void }) {
  const t = useT();
  const bot = useStore((s) => (cr.botId ? s.bots[cr.botId] : undefined));
  return (
    <section className="xf-card xf-section xf-atelier-actions" aria-labelledby="xf-atelier-actions">
      <header className="xf-section-head"><h2 id="xf-atelier-actions"><span className="xf-section-icon" aria-hidden="true"><Icon name="layers" size={20} /></span><span>{t("xf.atelier.actions")}</span></h2></header>
      <p className="xf-section-sub">{t("xf.atelier.actionsLead")}</p>
      {bot && (
        <button type="button" className="xf-quick-btn xf-lift is-primary" onClick={() => useStore.getState().selectBot(bot.id)}>
          <Icon name="sparkle" size={20} /><span>{t("xf.atelier.variant", { name: bot.name })}</span>
        </button>
      )}
      {cr.versions.length > 1 && (
        <button type="button" className="xf-quick-btn xf-lift" onClick={onVersions}>
          <Icon name="layers" size={20} /><span>{t("xf.atelier.compare")}</span><Icon name="chevronRight" size={18} className="xf-quick-go" />
        </button>
      )}
    </section>
  );
}
