/** Development-only review of the existing renderer; no user account, API calls or persisted edits. */
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Character } from "../components/Character";
import { useCompanionChoice } from "../components/CompanionPicker";
import { CharacterEditor } from "../components/CharacterEditor";
import { DEFAULT_CHARACTER, type AvatarColor, type AvatarShape } from "../types";
import { CHARACTER_STATES, resolveCharacterState, type CharacterState } from "../lib/characterState";
import { useReducedMotion } from "../lib/useReducedMotion";
import { createAudioLevelSource } from "../lib/audioLevel";
import { getVoiceLevel, voiceAudioStarted, voiceStopped } from "../lib/voiceLevel";
import { setLocale, useT } from "../i18n";
import "./character-review.css";

const FAMILIES = [["mascot", "Mascotte"], ["dots", "Points"], ["muse", "Muse"]] as const;
/** `&only=one` (the 144 px Mascotte alone) or `&only=grid` (the 12 characters, no editor): web/scripts/perf-character.mjs. */
const ONLY = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("only");

function CharacterReview() {
  const t = useT();
  // The classic mascot: the browser tests check its face, eyes and mouth (companions are pictures, see companions.test.mjs).
  const [look, setLook] = useState<typeof DEFAULT_CHARACTER>({ ...DEFAULT_CHARACTER, type: "mascot" });
  const [shape, setShape] = useState<AvatarShape>("pebble");
  const [color, setColor] = useState<AvatarColor>("indigo");
  const choice = useCompanionChoice({ shape, color, character: look });
  const [base, setBase] = useState<CharacterState>("idle");
  const [celebration, setCelebration] = useState(false);
  const [dark, setDark] = useState(false);
  const [audio, setAudio] = useState(false);
  const [error, setError] = useState("");
  // Unmounting every character (and the editor) lets the browser tests check that nothing keeps running afterwards.
  const [shown, setShown] = useState(true);
  const context = useRef<AudioContext | null>(null);
  const meter = useRef<HTMLOutputElement>(null);
  const reduced = useReducedMotion();
  const state = resolveCharacterState(base, false, celebration);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => () => {
    const ctx = context.current;
    context.current = null;
    voiceStopped();
    if (ctx && ctx.state !== "closed") void ctx.close();
  }, []);
  const levelSource = useCallback(() => {
    const value = getVoiceLevel();
    if (meter.current) meter.current.value = `${Math.round(value * 100)} %`;
    return value;
  }, []);
  const stopAudio = () => {
    const ctx = context.current;
    context.current = null;
    voiceStopped();
    if (ctx && ctx.state !== "closed") void ctx.close();
    if (meter.current) meter.current.value = "0 %";
    setAudio(false);
  };
  const playAudio = async () => {
    stopAudio();
    setError("");
    try {
      const ctx = new AudioContext();
      context.current = ctx;
      await ctx.resume();
      if (context.current !== ctx) return;
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      gain.connect(analyser);
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 12, ctx.sampleRate);
      const samples = buffer.getChannelData(0);
      // Three levels separated by actual silence; explicitly a test signal, not synthetic speech.
      const levels = [0.08, 0, 0.22, 0, 0.035, 0];
      for (let i = 0; i < samples.length; i++) {
        const time = i / ctx.sampleRate;
        const phase = time % 2;
        const edge = Math.min(1, phase / 0.03, (2 - phase) / 0.03);
        samples[i] = levels[Math.floor(time / 2)] * edge * Math.sin(2 * Math.PI * 220 * time);
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.onended = () => {
        source.disconnect();
        if (context.current !== ctx) return;
        stopAudio();
        setBase("idle");
      };
      voiceAudioStarted(createAudioLevelSource(analyser));
      setCelebration(false);
      setBase("speaking");
      setAudio(true);
      source.start();
    } catch (err) {
      stopAudio();
      setError(err instanceof Error ? err.message : "Lecture audio indisponible");
    }
  };

  return <main className="character-review">
    <header>
      <p className="character-review-kicker">Vérification du personnage actuel</p>
      <h1>La même identité, des réactions fidèles.</h1>
      <p>Composants réels de l’application, avec des réglages de démonstration. Les modifications de cette page ne sont pas enregistrées.</p>
      <a href="?dev=characters&frame=390">Voir à la largeur d’un téléphone</a>
    </header>
    <section className="character-review-controls" aria-label="Scénarios de vérification">
      <label>Situation <select className="input" value={base} onChange={(e) => { stopAudio(); setBase(e.target.value as CharacterState); }}>
        {CHARACTER_STATES.map((value) => <option key={value} value={value}>{t(`character.state.${value}`)}</option>)}
      </select></label>
      <label><input type="checkbox" checked={celebration} onChange={(e) => setCelebration(e.target.checked)} /> Célébration simultanée</label>
      <label><input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} /> Thème sombre</label>
      <label><input type="checkbox" checked={shown} onChange={(e) => { if (!e.target.checked) { stopAudio(); setBase("idle"); } setShown(e.target.checked); }} /> Afficher les personnages</label>
      <p role="status">Expression : <strong>{t(`character.state.${state}`)}</strong> · Mouvement réduit du système : <strong>{reduced ? "actif" : "inactif"}</strong></p>
    </section>
    {shown && <><section className="character-review-grid" aria-label="Les trois familles existantes">
      {FAMILIES.slice(0, ONLY === "one" ? 1 : 3).map(([type, name]) => {
        const bot = { name, shape, color, character: { ...look, type } };
        return <article key={type}>
          <h2>{name}</h2>
          <div className="character-review-large"><Character bot={bot} size={144} state={state} interactive levelSource={audio ? levelSource : undefined} /></div>
          {ONLY !== "one" && <div className="character-review-sizes">{[24, 40, 80].map((size) => <div key={size}><Character bot={bot} size={size} state={state} interactive levelSource={audio ? levelSource : undefined} /><span>{size} px</span></div>)}</div>}
        </article>;
      })}
    </section>
    <section className="character-review-audio" aria-label="Contrôle du son réel">
      <h2>Réaction au son et aux silences</h2>
      <p>Signal de contrôle de 12 secondes : son modéré, silence, son plus fort, silence, son faible, silence.</p>
      <div><button className="btn" onClick={() => void playAudio()} disabled={audio}>Jouer le signal de contrôle</button> <button className="btn" onClick={() => { stopAudio(); setBase("idle"); }} disabled={!audio}>Arrêter le son</button> <span>Niveau mesuré : <output ref={meter}>0 %</output></span></div>
      {error ? <p role="alert">{error}</p> : null}
    </section>
    {!ONLY && <section className="character-review-editor" aria-label="Éditeur existant">
      <h2>Réglages du personnage</h2>
      <CharacterEditor choice={choice} name="Aperçu" shape={shape} color={color} character={look} onShape={setShape} onColor={setColor} onCharacter={setLook} />
    </section>}</>}
  </main>;
}

export function mountCharacterReview(root: HTMLElement): void {
  document.title = "Vérification du personnage — Sklubot";
  setLocale("fr");
  if (new URLSearchParams(location.search).get("frame") === "390") {
    createRoot(root).render(<main className="character-review-phone"><a href="?dev=characters">Revenir à la vue bureau</a><iframe title="Personnage à 390 pixels" src="?dev=characters" width={390} height={844} /></main>);
    return;
  }
  createRoot(root).render(<CharacterReview />);
}
