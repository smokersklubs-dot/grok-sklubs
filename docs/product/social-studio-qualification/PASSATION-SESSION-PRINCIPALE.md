# Passation — qualification Social Studio / FINAL RELEASE (session « prompt maître finalisation »)

Document écrit le 18/12/2026 par la session cloud « SKLUBOT V1.0 prompt maître finalisation » pour la session qui devient
la session principale. Le détail complet est dans `FINAL-RELEASE-RECEPTION-1.md` (même dossier). Ce document ne remplace pas
ce rapport : il dit où reprendre.

## État au moment de la passation
- Branche de travail : `claude/peaceful-hypatia-i41yml`, dernier commit `26bfa83`, poussée, **CI verte** (tous les jobs, dont le
  test tactile Docker `web/scripts/touch-screen.test.mjs`). Elle contient la fusion de `main`, de #203 (18 maquettes) et de #205
  (garde du mode local), et le correctif du propriétaire pour le tunnel Cloudflare (`95d7d769`).
- **Rien n'est fusionné dans `main`, rien n'est déployé en production** par cette session.
- Préproduction `sklubot-preprod` (Coolify, projet « Recette isolée ») : au 17/12 elle tourne sur **`main`** (commit `6df1ad8`),
  déploiement automatique actif ; mon épinglage sur `26bfa83` a été perdu. Son pilotage est partagé avec d'autres sessions.
  Route publique `https://sklubot-preprod.sklubs.fr` (tunnel Cloudflare « sklubot », réseau `sklubot_net`) opérationnelle.
- Compte de test de la préproduction : créé par le propriétaire. Je n'en ai ni l'identifiant ni le mot de passe, et je ne
  dois pas les demander dans le chat.

## Ce qui est fait (preuves dans le rapport)
- Phase 00 : 18 PNG conformes au manifeste (SHA-256, taille) ; tests Social Studio serveur 50/50.
- Phase 01 : cause du test tactile instable établie (`ERR_NETWORK_CHANGED` quand Docker crée des réseaux pendant le chargement)
  et corrigée dans le test, sans toucher aux délais, à la précision ni au saut ; 3 runs CI verts de suite sur le dernier état.
- Phase 03 : captures SS01–SS18 et 6 captures 390 px, 0 erreur JS/API, 0 débordement ; Pixel Close strict **18/18
  « difference_review_required »** (aucune maquette identique — ne jamais présenter cela comme une réussite).
- Interface adaptée aux cibles : onglet Tableau de bord (SS01/SS07, chiffres « — » avec raison, jamais inventés), badge
  « Mode local », navigation du compositeur (3 ancres). Pas faits : éditeur riche, puces de réseaux, cartes de variantes par
  réseau, carte média, bloc de planification SS03.
- Phase 04 : API réelle avec compte synthétique (création, mise à jour avec révision, refus d'une mise à jour périmée, refus
  d'une heure sans fuseau, approbation refusée `social_local_only`) et scénario d'interface 10/10 en local.
- Phase 05 : audit du code des connecteurs seulement (aucun appel externe) ; **aucune plateforme n'est qualifiée**.
- Phase 02 : cause des deux déploiements ratés = `docker-compose.preprod.yml` absent de la branche (pas le code).

## Ce qui reste, dans l'ordre utile
1. **Recette du Social Studio sur la préproduction** (6 étapes, données fictives, rien d'externe). Le propriétaire a choisi de la
   faire exécuter par la session de son PC avec son Chrome connecté ; cette session attend son « oui » direct (l'étape
   « approuver » doit être refusée avec `social_local_only` ; si elle part réellement, tout arrêter). Aucun résultat reçu.
2. Choisir ce que la préproduction doit exécuter : `main` (état actuel) ou la branche candidate, déploiement automatique coupé
   (Coolify → Advanced → Auto Deploy). Une recette sur une préproduction qui change à chaque fusion ne prouve rien.
3. Phase 05/06 : clés des applications développeur Facebook Pages, Instagram professionnel, LinkedIn (dans Coolify, jamais dans
   GitHub) et consentement interactif du propriétaire. Comptes de test autorisés : ces trois seulement. Ne déclarer une
   plateforme compatible qu'avec une publication réelle prouvée ; une publication « acceptée mais en traitement » n'est pas
   « publiée » ; aucun doublon.
4. Phase 07 : iPhone et Android réels, sur la préproduction.
5. Sauvegarde / restauration : une sauvegarde de production a été faite par la session du PC ; l'exercice de restauration est
   suivi ailleurs (#344). **Ne jamais copier la clé privée de sauvegarde sur le serveur de production.**
6. Phase 09 : rapport final (SHA, tests, captures, Pixel Close, preuves de publication, Docker, appareils, sauvegarde et
   restauration, procédure de déploiement et de retour arrière, blocages restants).

## Règles à garder (extraites de la mission et de `CLAUDE.md`)
- Terminer, fiabiliser, commercialiser — sans élargir le périmètre, sans changer la direction artistique, sans nouvelle image
  générée, sans dépense, sans copier le code de Postiz, sans second moteur de publication.
- Données synthétiques seulement ; les données SKLUBS n'alimentent ni Deep Scanner ni la mémoire collective ; aucun secret dans
  GitHub ; aucun connecteur payant ; planificateur externe coupé pendant la réception graphique.
- Ne jamais augmenter les délais, désactiver le test tactile ni réduire la précision tactile ; ne jamais fabriquer de mesure
  Pixel Close ni de résultat commercial. Une erreur, une absence de preuve ou un verdict illisible n'est pas une réussite.
- Pas de fusion dans `main` ni de déploiement en production sans l'ordre explicite du propriétaire.

## Pièges rencontrés
- Un SHA saisi à la main a été faux une fois dans un réglage Coolify (corrigé aussitôt) : toujours le lire avec `git rev-parse`.
- Les journaux de déploiement Coolify sont refusés au jeton API (`read:sensitive`) : passer par l'interface ou la session du PC.
- Dans le bac à sable cloud, Docker et npm dans un conteneur n'atteignent Internet que par un proxy : un build Docker complet
  n'y est pas fiable ; la CI GitHub fait foi.
- La CI peut rester en file plusieurs dizaines de minutes quand plusieurs sessions poussent en même temps ; l'étape
  « Server tests » dure environ 30 minutes.
