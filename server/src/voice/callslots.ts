/**
 * Appels simultanés : un appel vocal fait tourner la reconnaissance et la synthèse sur le processeur du serveur, donc
 * on borne le nombre d'appels en même temps — au total (VOICE_MAX_CALLS, 3 par défaut : ce qu'une seule reconnaissance
 * whisper.cpp suit sans perdre de phrase sur 4 processeurs, d'après une simulation, docs/VOIX.md) et par personne
 * (VOICE_MAX_CALLS_PER_USER, 2 par défaut : un deuxième onglet ou appareil). Au-delà, l'appel est fermé avec le code
 * 4429 et l'appli dit « Trop d'appels en cours, réessaie dans un instant » ; l'appel suivant passe dès qu'une place se libère.
 */
const num = (v: string | undefined, d: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(max, n) : d;
};
export const MAX_CALLS = num(process.env.VOICE_MAX_CALLS, 3, 500);
export const MAX_CALLS_PER_USER = num(process.env.VOICE_MAX_CALLS_PER_USER, 2, 20);
export const CLOSE_TOO_MANY_CALLS = 4429;

const perUser = new Map<string, number>();
let total = 0;

/** Takes a place for this person's call; returns its release (call it once, when the call ends), or null when full. */
export function takeCallSlot(userId: string, limits = { all: MAX_CALLS, user: MAX_CALLS_PER_USER }): (() => void) | null {
  const mine = perUser.get(userId) ?? 0;
  if (total >= limits.all || mine >= limits.user) return null;
  total++;
  perUser.set(userId, mine + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    total--;
    const n = (perUser.get(userId) ?? 1) - 1;
    if (n > 0) perUser.set(userId, n); else perUser.delete(userId);
  };
}
export const activeCalls = () => total;
