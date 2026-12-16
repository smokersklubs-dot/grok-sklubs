# Qualification du candidat vocal interne

**15 décembre 2026 — candidat GitHub, non déployé.** Branche `fix/voice-streaming-fr`, PR [227](https://github.com/smokersklubs-dot/grok-sklubs/pull/227). Ce lot réconcilie le streaming précédemment préparé avec le moteur natif de la PR 229, puis ajoute Pocket TTS, l’atelier multivoix et la mesure dans les écrans existants.

## État de réception

| Partie | Résultat et portée |
| --- | --- |
| Câblage logiciel du parcours vocal | Implémenté ; tests locaux ciblés réussis |
| Worker Pocket | 36 tests avec modèles simulés et FFmpeg réel ; source officiel 4.0.1 inspecté |
| Worker OmniVoice | 18 tests avec modèle simulé ; laboratoire CC-BY-NC désactivé |
| Préparation multivoix | 6 presets exécutés sur signaux synthétiques ; original et manifeste vérifiés |
| Catalogue et choix par compagnon | Parcours natif, isolation, consentement, écoute simulée et suppression testés |
| Centre d’évaluation vocal | Import et diagnostics locaux ; vrais composants testés dans Chromium |
| Application mobile | Types et 32 tests de logique vocale réussis |
| Chargement du vrai modèle Pocket | NON EXÉCUTÉ : poids autorisés non provisionnés |
| Création des voix personnelles | NON EXÉCUTÉE : référence originale non reçue à la rédaction |
| Écoute/naturalité/identité masculine ou féminine | NON MESURÉES |
| Conversation française et latence acoustique | NON MESURÉES ; corpus et format de preuve disponibles |
| iPhone / Android physiques | NON EXÉCUTÉS dans ce lot |
| Docker et installation réelle | Pas de Docker local ; workflow de build Pocket ajouté, résultat à vérifier sur le commit publié |
| Déploiement, production, stores | NON EXÉCUTÉS |
| Équivalence de qualité avec Grok | NON ÉTABLIE |

## Tests locaux exécutés

### Serveur : 131 tests réussis, aucun ignoré

```sh
node --import tsx --test --test-timeout=120000   server/test/voice-*.test.ts   server/test/skillpass-privacy.test.ts   server/test/skill-evidence.test.ts   server/test/bot-behaviour.test.ts
```

Ces tests couvrent les fournisseurs existants, la progression du flux avant sa fin, l’ordre de lecture, l’interruption, les limites, le contrôle d’accès, la transcription, les appels, les profils et les variantes. Le groupe de préparation comprend 13 tests, avec les six transformations réellement exécutées par FFmpeg sur une sinusoïde originale. Les contrôles mémoire vérifient l’absence d’appel modèle quand les sources sont interdites.

### Web : 30 tests réussis, aucun ignoré

Depuis `web/` :

```sh
SKLUBOT_REQUIRE_BROWSER=1 node --experimental-strip-types --no-warnings   --test --test-concurrency=1   scripts/voice-stream-order.test.mjs   scripts/voice-call-live.test.mjs   scripts/voice-evaluation-report.test.mjs   scripts/voice-evaluation-ui.test.mjs   scripts/voice-evaluation-picker.test.mjs   scripts/evaluation-center.test.mjs
```

Chromium monte les vrais composants React avec API et sons de test : import local, formulaire, consentement, durée, taille, sélection, suppression, mobile EN et desktop FR, navigation clavier et absence de débordement. La trace contient au plus 4 096 événements ; elle exclut audio, transcription et identifiant de compte. Son export est distinct du format de qualification. Le lecteur ne prend jamais un horodatage AudioContext pour une preuve acoustique.

### Mobile : 32 tests réussis, trois suites

Depuis `mobile/` :

```sh
npm run typecheck
npm test -- --runInBand   __tests__/voice.test.ts __tests__/voice-call.test.ts __tests__/voice-config.test.ts
```

La compilation iOS native reste un contrôle GitHub séparé. Ces suites ne simulent pas la fidélité acoustique d’un microphone physique.

### Workers Python : 54 tests réussis, aucun ignoré

```sh
python3 -m unittest discover -s docker/pocket -p 'test_*.py' -v
python3 -m unittest discover -s docker/omnivoice -p 'test_*.py' -v
```

36 tests Pocket et 18 OmniVoice. Authentification, propriétaire, décodage FFmpeg, quotas, stockage atomique, redémarrage, surcharge, sortie WAV/PCM et arrêt sont vérifiés avec modèles simulés. Une revue indépendante a trouvé puis recontrôlé une erreur de fin de flux Pocket : une panne après premiers octets ne termine plus le flux comme une réussite.

Le source du paquet Pocket 4.0.1 a été vérifié sans charger Torch ni récupérer de poids. L’adaptation de ses deux files internes est liée à une empreinte de source : une version différente doit être refusée et revue, pas adoptée silencieusement.

## Corrections issues de la revue

- Secret opérateur des moteurs privés exclusivement issu de la configuration serveur.
- Clé OpenAI opérateur interdite sur une URL personnalisée de compte, y compris au premier envoi HTTP ; régression avec serveur local contrôlé.
- Coûts STT/TTS connus du parcours d’appel rattachés au compagnon concerné.
- Un profil interne absent ou désactivé ne déclare plus un TTS prêt et ne bascule pas implicitement vers la voix du modèle Realtime.
- Langue automatique Pocket fondée sur le worker français, indépendante de la langue de l’interface.
- Profil supprimé : nettoyage des choix de ce propriétaire, sans action sur les autres comptes.
- Interruption : arrêt signalé au moteur natif, vidange sans émission réseau et jointure des threads avant réutilisation du calcul.
- Apprentissage : provenance persistée, paramètres `noLearn` et exclusions de messages vérifiés avant et après le modèle ; propositions en attente d’acceptation.

## Contrôles de construction

Les types serveur/web/mobile et le build serveur/web ont été exécutés localement. Le contrôle de taille reste inchangé. Le contrôle des langues a trouvé un aiguillage FR/EN non conforme dans le nouveau dictionnaire local ; il a été remplacé par une table de langues, sans assouplir le contrôle ni son allowlist. Le bilan machine [local-validation.json](evidence/local-validation.json) consigne les résultats finaux et les empreintes des fichiers testés.

Les workflows existants et le nouveau `voice-engine` doivent être lus sur le **commit publié**. Une réussite d’un ancien commit ne vaut pas réception du nouveau. Le nouveau job image construit seulement Pocket et importe le worker sans réseau ni poids ; il ne valide pas un modèle réel.

## Limites financières et de disponibilité

Les budgets déjà enregistrés sont contrôlés avant les nouvelles opérations et pendant l’appel. Il n’existe pas encore de réservation financière couvrant toutes les unités facturables, ni de réconciliation complète ElevenLabs/infra/téléphonie. Ne pas vendre un coût maximum strict ou un illimité à partir de ces contrôles.

Le worker garde un seul calcul actif. Un noyau de calcul déjà engagé peut devoir atteindre son prochain point d’arrêt ; le verrou est conservé pendant cette attente. Cette propriété évite une superposition de calculs, sans prétendre arrêter physiquement toute instruction en moins de 300 ms.

Les enregistrements, poids, clés et catalogues privés sont exclus du dépôt. Les clones historiques à ancien namespace ne sont pas réattribués automatiquement. Un retour arrière garde les volumes ; une suppression explicite de profil retire ses données.

## Prochaine preuve utile

Provisionner le checkpoint autorisé sur l’environnement de qualification, importer la voix originale, écouter les six candidats et mesurer le premier parcours français sur un appareil physique. Le [dossier technique](INTERNAL-VOICE-ENGINE.md) donne les contrats et la procédure ; le [plan complet](INTERNAL-VOICE-MASTER-PLAN.md) conserve les choix de modèles, les services et le modèle économique à chiffrer.
