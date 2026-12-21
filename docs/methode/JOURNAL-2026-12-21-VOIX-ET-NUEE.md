# Journal du 21 décembre 2026 : appel vocal, Consommation, nuée

Ce journal rassemble ce qui a été fait, pourquoi, les preuves et ce qui reste ouvert. Il sert de source au skill
« Méthode de travail » (`server/skills-library/methode-de-travail/`, sections 8 à 12), selon la démarche du skill
« Apprendre d'une session IA » (`server/skills-library/skill-distill/`) : garder seulement ce qui a été fait et
vérifié, sous une forme générale, sans données personnelles.

## 1. La demande

- Dictée sur iPhone peu claire : une barre de vagues en bas, le texte au-dessus en même temps, et on ne sait pas s'il
  faut garder le doigt appuyé.
- Appel vocal : « il parle pas, il ne se passe rien ». Ensuite : pas de plein écran, pas de son, pas de haut-parleur.
- Page Réglages → Consommation à améliorer. Tout doit être chiffré, même les modèles gratuits.
- Méthode : travailler à deux (Claude et Codex), en nuée sur toute l'application, puis tout mettre dans le skill.

## 2. Chronologie, causes et preuves

| Étape | Constat | Cause trouvée | Preuve | Correction |
|---|---|---|---|---|
| Dictée | Texte sans retour visible sur iPhone | Pas de barre d'enregistrement ; appui long imposé | Capture du propriétaire | PR #367 : barre de vagues, chrono, ✕/✓, un appui pour commencer et un pour finir (fusionnée) |
| Appel muet (1) | Safari ne finalise jamais la reconnaissance ; la voix du navigateur était bloquée hors geste | Préprod sans voix serveur (`VOICE_LOCAL: "0"`) | Lecture de `docker-compose.preprod.yml` | #367 côté client, puis voix serveur en préprod par Codex (Whisper, Piper, Kokoro) |
| Déploiement groupé | Préprod en panne 10 min | Plusieurs services ajoutés d'un coup, journaux illisibles (403) | Statut Coolify | Ajout un par un par Codex : réussi |
| Plein écran absent | Petite barre seulement | L'appel ne s'ouvrait pas en grand au départ | Capture | Codex bedaffa6 : plein écran au démarrage ; vérifié en simulation iPhone |
| Son faible | Voix trop basse quand le micro est ouvert | Traitement d'écho de l'iPhone | Hypothèse, non mesurée | 67694fa8 : voix +8 dB avec limiteur, relance du contexte audio (en préprod) |
| Appel muet (2) | « Je t'entends… », aucun texte en 55 s, puis « Tu as coupé la parole » et « overlapping speech could not be verified » | Whisper (2 fils) met 13,4 s pour 3 s de voix ; la limite est 12 s, la phrase est abandonnée | Captures + `server/src/voice/session.ts` (`invalidOverlap`) + mesure Docker de Codex | Codex 3ec4c696 : Whisper sur 6 fils (1,3 à 7,6 s selon le réglage) |
| Haut-parleur | Pas de bouton | Un site web ne peut pas choisir écouteur ou haut-parleur sur iPhone | Limite de la plateforme | L'appli native (`mobile/`) a déjà le bouton sur Android ; iPhone et tablettes à qualifier |
| Consommation | Outils de test en haut, dépenses cachées ; titre en anglais | Ordre des blocs | Captures | a192fe93 : dépenses d'abord, outils repliés en bas |
| Tout chiffrer | Jetons gratuits sans prix public non comptés | Pas de prix de repli | Code `equivcost.ts` | b0dd1db2 : prix d'un modèle comparable, marqué comme estimation ; catalogue OpenRouter lu au démarrage |

## 3. Garde-fous ajoutés (PR #369)

- `scripts/intelligence/voice-parity.test.mjs` : la préprod doit avoir la même voix que la prod, et chaque adresse de
  voix doit viser un service existant.
- `web/scripts/call-settle.test.mjs` : la reconnaissance Safari qui ne finalise jamais est testée avec une fausse horloge.
- `AGENTS.md` : 9 règles de méthode.

