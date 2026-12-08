import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { isLocale, setLocale, useT, type Key } from "../i18n";
import { useReducedMotion } from "../lib/useReducedMotion";
import { COLORS, PALETTES } from "../components/plush/catalog.mjs";
import { PlushPortrait } from "../components/plush/PlushPortrait";
import { BoulePilot, type PilotAngle } from "../components/plush3d/BoulePilot";
import { PilotAudioTest } from "./PilotAudioTest";
import "./plush-pilot-review.css";

const STATES = ["idle", "listening", "thinking", "speaking", "happy", "sleeping"] as const;
type State = typeof STATES[number];
const ANGLES: PilotAngle[] = ["front", "threeQuarter", "side", "back"];
const STORAGE_KEY = "sklubot.plush.pilot.color.v1";
function initialColor(): string {
  const requested = new URLSearchParams(location.search).get("color");
  if (COLORS.some(color => color.id === requested)) return requested!;
  try { const saved = localStorage.getItem(STORAGE_KEY); if (COLORS.some(color => color.id === saved)) return saved!; }
  catch { /* Saving is explicit and reports any later write failure. */ }
  return "violet";
}

function PlushPilotReview() {
  const t = useT();
  const reduced = useReducedMotion();
  const [colorId, setColorId] = useState(initialColor);
  const [state, setState] = useState<State>("idle");
  const [angle, setAngle] = useState<PilotAngle>("front");
  const [paused, setPaused] = useState(false);
  const [compare, setCompare] = useState(false);
  const [manualLevel, setManualLevel] = useState(.45);
  const [audioLevel, setAudioLevel] = useState(0);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [notice, setNotice] = useState<"plush3d.saved" | "plush.storageError" | null>(null);
  const selectedColor = COLORS.find(color => color.id === colorId) ?? COLORS[0];
  const playing = useCallback((active: boolean) => { setAudioPlaying(active); }, []);
  const shownState = audioPlaying ? "speaking" : state;
  const level = audioPlaying ? audioLevel : state === "speaking" ? manualLevel : 0;
  useEffect(() => { document.title = `${t("plush3d.title")} · SKLUBOT`; }, [t]);
  const save = () => {
    try { localStorage.setItem(STORAGE_KEY, colorId); setNotice("plush3d.saved"); }
    catch { setNotice("plush.storageError"); }
  };

  return <main className="plush-pilot-review" data-testid="plush-pilot-review"
    style={{ "--pilot-color": selectedColor.hex } as CSSProperties}>
    <nav className="pilot-nav" aria-label="SKLUBOT">
      <a href={`?dev=plush&lang=${document.documentElement.lang}`} className="pilot-brand">SKLUBOT<span>STUDIO</span></a>
      <a href={`?dev=plush&lang=${document.documentElement.lang}`} className="pilot-collection-link">{t("plush3d.collection")} <span aria-hidden="true">↗</span></a>
    </nav>
    <header className="pilot-heading">
      <p className="pilot-eyebrow"><span aria-hidden="true" /> {t("plush3d.tag")} <span className="pilot-divider" aria-hidden="true">/</span> {t("plush.shape.01")}</p>
      <h1>{t("plush3d.title")}</h1>
      <p>{t("plush3d.intro")}</p>
    </header>

    <div className="pilot-layout">
      <section className="pilot-visual" aria-label={t("plush3d.label")}>
        <div className="pilot-stage" data-testid="pilot-stage">
          <div className="pilot-stage-label"><span className="pilot-live-dot" aria-hidden="true" />{t("plush3d.volume")}</div>
          <BoulePilot colorId={colorId} state={shownState} level={level} angle={angle} paused={paused} />
          {compare && <aside className="pilot-reference" data-testid="pilot-reference">
            <PlushPortrait selection={{ shapeId: "01", colorId }} state="idle" reducedMotion decorative />
            <span>{t("plush3d.reference")}</span>
          </aside>}
          <div className="pilot-stage-footer"><strong>01 <span>{t("plush.shape.01")}</span></strong><span>{t(selectedColor.labelKey as Key)}</span></div>
        </div>
        <div className="pilot-stage-controls">
          <button type="button" aria-pressed={paused} data-testid="pilot-pause" onClick={() => setPaused(value => !value)}>
            <span aria-hidden="true">{paused ? "▷" : "Ⅱ"}</span>{t(paused ? "plush3d.resume" : "plush3d.pause")}
          </button>
          <button type="button" aria-pressed={compare} data-testid="pilot-compare" onClick={() => setCompare(value => !value)}>{t("plush3d.compare")}</button>
        </div>
        <p className="pilot-interaction-hint">{t(reduced ? "plush3d.reduced" : "plush3d.hint")}</p>
        <fieldset className="pilot-angles"><legend>{t("plush3d.view")}</legend>
          {ANGLES.map(value => <button type="button" key={value} aria-pressed={angle === value}
            data-testid={`pilot-angle-${value}`} onClick={() => setAngle(value)}>{t(`plush3d.${value}`)}</button>)}
        </fieldset>
      </section>

      <aside className="pilot-settings">
        <section className="pilot-colors" aria-labelledby="pilot-color-title">
          <div className="pilot-section-heading"><h2 id="pilot-color-title">{t("plush.chooseColor")}</h2><span>12</span></div>
          {PALETTES.map(palette => <fieldset className="pilot-palette" key={palette.id}>
            <legend>{t(palette.labelKey as Key)}</legend>
            <div className="pilot-swatch-grid">{COLORS.filter(color => color.family === palette.id).map(color => <button
              type="button" key={color.id} aria-pressed={colorId === color.id} aria-label={t(color.labelKey as Key)}
              data-testid={`pilot-color-${color.id}`} onClick={() => { setColorId(color.id); setNotice(null); }}>
              <span className="pilot-swatch" style={{ backgroundColor: color.hex }} aria-hidden="true" />
              <span>{t(color.labelKey as Key)}</span>
            </button>)}</div>
          </fieldset>)}
          <button type="button" className="pilot-save" data-testid="pilot-save" onClick={save}>{t("plush3d.save")}</button>
          <p className="pilot-save-status" role="status" aria-live="polite">{notice ? t(notice) : ""}</p>
        </section>

        <section className="pilot-reactions" aria-labelledby="pilot-state-title">
          <h2 id="pilot-state-title">{t("plush3d.state")}</h2>
          <div className="pilot-state-grid">{STATES.map(value => <button type="button" key={value}
            disabled={audioPlaying} aria-pressed={shownState === value} data-testid={`pilot-state-${value}`}
            onClick={() => setState(value)}>{t(`character.state.${value}`)}</button>)}</div>
          <p className="pilot-demo-note">{t("plush3d.simulation")}</p>
          {state === "speaking" && !audioPlaying && <label className="pilot-level">{t("plush3d.level")}
            <input type="range" min="0" max="1" step="0.01" value={manualLevel} data-testid="pilot-level"
              onChange={event => setManualLevel(Number(event.target.value))} />
          </label>}
          <PilotAudioTest onLevel={setAudioLevel} onPlaying={playing} />
          <p className="pilot-demo-note">{t("plush3d.measure")}</p>
        </section>
      </aside>
    </div>

    <footer className="pilot-roadmap"><span className="pilot-roadmap-number" aria-hidden="true">02</span>
      <div><h2>{t("plush3d.accessories")}</h2><p>{t("plush3d.accessoriesHint")}</p></div>
    </footer>
  </main>;
}

export function mountPlushPilotReview(root: HTMLElement): void {
  const requested = new URLSearchParams(location.search).get("lang");
  void setLocale(isLocale(requested) ? requested : "fr").then(() => createRoot(root).render(<PlushPilotReview />));
}
