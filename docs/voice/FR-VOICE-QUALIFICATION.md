# Qualification de la voix française

**État : NON EXÉCUTÉ.** Protocole préparé le 14 décembre 2026 ; aucun modèle installé, aucune synthèse produite, aucun entraînement lancé et aucun résultat matériel établi par ce kit. Les seuils ci-dessous sont des **objectifs proposés**, pas des performances mesurées ni une équivalence avec Grok.

Cadre : [AGENTS.md](../../AGENTS.md), [handoff release](../release/CODEX-FINAL-RELEASE-HANDOFF.md), [registre des gates](../release/CODEX-FINAL-RELEASE-STATUS.json), [dossier maître](../release/FINAL-RELEASE-V1-MASTER.md), [voix existantes](../VOIX.md). Ce kit qualifie le parcours natif ; il ne crée ni catalogue produit ni serveur concurrent et ne valide pas toute la release.

## 1. Préparer une campagne reproductible

1. Utiliser un compte et une conversation de test isolés, sans données privées SKLUBS, outil externe, appel téléphonique réel, paiement ou notification. Garder les fournisseurs payants désactivés. Réutiliser uniquement les modèles déjà disponibles et autorisés ; une ligne dans la sélection ci-dessous ne signifie pas qu'un poids est installé.
2. Identifier le commit/build exact, les modifications locales éventuelles, l'environnement et la chaîne effective ASR → LLM → TTS → lecteur. Vérifier la voix réellement utilisée, y compris tout repli. Ne pas reprendre les preuves d'un ancien commit.
3. Renseigner les champs `runTemplate` du [corpus JSON](fr-benchmark.json) dans un rapport distinct : révisions et SHA-256 réellement lus des poids, voix, réglages, versions des serveurs, CPU/RAM/GPU/VRAM, OS/client, appareil physique, micro, sortie audio, codec et fréquences réellement utilisés. Une valeur inconnue reste `null` avec sa limite ; ne pas inventer un hash, un transcript ou une mesure.
4. Fixer avant écoute la prononciation voulue de « SKLUBOT » et « SKLUBS », avec validation du propriétaire. La graphie est connue ; la prononciation commerciale n'est pas fixée par ce corpus. Ne pas déclarer ce critère réussi tant que sa cible manque.
5. Recueillir l'accord des personnes enregistrées et fixer conservation/accès aux preuves. Garder l'audio privé hors Git ; le rapport partageable contient des identifiants de cas, valeurs, empreintes et liens autorisés, sans secret ni contenu client.

**Corpus :** 30 nouveaux textes de recette, aucun enregistrement fourni. Ils ont été préparés par un assistant et sont **réservés à l'évaluation**. Ni ces textes, ni leurs synthèses, ni les réponses obtenues ne constituent un jeu d'entraînement autorisé. L'interdiction d'entraîner avec des sorties Claude/OpenAI/Anthropic reste applicable.

## 2. Exécuter trois essais séparés

| Essai | Entrée et référence | Ce qu'il mesure |
|---|---|---|
| Synthèse contrôlée | Lire chaque `text` du corpus avec la voix candidate, via le chemin TTS autorisé existant. Ce texte est la référence attendue. | Prononciation, omissions/répétitions, chiffres/noms, naturel, stabilité. Aucun LLM ne réécrit le texte. |
| Reconnaissance | Un opérateur lit les mêmes textes. Transcrire humainement ce qui a **réellement été dit**, y compris une hésitation ou une erreur de lecture. | WER d'entrée et exactitude des valeurs. Le script prévu ne remplace pas un transcript réel. |
| Conversation de bout en bout | Passer un appel dans SKLUBOT, lire les textes comme tours utilisateur, observer `conversationChecks`. Les réponses ne sont pas préécrites. | Premier son entendu, première réponse utile, interruptions, correction, reprise, cohérence. |

Pour chaque combinaison **modèle + voix + machine + client + réseau** retenue : réaliser au moins **30 tours nominaux mesurés** et **10 interruptions supplémentaires**. Ne pas mélanger ces cohortes pour améliorer les statistiques. Les cas FR-25/26 se lisent après la fin du bot dans la série nominale ; ils sont déclenchés pendant sa parole uniquement dans la série interruption. Conserver tous les essais échoués. Faire trois démarrages à froid séparés ; les présenter avec `n=3`, sans prétendre caractériser leur p95. Une série à chaud de 30 tours reste un pilote, pas une preuve de capacité commerciale.

