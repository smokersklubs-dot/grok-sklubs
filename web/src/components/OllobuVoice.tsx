import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { sideText, useLocale } from "../i18n";
import type { VoiceSettings } from "../types";
import { Icon } from "./Icon";
import { ErrorNote, Toggle } from "./ui";

type Ollobu = NonNullable<VoiceSettings["ollobu"]>;

const TX = {
  fr: {
    title: "Voix Ollobu — native et gratuite",
    intro: "Ton moteur vocal Ollobu devient la voix par défaut de Sklubot : dictée en direct et appel compagnon, qualité premium, aucun prix, aucun frais par usage. Les anciens fournisseurs payants sortent du parcours par défaut.",
    url: "Adresse de ton serveur vocal Ollobu",
    urlPh: "https://voice.your-server.example",
    token: "Jeton du serveur vocal",
    tokenSaved: "Jeton enregistré (scellé, jamais affiché) — tape pour remplacer",
    tokenPh: "Jeton Ollobu (jamais affiché ensuite)",
    save: "Enregistrer",
    saving: "Enregistrement…",
    saved: "Réglage Ollobu enregistré.",
    test: "Tester la connexion",
    testing: "Connexion…",
    consent: "J'accepte d'envoyer ma voix à mon serveur Ollobu",
    consentHint: "Sans cet accord, aucun audio ne part. Tu peux le retirer à tout moment ici : la dictée et l'appel Ollobu s'arrêtent aussitôt, la conversation écrite continue.",
    ready: "Voix Ollobu active : c'est elle qui écoute et qui parle, gratuitement.",
    needsConsent: "Serveur réglé : il ne manque que ton accord ci-dessous pour activer la voix Ollobu.",
    notConfigured: "Pas encore réglée : ajoute l'adresse de ton serveur vocal Ollobu, puis ton accord.",
    fromServer: "Adresse fournie par le serveur (variables d'environnement) : tu peux la remplacer par la tienne.",
  },
  en: {
    title: "Ollobu voice — native and free",
    intro: "Your Ollobu voice engine becomes Sklubot's default voice: live dictation and companion calls, premium quality, no price, no per-use fees. Paid providers leave the default path.",
    url: "Your Ollobu voice server address",
    urlPh: "https://voice.your-server.example",
    token: "Voice server token",
    tokenSaved: "Token saved (sealed, never shown) — type to replace",
    tokenPh: "Ollobu token (never shown afterwards)",
    save: "Save",
    saving: "Saving…",
    saved: "Ollobu setting saved.",
    test: "Test the connection",
    testing: "Connecting…",
    consent: "I agree to send my voice to my Ollobu server",
    consentHint: "Without this agreement, no audio is sent. You can withdraw it here at any time: Ollobu dictation and calls stop at once, written conversation continues.",
    ready: "Ollobu voice is on: it listens and speaks, free of charge.",
    needsConsent: "Server set: only your agreement below is missing to turn the Ollobu voice on.",
    notConfigured: "Not set yet: add your Ollobu voice server address, then your agreement.",
    fromServer: "Address provided by the server (environment variables): you can replace it with your own.",
  },
} as const;

/** Réglages → Voix : le réglage « Voix Ollobu » (adresse + jeton hors du code, consentement révocable, état clair). */
export function OllobuVoiceSection({ onChange }: { onChange?: () => void }) {
  const loc = useLocale();
  const tx = sideText("ollobu", TX, loc);
  const [o, setO] = useState<Ollobu | null>(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => api<{ ollobu: Ollobu }>("GET", "/voice/ollobu").then((r) => { setO(r.ollobu); setUrl(r.ollobu.url); }, (e) => setError(errText(e)));
  useEffect(() => { void load(); }, []);

  const save = async () => {
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await api<{ ollobu: Ollobu }>("PUT", "/voice/ollobu", { url: url.trim(), ...(token.trim() ? { token: token.trim() } : {}) });
      setO(r.ollobu); setUrl(r.ollobu.url); setToken(""); setNote(tx.saved); onChange?.();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const test = async () => {
    setBusy(true); setError(null); setNote(tx.testing);
    try {
      const r = await api<{ ok: boolean; message: string }>("GET", "/voice/ollobu/sante");
      setNote(r.message);
    } catch (e) { setNote(null); setError(errText(e)); } finally { setBusy(false); }
  };
  const consent = async (accord: boolean) => {
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await api<{ ollobu: Ollobu }>("POST", "/voice/ollobu/consentement", { accord });
      setO(r.ollobu); onChange?.();
    } catch (e) { setError(errText(e)); void load(); } finally { setBusy(false); }
  };

  if (!o) return error ? <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote> : null;
  const state = o.configured && o.consent ? tx.ready : o.configured ? tx.needsConsent : tx.notConfigured;
  return (
    <div className="voice-card ollobu-card">
      <h3 className="pane-heading"><Icon name="wave" size={15} /> {tx.title}</h3>
      <p className="muted small">{tx.intro}</p>
      <p className="muted small" role="status">{state}{o.source === "serveur" ? ` ${tx.fromServer}` : ""}</p>
      <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={tx.urlPh} aria-label={tx.url} autoComplete="off" spellCheck={false} />
      <input className="input" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={o.hasToken ? tx.tokenSaved : tx.tokenPh} aria-label={tx.token} autoComplete="off" />
      <div className="action-row">
        <div>
          <p className="action-title">{tx.consent}</p>
          <p className="muted small">{tx.consentHint}</p>
        </div>
        <Toggle checked={o.consent} label={tx.consent} disabled={busy} onChange={(on) => void consent(on)} />
      </div>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      <div className="row-end" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {note && <span className="muted small" role="status">{note}</span>}
        <button type="button" className="btn btn-small" disabled={busy || !o.configured} onClick={() => void test()}>{tx.test}</button>
        <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => void save()}>{busy ? tx.saving : tx.save}</button>
      </div>
    </div>
  );
}
