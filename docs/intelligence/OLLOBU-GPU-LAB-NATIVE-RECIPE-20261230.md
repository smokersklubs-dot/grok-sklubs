# Ollobu — recettes natives GPU et préparation du sélecteur · 30 décembre 2026

Base de réconciliation : `48fed725210b3edfdc76c9b0b479672b0b1e4bee` (PR brouillon #489). Les preuves V3 et V4 et les six cas natifs existants restent intactes. Aucun nouveau notebook, achat, déploiement, service permanent ou accès à la production.

## État mesuré

- [Kaggle V3](OLLOBU-GPU-LAB-KAGGLE-V3-20261230.md) : Qwen et Muse, 24/24 vrais essais texte ; activité GPU simultanée attestée.
- [Kaggle V4](OLLOBU-GPU-LAB-KAGGLE-V4-20261230.md) : deux MP4 vrais, H.264, 17 images, 448×256 à 16 fps, 57,333 et 50,049 s hors chargement ; les deux GPU sont utilisés successivement. Qualité visuelle non qualifiée. Quota nominal final 25 h 35 min, suivi Kaggle clos.
- MiniCPM5 et FLUX.2 gardent leurs résultats historiques distincts ; les cinq modèles ne sont pas déclarés opérationnels dans Ollobu.

## Recette native

`GET /api/qualification/local-gpu/status` expose le plan de qualification en lecture seule, dans le lab propriétaire et après authentification. `POST /api/qualification/local-gpu/text` utilise le catalogue fixe `server/src/local-gpu-lab-cases.ts`. Les six cas natifs existants sont préservés, et les six prompts exacts du notebook Kaggle sont disponibles (JSON partagé, 11 identifiants uniques).

| Cas Kaggle | Identifiant Ollobu | Contrôle |
|---|---|---|
| arithmétique | kaggle-arithmetic | 391 |
| JSON | json-v1 | objet exact status=ok, count=3 |
| code | kaggle-code | seule fonction add, somme, éventuellement docstring |
| français | kaggle-french | traduction affirmative de la phrase |
| classification | kaggle-classification | delivered |
| raisonnement | kaggle-reasoning | 13 |

Pour les trois modèles présélectionnés, deux répétitions de chacun des six cas donnent 36 requêtes. Les 60 cas de la campagne historique incluent deux modèles exclus ; ne pas les présenter comme 60 nouveaux essais de ces trois modèles. La recette native ajoute les autres cas et les quatre médias existants. Le code généré n'est jamais exécuté : le contrôle statique du cas add est volontairement plus strict que le test AST historique et peut refuser des variantes valides. Les scores ne sont donc pas directement interchangeables. Le service utilise une réponse structurée pour JSON et ne mesure pas directement le premier token GPU.

## Sélecteur après qualification

Les propositions restent consultatives : MiniCPM5 pour texte rapide, Muse pour texte général, Qwen pour évaluation raisonnement/code (aucune supériorité métier déduite des seules épreuves basiques), FLUX.2 pour image et Wan pour vidéo expérimentale. Le plan annonce `dispatchEnabled:false`, `nativeInferenceVerified:false`, `ordinarySelectorEnabled:false` et `nativeQualified:false` pour chaque candidat. Aucun appel de modèle, chargement de poids, changement de configuration, fallback payant ou routage d'agent, outil, voix et vision n'est effectué par le plan.

Il faut encore un worker réellement accessible dans un environnement temporaire sans egress ni clés payantes, avec matériel compatible, poids vérifiés, mesures mémoire et activité par PID, puis exécuter les cas via Ollobu et inspecter les artefacts. Les vidéos doivent aussi satisfaire une grille de qualité visuelle. Ne pas activer le sélecteur ordinaire avant ces preuves et la qualification des chemins auxiliaires. Réversibilité : retirer le plan de status et les cas additionnels, sans toucher à l'authentification, au fournisseur et au worker existants.

## Tests exécutés sur le candidat

- 41 tests Node réussis sur politique/JSON/routes/cas (dont la matrice de 36 requêtes HTTP avec réponses simulées et les contrôles d'erreur, absence de dispatch, cas natifs additionnels).
- 20 tests Python du dernier adaptateur GPU (dont contrôle de projection sans poids) réussis. Total : 61 tests locaux, sans échec.
- TypeScript ciblé strict `local-gpu-lab-routes.ts`, `local-gpu-lab-cases.ts`, `local-gpu-media-worker.ts`, `local-gpu-policy.ts`, `local-gpu-json.ts` réussi.
- Pas de GPU NVIDIA accessible dans le workspace. Pas de nouvelle inférence locale, de compilation intégrale ou de CI distante. Budget CI non vérifiable ; commit `[skip ci]`.