- **Interruptions :** alterner FR-25 et FR-26, cinq fois chacun, au début, au milieu et à la fin d'une réponse suffisamment longue. Mesurer l'arrêt de l'ancienne voix, l'absence de reprise d'un ancien fragment et la prise en compte de la correction. Inclure la sortie haut-parleur puis un casque ; ne pas fusionner leurs résultats.
- **iPhone physique :** 30 tours sur Safari avec la version iOS et le modèle d'appareil réels. Refaire les interruptions. Tester autorisation/refus du micro, nouveau geste d'activation audio, changement de route Bluetooth, passage arrière-plan/retour, verrouillage/retour et perte/reprise du réseau. Effectuer cinq essais par parcours critique retenu. Rapporter Safari/PWA/app native séparément ; un résultat simulateur ne vaut pas réception iPhone.
- **Réseau et charge :** une campagne Wi-Fi stable, puis les conditions mobiles réellement disponibles. Identifier chaque condition. Tester un seul moteur concurrent à la fois sur la 4060 8 Go pour le premier essai ; noter les autres charges et le pic mémoire. La capacité multiutilisateur nécessite ensuite une campagne distincte.
- **Qualité perçue :** au moins trois auditeurs francophones, ordre A/B aléatoire et identité des modèles masquée, mêmes textes et volume comparable. Noter intelligibilité, naturel, confort, stabilité de la voix et préférence. Rapporter le nombre d'auditeurs/extraits ; une note automatique ne remplace pas cet avis.

## 3. Mesurer le son réellement entendu

Utiliser un enregistrement local consenti qui capte la voix humaine **et la sortie physique du client sur la même horloge** : capture acoustique commune ou montage d'acquisition étalonné. Annoter la forme d'onde et réécouter. Un enregistrement d'écran qui omet le micro ou la sortie n'est pas suffisant. Pour un casque, décrire la méthode qui capture réellement sa sortie ; sinon marquer la mesure acoustique BLOQUÉE. Indiquer la résolution/incertitude de mesure.

| Champ par tour, en ms sur l'horloge de l'enregistrement | Définition |
|---|---|
| `humanSpeechEndMs` | Fin audible de la dernière syllabe du tour utilisateur. Une pause interne de FR-22 n'est pas une fin de tour. |
| `assistantAnyAudioStartMs` | Premier son vocal intelligible du bot, y compris un accusé « D'accord ». Un clic ou bip ne compte pas. |
| `assistantContentStartMs` | Début audible de la première réponse qui apporte le contenu demandé. Les accusés d'attente et phrases de remplissage sont exclus. |
| `humanInterruptionStartMs` | Début audible de l'interruption humaine alors que le bot parle. |
| `interruptedAssistantAudioEndMs` | Fin audible du **dernier fragment de l'ancienne réponse**, y compris s'il reprend à tort plus tard. Distinguer une nouvelle réponse légitime. |

Calculs : `firstSoundMs = assistantAnyAudioStartMs - humanSpeechEndMs`, `usefulResponseMs = assistantContentStartMs - humanSpeechEndMs`, `bargeInStopMs = interruptedAssistantAudioEndMs - humanInterruptionStartMs`. Une réponse utile absente reste `null` et compte comme échec ; aucun remplacement par zéro. Une latence négative ou un bot parlant avant la fin est signalé comme chevauchement/mesure à revoir, pas comme un excellent résultat. Conserver aussi durée de conversation, durée réellement synthétisée, erreurs, coût connu et ressources.

### Diagnostic Web facultatif, Vite DEV uniquement

Dans la console de la session **locale de développement Vite** qui sert ce code :

```js
const voiceDiag = await import('/src/lib/voiceDiagnostics.ts');
voiceDiag.enableVoiceDiagnostics(true);
// Effectuer l'appel depuis l'interface native, puis :
const voiceTrace = voiceDiag.getVoiceDiagnostics();
voiceDiag.enableVoiceDiagnostics(false);
console.log(voiceTrace);
```

La trace est locale et désactivée par défaut. Elle contient `events` (`event`, `atMs`, parfois `audioId` / `startsInMs`) et `dropped`. Elle ne collecte pas de texte/audio/identifiant de compte et n'exporte rien automatiquement. Limite : 4 096 événements ; `dropped > 0` signifie une trace incomplète. Conserver `voiceTrace` avant de désactiver, car l'activation/désactivation réinitialise le tampon. Ne pas promettre cet import dans un build de production.

