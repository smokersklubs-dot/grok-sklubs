// DEV only (?dev=tripo-studio&view=anim): Boule 01 from the optimised GLB, animated by the plush3d engine
// (BoulePilot asset="glb"). State buttons, voice amplitude, touch, wave/hop, mobile/desktop model, FPS and weight.
// The states are a demonstration: nothing here proves a real model task or a real call.
import { useEffect, useRef, useState } from "react";
import { useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { COLORS } from "../../components/plush/catalog.mjs";
import { BoulePilot, type PilotControls } from "../../components/plush3d/BoulePilot";
import "./boule-anim-lab.css";

const STATES = [
  ["idle", "idle"], ["listening", "listening"], ["thinking", "thinking"], ["speaking", "speaking"],
  ["happy", "success"], ["sad", "error"], ["surprised", "interrupted"], ["waiting", "waiting"], ["sleeping", "sleeping"],
] as const;
const URLS = { mobile: "/companions/boule-01/boule-01-mobile.glb", desktop: "/companions/boule-01/boule-01-desktop.glb", ultra: "/companions/boule-01/boule-01-ultra.glb" };
type Quality = keyof typeof URLS;

export function BouleAnimLab() {
  const t = useT();
  const reduced = useReducedMotion();
  const params = new URLSearchParams(location.search);
  const [state, setState] = useState<string>(params.get("state") ?? "idle");
  const [level, setLevel] = useState(0.5);
  const [autoVoice, setAutoVoice] = useState(false);
  const [voice, setVoice] = useState(0);
  const [touchLoop, setTouchLoop] = useState(false);
  const [quality, setQuality] = useState<Quality>(() => { const q = params.get("quality"); return q === "mobile" || q === "ultra" ? q : "desktop"; });
  const [colorId, setColorId] = useState("violet");
  const [stats, setStats] = useState({ fps: 0, triangles: 0, loadMs: 0, tier: "" });
  const [bytes, setBytes] = useState<Record<string, number>>({});
  const controls = useRef<PilotControls | null>(null);
  useEffect(() => { document.title = `${t("bouleAnim.title")} · SKLUBOT`; }, [t]);
  useEffect(() => {
    for (const [key, url] of Object.entries(URLS)) {
      void fetch(url, { method: "HEAD" }).then((res) => {
        const size = Number(res.headers.get("content-length"));
        if (size) setBytes((prev) => ({ ...prev, [key]: size }));
      }).catch(() => undefined);
    }
  }, []);
  useEffect(() => {
    const id = setInterval(() => {
      const d = controls.current?.getDiagnostics();
      if (d) setStats({ fps: d.fps, triangles: d.triangles, loadMs: d.loadMs, tier: d.tier });
    }, 500);
    return () => clearInterval(id);
  }, []);
  // A simulated voice: syllables of 120–260 ms with random loudness (no audio is played or recorded).
  useEffect(() => {
    if (!autoVoice || state !== "speaking") { setVoice(0); return; }
    let raf = 0, next = 0, target = 0, value = 0, last = 0;
    const tick = (now: number) => {
      if (now > next) { target = Math.random() < 0.2 ? 0 : 0.25 + Math.random() * 0.75; next = now + 120 + Math.random() * 140; }
      value += (target - value) * Math.min(1, (now - (last || now)) / 60); last = now;
      setVoice(value); raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoVoice, state]);
  useEffect(() => {
    if (!touchLoop) return;
    const id = setInterval(() => controls.current?.poke(), 1800);
    return () => clearInterval(id);
  }, [touchLoop]);
  const shownLevel = state === "speaking" ? (autoVoice ? voice : level) : 0;
  const mb = (n?: number) => n ? `${(n / 1048576).toFixed(1).replace(".", ",")} Mo` : "…";

  return <main className="boule-lab" data-testid="boule-anim-lab">
    <header>
      <a href="?dev=tripo-studio">{t("bouleAnim.back")}</a>
      <h1>{t("bouleAnim.title")}</h1>
      <p>{t("bouleAnim.intro")}</p>
    </header>
    <div className="boule-lab-layout">
      <section className="boule-lab-stage" data-testid="boule-lab-stage">
        <BoulePilot key={quality} colorId={colorId} state={state} level={shownLevel} asset="glb" quality={quality} controls={controls} />
        <p className="boule-lab-hint">{t(reduced ? "bouleAnim.reduced" : "bouleAnim.hint")}</p>
      </section>
      <section className="boule-lab-controls" aria-label={t("bouleAnim.states")}>
        <fieldset><legend>{t("bouleAnim.states")}</legend>
          {STATES.map(([id, value]) => <button type="button" key={id} aria-pressed={state === value}
            data-testid={`boule-state-${id}`} onClick={() => setState(value)}>{t(`bouleAnim.state.${id}` as Key)}</button>)}
        </fieldset>
        <label className="boule-lab-range">{t("bouleAnim.voice")} <output>{Math.round(shownLevel * 100)} %</output>
          <input type="range" min={0} max={100} value={Math.round(level * 100)} data-testid="boule-voice"
            onChange={(e) => { setLevel(Number(e.target.value) / 100); setState("speaking"); }} />
        </label>
        <label className="boule-lab-check"><input type="checkbox" checked={autoVoice} data-testid="boule-auto-voice"
          onChange={(e) => { setAutoVoice(e.target.checked); if (e.target.checked) setState("speaking"); }} /> {t("bouleAnim.autoVoice")}</label>
        <div className="boule-lab-row">
          <button type="button" data-testid="boule-touch" onClick={() => controls.current?.poke()}>{t("bouleAnim.touch")}</button>
          <button type="button" data-testid="boule-wave" onClick={() => controls.current?.trigger("wave")}>{t("bouleAnim.wave")}</button>
          <button type="button" data-testid="boule-hop" onClick={() => controls.current?.trigger("hop")}>{t("bouleAnim.hop")}</button>
        </div>
        <label className="boule-lab-check"><input type="checkbox" checked={touchLoop} data-testid="boule-touch-loop"
          onChange={(e) => setTouchLoop(e.target.checked)} /> {t("bouleAnim.touchLoop")}</label>
        <fieldset><legend>{t("bouleAnim.quality")}</legend>
          {(Object.keys(URLS) as Quality[]).filter((q) => q !== "ultra" || bytes.ultra).map((q) => <button type="button" key={q} aria-pressed={quality === q}
            data-testid={`boule-quality-${q}`} onClick={() => setQuality(q)}>{t(`bouleAnim.${q}`)} · {mb(bytes[q])}</button>)}
        </fieldset>
        <label className="boule-lab-range">{t("bouleAnim.color")}
          <select value={colorId} onChange={(e) => setColorId(e.target.value)} data-testid="boule-color">
            {COLORS.map((c) => <option key={c.id} value={c.id}>{t(c.labelKey as Key)}</option>)}
          </select>
        </label>
        <dl className="boule-lab-stats" data-testid="boule-stats">
          <dt>{t("bouleAnim.fps")}</dt><dd data-testid="boule-fps">{stats.fps}</dd>
          <dt>{t("bouleAnim.triangles")}</dt><dd>{stats.triangles.toLocaleString()}</dd>
          <dt>{t("bouleAnim.weight")}</dt><dd>{mb(bytes[quality])} · {stats.tier}</dd>
          <dt>{t("bouleAnim.load")}</dt><dd>{stats.loadMs ? `${stats.loadMs} ms` : "…"}</dd>
        </dl>
        <p className="boule-lab-hint">{t("bouleAnim.fallbackNote")}</p>
      </section>
    </div>
  </main>;
}
