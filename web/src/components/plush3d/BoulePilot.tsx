import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { useT } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { PlushPortrait } from "../plush/PlushPortrait";
import type { createBouleRenderer } from "./boule-renderer.mjs";
import "./pilot.css";

export type PilotAngle = "front" | "threeQuarter" | "side" | "back";
export type PilotStatus = "loading" | "ready" | "fallback";
type Renderer = ReturnType<typeof createBouleRenderer>;
export type PilotControls = Pick<Renderer, "poke" | "trigger" | "step" | "getDiagnostics">;
type DiagnosticHost = HTMLDivElement & { getPlushDiagnostics?: Renderer["getDiagnostics"] };

/** One opt-in 3D pilot. Loading Three.js never blocks the existing portrait. */
export function BoulePilot({ colorId, state = "idle", level = 0, angle = "front", paused = false,
  label, onStatus, asset = "procedural", quality = "auto", controls }: {
  colorId: string; state?: string; level?: number; angle?: PilotAngle; paused?: boolean;
  label?: string; onStatus?: (status: PilotStatus) => void;
  /** "glb": the optimised, animated Tripo model (web/public/companions/boule-01/); "procedural": the first pilot. */
  asset?: "procedural" | "glb"; quality?: "auto" | "mobile" | "desktop" | "ultra";
  /** Receives poke/trigger/diagnostics while the renderer lives (DEV review pages). */
  controls?: MutableRefObject<PilotControls | null>;
}) {
  const t = useT();
  const reducedMotion = useReducedMotion();
  const host = useRef<DiagnosticHost>(null);
  const renderer = useRef<Renderer | null>(null);
  const [status, setStatus] = useState<PilotStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const latest = useRef({ colorId, state, level, angle, paused, reducedMotion });
  latest.current = { colorId, state, level, angle, paused, reducedMotion };
  const controlsRef = useRef(controls);
  controlsRef.current = controls;

  useEffect(() => {
    let active = true;
    let instance: Renderer | null = null;
    const element = host.current;
    const report = (next: PilotStatus) => {
      if (!active) return;
      setStatus(next);
      onStatusRef.current?.(next);
    };
    report("loading");
    const fail = () => {
      report("fallback");
      // The callback can run during construction, before `instance` is assigned.
      queueMicrotask(() => { instance?.dispose(); if (renderer.current === instance) renderer.current = null; });
    };
    void import("./boule-renderer.mjs").then(({ createBouleRenderer: create }) => {
      if (!active || !element) return;
      try {
        instance = create(element, { ...latest.current, asset, quality, onError: fail, onReady: () => report("ready") });
        renderer.current = instance;
        if (controlsRef.current) controlsRef.current.current = instance;
        if (import.meta.env.DEV) { element.getPlushDiagnostics = () => instance!.getDiagnostics(); (element as DiagnosticHost & { plushControls?: PilotControls }).plushControls = instance; }
        if (instance.getDiagnostics().disposed) fail();
      } catch { fail(); }
    }).catch(fail);
    return () => {
      active = false;
      if (controlsRef.current && controlsRef.current.current === instance) controlsRef.current.current = null;
      instance?.dispose();
      if (renderer.current === instance) renderer.current = null;
      if (element) delete element.getPlushDiagnostics;
    };
  }, [attempt, asset, quality]);

  useEffect(() => {
    renderer.current?.update({ colorId, state, level, angle, paused, reducedMotion });
  }, [colorId, state, level, angle, paused, reducedMotion]);

  return <div className="plush-pilot" data-testid="plush-pilot" data-status={status} data-asset={asset}
    data-color={colorId} data-state={state} data-paused={paused || reducedMotion ? "true" : "false"}
    role="group" aria-label={label ?? t("plush3d.label")}>
    <div ref={host} className="plush-pilot-canvas" data-testid="plush-pilot-canvas"
      style={{ visibility: status === "ready" ? "visible" : "hidden" }}>
      <button type="button" className="plush-pilot-touch" aria-label={t("plush3d.touch")}
        disabled={paused || reducedMotion || status !== "ready"}
        onClick={event => { if (event.detail === 0) renderer.current?.poke(); }} />
    </div>
    {status !== "ready" && <div className="plush-pilot-fallback">
      <PlushPortrait selection={{ shapeId: "01", colorId }} state="idle" reducedMotion
        decorative label={label ?? t("plush3d.label")} />
      <div className="plush-pilot-notice" role="status">
        <span>{t(status === "loading" ? "plush3d.loading" : "plush3d.fallback")}</span>
        {status === "fallback" && <button type="button" className="btn btn-small"
          onClick={() => setAttempt(value => value + 1)}>{t("plush3d.retry")}</button>}
      </div>
    </div>}
  </div>;
}
