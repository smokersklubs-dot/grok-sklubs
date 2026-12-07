# Voix temps réel

Voir aussi [`docs/VOIX.md`](../VOIX.md).

## Existant (lu)

- Appels : micro du navigateur → serveur (`voice/session.ts`), détection de parole (`vad.ts`), transcription
  (`transcribe.ts`), réponse du bot, synthèse (`speak.ts`). Voix : Fish Audio s3-pro par défaut (PR 48), Kokoro, Piper.
- Option **temps réel** OpenAI Realtime (désactivée par défaut, clé OpenAI du compte) : la voix répond vite et délègue
  tout le reste au bot par une seule fonction `ask_bot` ; elle n'agit jamais seule (`voice/realtime.ts`).
- Mémos vocaux, appels de rappel (`remindercall.ts`), consentement voix / visage.

## Mesuré

Rien. L'API du bot ne transporte pas l'audio.

## Manques

- Pas de mesure de latence (fin de parole → début de réponse).
- Voix par défaut d'un compte = Piper, cause principale d'une voix médiocre (conseiller Fish Audio).

## Cible (I05, I07)

- Harnais : fichiers audio de test dans les 7 langues, mesure de la transcription (taux d'erreur de mots) et de la latence.
- Étudier un second fournisseur temps réel par API officielle, sur le même modèle `ask_bot`.
