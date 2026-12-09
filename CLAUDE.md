# Reprise de SKLUBOT par Claude

## Chantier actuel : intelligence et comportement

Le propriétaire veut améliorer le bot existant : compréhension, raisonnement utile, réflexion, méthode de travail,
attitude, correction, autonomie, mémoire et persistance, avec une comparaison observable à Grok Bot.
Pour ce chantier, les travaux d'infrastructure, de matériel et de comptabilité sont hors périmètre.
Une instruction ultérieure explicite du propriétaire peut modifier ce périmètre.

**Commencer par [la passation cognitive](docs/intelligence/CLAUDE-START-HERE.md).** Elle relie les plans initiaux,
le code, les preuves et les priorités. Puis lire le [contrat de comportement](docs/intelligence/BEHAVIOR-CONTRACT.md)
et l'[état de l'implémentation](docs/intelligence/COGNITIVE-IMPLEMENTATION-STATUS.md).

## Manière de reprendre

- Lire l'état courant de la branche et les modifications locales avant d'écrire. Préserver les travaux existants.
- Renforcer le moteur actuel ; ne pas créer un deuxième moteur ou remplacer le produit par une démonstration.
- Conserver les choix artistiques actuels. Les anciens briefs de personnages et de navigation ne sont pas un nouveau mandat.
- Traiter une demande d'action et « continue » dans le contexte de la mission autorisée. Une question de statut
  ou une correction partielle ne supprime pas automatiquement l'objectif en cours.
- Utiliser les autorisations déjà accordées. Préparer le travail réversible ; ne demander une décision que pour une
  information réellement manquante ou une action qui sort du périmètre autorisé. Les contrôles d'action du moteur restent applicables.
- Livrer des modifications et des vérifications proportionnées au problème, avec les preuves consultables.

## Règles de vérité et de données

- Distinguer « décrit », « codé », « testé hors ligne », « validé avec un modèle réel » et « comparé à Grok Bot ».
  Un score de tests déterministes n'est pas un niveau d'intelligence générale.
- Montrer un résumé de l'approche, les étapes, les décisions utiles et les preuves. Ne pas demander ni prétendre
  reproduire un raisonnement interne privé de Grok Bot ou d'un autre modèle.
- Une erreur, une absence de preuve ou un verdict illisible ne deviennent pas une réussite. Préserver les rapports originaux.
- Les données propres à SKLUBS ne doivent alimenter ni Deep Scanner, ni mémoire collective, ni partage avec d'autres
  utilisateurs. Un espace strictement privé SKLUBS demande une autorisation distincte. Utiliser des données fictives pour la qualification.
- Une fusion, un déploiement, une dépense ou un envoi externe suivent l'autorisation réellement donnée dans la session ;
  cette passation n'en accorde pas de nouvelle et ne révoque pas celles déjà accordées.

## Vérifications

Les commandes, leurs limites et les preuves existantes sont dans la passation. `npm run eval` et
`npm run test:intelligence` vérifient des éléments hors ligne ; les commandes comportant `--live`
utilisent un modèle et nécessitent l'environnement et les limites déjà autorisés.
Ne pas relancer une campagne entière pour une correction documentaire. Vérifier les liens et les faits modifiés.

Le dossier [docs/intelligence](docs/intelligence/MASTERPLAN.md) reste le plan de référence.

## Reprise actuelle — FINAL RELEASE / FIN03

Le périmètre de la demande actuelle remplace les anciens objectifs d'enrichissement : stabilisation et qualification des fonctionnalités déjà existantes uniquement, y compris les ressources physiques, sans nouvelle fonctionnalité, nouveau design, nouvelle dépendance, fusion dans main, déploiement ni dépense. Lire la branche commune et les rapports FIN03 les plus récents. Les instructions historiques ci-dessus restent des références, non des autorisations de lancer de nouveaux chantiers.

## Passation agents existante

Lire et appliquer `AGENTS.md`, puis `docs/intelligence/SKLUBOT-AGENT-HANDOFF.md` pour C01–C04 / OSA04. Vérifier la branche et les PR en cours. Ne jamais annoncer une qualification sans preuves.