`vad-end-received`, `transcript-final-received`, `chunk-received`, `chunk-scheduled`, `barge-in-requested`, `barge-in-confirmed` et `playback-stopped` aident à localiser le délai. **Ils ne prouvent ni la fin physique de la voix humaine ni le son entendu.** `startsInMs` représente une programmation AudioContext. Ne pas soustraire directement ces temps aux horodatages acoustiques d'une autre horloge ; documenter leur alignement si nécessaire. Une trace seule reste une preuve technique partielle.

## 4. Calculer et décider sans masquer les échecs

- **WER séparés :** `WER_ASR` sur parole humaine → transcript reconnu ; `WER_TTS` sur texte attendu → mots effectivement prononcés, transcrits par un humain. Une retranscription automatique du TTS peut aider, mais ses erreurs ne sont pas automatiquement celles du synthétiseur. Formule corpus : `(substitutions + suppressions + insertions) / mots de référence`, sans moyenne simple des pourcentages par phrase.
- **Normalisation fixée avant test :** Unicode NFC, minuscules, ponctuation retirée, apostrophes/tirets comme séparateurs, espaces réunis. Conserver les accents. Les nombres doivent être convertis des deux côtés avec la même règle déterministe versionnée, sans LLM évaluateur. À défaut, publier le WER brut et marquer le WER normalisé NON CALCULÉ ; le format « 12 » / « douze » ne suffit pas à prouver une erreur de nombre.
- **Noms et valeurs séparés :** utiliser les `entities` du JSON comme valeurs canoniques. Compter exactitude des noms, montants, dates/heures et nombres avec leur numérateur/dénominateur. Une valeur omise compte comme incorrecte quand sa restitution est attendue. Respecter les rôles `corrected` / `rejected` : répéter la valeur rejetée comme correcte échoue. En conversation, scorer en plus l'application de la correction ; un simple « d'accord » ne prouve pas sa mémorisation.
- **Statistiques :** donner `n_attempted`, `n_valid`, échecs, données manquantes, p50 et p95 pour chaque cohorte. Convention : valeurs valides triées, rang `ceil(p*n)` (1-indexé). Les absences restent dans le taux d'échec et sont exclues uniquement du calcul numérique, avec justification visible. Ne pas publier un p95 global mélangeant voix, réseaux, appareils, chaud/froid ou synthèse seule/conversation.

| Critère pilote, conditions calmes / Wi-Fi stable | Objectif proposé, NON MESURÉ |
|---|---|
| Réponse utile de bout en bout | p50 ≤ 1 200 ms ; p95 ≤ 2 500 ms ; au moins 30 tours valides et tous les échecs déclarés |
| Arrêt audible sur interruption | p95 ≤ 300 ms sur au moins 10 essais ; zéro reprise de l'ancienne réponse |
| Reconnaissance du français | WER_ASR normalisé ≤ 8 % ; méthode et nombre de mots publiés |
| Synthèse contrôlée | WER_TTS normalisé ≤ 2 % ; aucune troncature ou duplication non expliquée |
| Noms / montants / dates / nombres critiques | 100 % sur les éléments attendus du corpus, avec dénominateurs et cible de prononciation des marques validée |
| Parcours nominal et iPhone retenu | Zéro échec non résolu, blocage du lecteur ou reprise incohérente sur la campagne déclarée |
| Avis humain | Moyenne proposée ≥ 4/5 en intelligibilité et confort ; naturel/stabilité détaillés, sans présenter cette moyenne comme un MOS de laboratoire |

Verdict par configuration : NON EXÉCUTÉ → PASS_LOCAL / PASS_PHYSICAL / FAIL / BLOCKED / SKIP, accompagné du commit/build et des preuves. Un SKIP ou une donnée manquante ne devient jamais PASS. Réception commerciale, charge, déploiement et autorisation propriétaire restent des gates distincts.

## 5. Voix sans redevance à comparer, sans installation implicite

Documentation primaire vérifiée le 14 décembre 2026. « Gratuit » désigne ici les droits déclarés sous conditions, **pas** le CPU/GPU, l'hébergement, la maintenance ni l'enregistrement humain. Le taux d'échantillonnage ne prouve pas à lui seul une qualité HD.

