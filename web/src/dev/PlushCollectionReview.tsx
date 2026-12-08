/** Development-only collection review. Demo choices use their own local namespace. */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { isLocale, setLocale, useT, type Key } from "../i18n";
import { useReducedMotion } from "../lib/useReducedMotion";
import { PlushCollectionPicker } from "../components/plush/PlushCollectionPicker";
import { DEFAULT_SELECTION, validateSelection, type PlushSelection } from "../components/plush/catalog.mjs";
import { readPlushSelection, writePlushSelection } from "../components/plush/selection-storage.mjs";
import "./plush-review.css";

const DEMO_ACCOUNT = "preview";
const DEMO_BOT = "collection";
const DEMO_STATES = ["idle", "listening", "thinking", "speaking", "working", "waiting", "happy", "sleeping"] as const;
type DemoState = typeof DEMO_STATES[number];

function readInitialSelection(): { value: PlushSelection; saved: PlushSelection | null; storageError: boolean } {
  const params = new URLSearchParams(location.search);
  let fromUrl: PlushSelection | null = null;
  let saved: PlushSelection | null = null;
  let storageError = false;
  if (params.has("shape") || params.has("color")) {
    try {
      fromUrl = validateSelection({ shapeId: params.get("shape"), colorId: params.get("color") });
    } catch {
      // An incomplete or unknown URL choice falls back to the saved demo/default.
    }
  }
  try {
    saved = readPlushSelection(localStorage, DEMO_ACCOUNT, DEMO_BOT);
  } catch {
    storageError = true;
  }
  return { value: fromUrl ?? saved ?? DEFAULT_SELECTION, saved, storageError };
}

function PlushCollectionReview() {
  const t = useT();
  const reducedMotion = useReducedMotion();
  const [initial] = useState(readInitialSelection);
  const [value, setValue] = useState<PlushSelection>(initial.value);
  const [saved, setSaved] = useState<PlushSelection | null>(initial.saved);
  const [state, setState] = useState<DemoState>("idle");
  const [message, setMessage] = useState<"plush.saved" | "plush.storageError" | null>(initial.storageError ? "plush.storageError" : null);
  const applied = saved?.shapeId === value.shapeId && saved?.colorId === value.colorId;

  useEffect(() => {
    document.title = `${t("plush.title")} · SKLUBOT`;
  }, [t]);

  const onChange = (next: PlushSelection) => {
    setValue(next);
    setMessage(null);
  };
  const onApply = () => {
    try {
      const next = writePlushSelection(localStorage, DEMO_ACCOUNT, DEMO_BOT, value);
      setSaved(next);
      setMessage("plush.saved");
    } catch {
      setMessage("plush.storageError");
    }
  };

  return <main className="plush-review" data-testid="plush-review" data-reduced-motion={reducedMotion ? "true" : "false"}>
    <header className="plush-review-header">
      <div className="plush-review-intro">
        <p className="plush-review-brand"><span aria-hidden="true" />SKLUBOT</p>
        <h1>{t("plush.title")}</h1>
        <p className="plush-review-description">{t("plush.mode")}</p>
        <a className="plush-review-pilot-link" href={`?dev=plush-pilot&lang=${document.documentElement.lang}`}>{t("plush3d.open")} <span aria-hidden="true">↗</span></a>
      </div>
      <div className="plush-review-total" data-testid="plush-review-count">
        <strong>216</strong>
        <span>{t("plush.count")}</span>
      </div>
    </header>

    <section className="plush-review-demo" aria-labelledby="plush-review-demo-title" aria-describedby="plush-review-demo-hint">
      <div className="plush-review-demo-heading">
        <h2 id="plush-review-demo-title">{t("plush.demo")}</h2>
        <p id="plush-review-demo-hint">{t("plush.demoHint")}</p>
      </div>
      <div className="plush-review-states" role="group" aria-label={t("plush.demo")}>
        {DEMO_STATES.map(next => <button type="button" key={next}
          aria-pressed={state === next} data-testid={`plush-demo-state-${next}`}
          onClick={() => setState(next)}>
          <span className="plush-review-state-dot" aria-hidden="true" />
          {t(`character.state.${next}` as Key)}
        </button>)}
      </div>
    </section>

    <p className={`plush-review-status${message === "plush.storageError" ? " is-error" : ""}`}
      role="status" aria-live="polite" aria-atomic="true" data-testid="plush-review-status">
      {message ? t(message) : ""}
    </p>

    <PlushCollectionPicker value={value} onChange={onChange} onApply={onApply}
      applied={applied} previewState={state} previewLevel={0} />
  </main>;
}

export function mountPlushCollectionReview(root: HTMLElement): void {
  const requestedLocale = new URLSearchParams(location.search).get("lang");
  const locale = isLocale(requestedLocale) ? requestedLocale : "fr";
  void setLocale(locale).then(() => createRoot(root).render(<PlushCollectionReview />));
}