## 4. La nuée

- Partage : Codex (serveur, mesures, mises en ligne une par une) ; Claude (audit et corrections du code).
- Audit en 5 zones, en lecture seule, chaque constat revérifié par un second agent : latence serveur des appels,
  client vocal web, discussion, pages Réglages/Consommation/Automatisations, appli mobile.
- Limites dites franchement : pas d'accès au VPS ni aux journaux (Coolify 403), pas d'accès à l'ordinateur du
  propriétaire (Ollama, OpenCode) depuis une session cloud. Il faudrait une session locale sur sa machine.

## 5. Ce qui reste ouvert

- Essai du propriétaire sur iPhone après Whisper 6 fils : la phrase s'écrit-elle, Juno parle-t-il ?
- Mesure de bout en bout de la latence : demande un jeton Coolify en lecture des journaux, donné à Codex par son
  formulaire sécurisé.
- Mises en ligne à faire une par une : a192fe93, puis b0dd1db2.
- Corrections issues de l'audit en nuée : section 6.
- Décisions en attente : fusion de #369, #366 (garder « Mon fond »), passage en production de #364/#367.

## 6. Corrections de la nuée (fin de journée)

Audit : 49 constats, 36 confirmés par un vérificateur chargé de les réfuter. Correction : 5 agents en parallèle,
chacun dans son propre worktree, puis un relecteur adverse par zone, qui a trouvé et corrigé 3 régressions.
Fusion dans `claude/voix-hautparleur`. Hors ligne, après fusion : types web et serveur OK, tests voix serveur
167/167, tests web voix, appel, dictée, discussion et réglages 85/85, ratchet et i18n 30/30.

| Zone | Ce qui change pour l'utilisateur | Commits |
|---|---|---|
| Voix serveur | Un Whisper lent, une toux ou une pause ne font plus jeter la phrase ; plus de faux « Tu as coupé la parole » ; un bruit court ne coupe plus la réponse ; les aperçus ne retardent plus le texte final ; le premier son part dès la première proposition ; l'accusé n'est plus resynthétisé ; erreurs traduites | c2f635f2, a81d5be9, d4ec32c1, d7afd8b0, 9018edd0, 29af62aa, d9214a63, e0182951, d4f4a6fd |
| Voix web | Son iPhone relancé au toucher après une interruption ; statut et sous-titres synchronisés avec la voix ; « Muet » coupe vraiment l'écoute ; micro perdu = fin d'appel claire ; fins d'appel bien expliquées ; dictée plus « indisponible » à tort | 60495980, 2fc5517c, f1927406, bb52ac37, 165cd8f7 |
| Discussion | Le chat ne se fige plus au réveil du téléphone ; délais maximaux sur les requêtes ; chat latéral chargé ; pilule d'objectif garde ses boutons ; perte du serveur visible sur téléphone | ae3b63a2, bc8da28d, be815584, 77269bac, ff783d0c, 70a38e76, bfeb952c |
| Réglages | Un bloc qui plante ne vide plus la fenêtre ; /usage en échec propose de réessayer ; erreurs de dépense signalées ; Automatisations ne se vident plus | 3aa88349, 7e552311, 3e511edc, 0a74c597 |
| Mobile | Branche à part `claude/nuee-mob` : casque et AirPods respectés, tablettes sans « Écouteur ». **Code natif Swift et Kotlin non compilé ici** (ni Xcode, ni SDK Android) : à qualifier sur un build avant toute fusion | branche `claude/nuee-mob` |

Laissés de côté, avec la raison :
- Contexte Whisper réduit pour les autres langues que le français : demande une mesure de précision avec un vrai
  Whisper.
- Langue « auto » : c'est un choix produit (plus lent pour le français), à décider par le propriétaire.

Leçon pour la méthode : le relecteur adverse a trouvé une régression bloquante (phrases d'un membre bloquées pour
tout l'appel) que les tests du correcteur ne voyaient pas. Toujours un relecteur après chaque correcteur.