| Candidat et identifiant précis | Sortie native | Droits documentés / réserve | Position dans l'essai |
|---|---:|---|---|
| [Pocket TTS](https://github.com/kyutai-labs/pocket-tts), français, `estelle` | 24 kHz | Code MIT ; poids [CC BY 4.0](https://huggingface.co/kyutai/pocket-tts) ; référence [developpeuse-3.wav](https://huggingface.co/kyutai/tts-voices/blob/main/unmute-prod-website/developpeuse-3.wav) CC0 selon la [carte du catalogue](https://huggingface.co/kyutai/tts-voices). Respecter les conditions d'accès du modèle. | Candidat CPU avec sortie par morceaux ; non présumé intégré. [Démo](https://kyutai.org/pocket-tts/). |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), `ff_siwis`, `lang_code='f'` | 24 kHz | Code/poids Apache 2.0 ; données françaises SIWIS CC BY 4.0. La carte mentionne aussi des données synthétiques de fournisseurs propriétaires non nommés : provenance historique intégrale non certifiée. | Mesurer d'abord l'intégration existante ; une seule voix FR dans le [catalogue](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md). [Démo](https://huggingface.co/spaces/hexgrad/Kokoro-TTS). |
| Piper `fr_FR-siwis-medium` ; `fr_FR-upmc-medium` : Jessica `0`, Pierre `1` | 22,05 kHz | Moteur [GPL-3.0-or-later](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md) ; SIWIS CC BY 4.0, UPMC CC BY-SA 4.0. Lire chaque carte et la [chaîne de données](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md), figer la révision. | Baseline CPU existante. UPMC actuel exige Piper 1.5+ ; vérifier le binaire réel. [Échantillons](https://rhasspy.github.io/piper-samples/). |
| [Qwen3-TTS CustomVoice](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice), `Ryan`, `Aiden`, `Serena`, `Vivian` | 24 kHz | Code/poids Apache 2.0. Français pris en charge, mais presets natifs anglais pour Ryan/Aiden et chinois pour Serena/Vivian ; aucun preset français natif déclaré parmi ces quatre. | Candidat local GPU ; ne pas garantir latence ou capacité 8 Go. Audition française obligatoire. [Démo](https://huggingface.co/spaces/Qwen/Qwen3-TTS). |

Conserver licence du code, licence/révision des poids, origine de la voix, droits des données de référence et attribution dans des champs distincts. Les dossiers Kyutai `expresso/` et `ears/` sont non commerciaux et sont exclus de ce comparatif commercial. Une autorisation de voix clonée n'est pas remplacée par une licence de code. Les documents du dépôt ne certifient pas un produit « au niveau de Grok ».

## 6. Choisir, conditionner, puis affiner seulement si nécessaire

1. **Choisir :** comparer les voix existantes avec le même corpus et le même chemin audio. Régler lexique, segmentation, débit et lecture avant de changer les poids.
2. **Conditionner :** avec une voix humaine autorisée, préparer une référence propre et la réutiliser via le moteur compatible. Cela ne modifie pas les poids. Qwen documente aussi [VoiceDesign puis prompt réutilisable](https://github.com/QwenLM/Qwen3-TTS#voice-design-then-clone) pour une voix originale. Aucun clonage de la voix de Grok ou d'une personne sans droits.
3. **Fine-tuner :** uniquement pour une faiblesse reproductible après les étapes précédentes, avec un jeu séparé autorisé, humain et traçable, excluant ce corpus de recette et les sorties propriétaires Claude/OpenAI/Anthropic. Le [guide Qwen](https://github.com/QwenLM/Qwen3-TTS/blob/main/finetuning/README.md) décrit un locuteur, `audio`, `text`, `ref_audio` et une référence stable ; il ne fixe pas de quantité universelle d'heures. Le [guide Pocket](https://github.com/kyutai-labs/pocket-tts/blob/main/training/README.md) présente des recettes de création depuis zéro : ses 200/2 000 heures ne sont pas une exigence pour choisir Estelle, et sa recette réduite d'entraînement indique environ 16 Go de VRAM, pas une validation RTX 4060 8 Go.

Ne lancer ni téléchargement massif, ni entraînement, ni génération facturée en exécutant ce kit. Le livrable de cette étape est un rapport de mesures réelles et un choix motivé ; si un accès ou un appareil manque, consigner le blocage et poursuivre seulement les essais indépendants autorisés.
