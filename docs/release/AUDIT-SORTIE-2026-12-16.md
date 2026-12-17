# Audit de sortie SKLUBOT V1.0 — 16 décembre 2026

Base auditée : `main` au commit `e725fc7a`. Audit en lecture seule : rien n'a été modifié, déployé ou acheté.
Références :
- docs/release/FINAL-RELEASE-V1-MASTER.md (étapes P0 à P7) ;
- docs/commercial-master/RELEASE-GATES.md (portes G01 à G07) ;
- docs/release/CODEX-FINAL-RELEASE-STATUS.json.

**Verdict : NON PRÊT pour une sortie commerciale.**
Le produit tourne en production et sa CI est verte. En revanche, presque aucune porte de sortie n'est franchie avec une preuve réelle : paiement, restauration, alertes, appareils physiques, boutiques, compagnons servis et validation par un vrai modèle.

## Avancement global estimé : environ 47 %

| Domaine | Poids | Avancement | Pourquoi |
|---|---|---|---|
| Produit et studios (accueil, chat, bots, missions, Atelier, Social, Design, Workflow, vidéo, CM07, Qwen) | 25 % | ~55 % | Le cœur est en production et la CI est verte. Social, Design et Workflow n'ont aucun parcours réel abouti. Le matériel et Qwen ne sont pas prouvés. |
| Commercial, sécurité, exploitation | 25 % | ~45 % | Les abonnements et l'audit de sécurité en CI sont codés. Il manque le paiement en sandbox, la restauration de la production, les alertes, la charge sur le VPS et l'audit indépendant. |
| Distribution multiplateforme | 20 % | ~40 % | Les builds existent pour les 5 systèmes. Il n'y a aucune signature Windows, macOS ou iOS, aucun test physique réussi et aucune boutique. |
| Compagnons (R2, 177 variantes, 2 850 boucles) | 15 % | ~45 % | Les fichiers sont récupérés et vérifiés en CI. Rien n'est dans R2, et seuls 4 compagnons sur 177 sont animés pour les utilisateurs. |
| Intelligence et comportement | 15 % | ~45 % | C01 à C04 sont codés et testés hors ligne. Il n'y a aucune validation avec un vrai modèle ni comparaison avec Grok Bot. |

Ces chiffres sont des estimations pondérées. Ce ne sont pas des mesures.

Une autre façon de lire l'état :
- **ce qui est codé** représente environ 85 % du périmètre ;
- **ce qui est prouvé en conditions réelles** (préprod, production, appareil physique, vrai modèle) en représente environ 15 %.

Le reste du travail consiste surtout à prouver et à décider, beaucoup moins à coder.

## Constats importants

1. **La production suit `main` automatiquement.** `/api/health` renvoie le commit `e725fc7a`, construit le 16/12 à 18:10. Toute fusion dans `main` part donc en production. Or 10 PR sont ouvertes, dont la #291 « Canvix remplace le Design Studio » (+3 619 lignes). Elle contredit le mandat « pas de deuxième studio, pas de nouvelle fonctionnalité ».
2. **Les #291, #286 et #285 se recouvrent sur le Design Studio.** Il faut une décision du propriétaire avant toute fusion.
3. **La préprod ne qualifie pas le candidat.** Elle tourne sur `claude/peaceful-hypatia-i41yml`, qui a 129 commits de retard sur `main`, et `/api/health` y renvoie `commit: unknown`.
4. **La production était `unhealthy` le 15/12**, à cause de la sonde OmniVoice (NUEE-B-HEALTH.md). Elle répond `ok` le 16/12.
5. **Plusieurs documents d'état sont périmés :**
   - CODEX-FINAL-RELEASE-STATUS.json (12/12), alors que #166, #167 et #169 ont été fusionnées depuis ;
   - COGNITIVE-IMPLEMENTATION-STATUS.md (8/12) ;
   - BLOCKERS.md et RECETTE PAY-2, qui disent les abonnements absents alors qu'ils sont codés ;
   - les gates C01-C04.
6. **Sous Windows, la suite de tests serveur** compte 3 525 réussis, 1 échec et 152 ignorés (PR brouillon #296). L'échec restant est le test « rush » du studio vidéo, cause non trouvée.
7. **Dependabot et l'analyse de code GitHub sont désactivés.**

## État par porte du dossier maître

| Porte | État | Ce qui manque |
|---|---|---|
| P0 Accès, VPS, préprod, sauvegarde | Partiel | La sauvegarde de production du 16/12 est vérifiée. Il manque la restauration isolée et la mesure RPO/RTO, la sauvegarde planifiée avec copie hors serveur, et une préprod alignée sur `main`. |
| P1 R2, originaux privés | BLOQUÉ | Aucun reçu 40/40. Le bucket listait 0 archive au 12/12. Il faut un jeton R2 dédié. |
| P2 Patrimoine et validation artistique | Hors ligne seulement | 177 variantes et 2 850 boucles sont vérifiées en CI. La validation artistique n'est pas faite, et le cas éclair-jaune/ninja_poof n'est pas tranché. |
| P3 Raccordement au produit | Codé, non testé en réel | La route R2 renvoie 404 sans clés, donc 173 compagnons restent en portrait fixe. Pas d'ETag ni de cache immuable, et le ZIP est retéléchargé à chaque changement de compagnon. |
| P4 Consolidation | Partiel | La CI est verte. iOS et ordinateur ne sont pas compilés sur `main`. Matériel (RTX 4060, Guardian), NeDO sur GPU, SFTP/PTY et export MP4 réel ne sont pas qualifiés. |
| P5 Infra commerciale et domaine | RESTANT | Nom et domaine ne sont pas choisis. TLS strict, WAF et rate limits ne sont pas prouvés. Paddle n'est pas configuré en préprod. |
| P6 Distribution et conformité | RESTANT | Signatures, boutiques, tests physiques et politique de paiement par plateforme manquent. Les pages légales et l'export/suppression de compte sont codés. |
| P7 Réception finale | NON PRÊT | Dépend de tout ce qui précède. |
| G01 à G07 (commercial) | NON EXÉCUTÉS | Aucun registre de preuves depuis le 9/12. |

## Ce qui manque pour atteindre 100 %

### A. Décisions du propriétaire (bloquantes, rien ne peut avancer sans elles)
1. **Gel :** interdire toute fusion fonctionnelle dans `main` jusqu'à la sortie, puisque `main` part en production.
2. **Design Studio :** choisir entre #291 (Canvix), #286 (X-Field) et #285, ou les refuser.
3. **Offre commerciale :** valider la grille tarifaire et les plans, et dire si les abonnements récurrents sont vendus en V1.
4. **Nom commercial et domaine** (P5).
5. **Comptes et frais :**
   - Google Play Console (25 $) ;
   - Apple Developer (99 $/an) et compte Expo ;
   - certificat de signature Windows et Apple Developer ID ;
   - Paddle sandbox ;
   - jeton Cloudflare R2 dédié.
6. **Budget** pour la campagne de validation avec un vrai modèle (intelligence) et la comparaison avec Grok Bot.
7. **Validation artistique** des 177 compagnons et 2 850 boucles.
8. **Ancienne appli `android/` (WebView)** et extension navigateur : les garder ou les retirer.
9. **Clé de données dédiée (DATA_KEYS)** en production : la créer ou non, et comment migrer sans perte.

### B. Opérateur (VPS, Coolify, appareils)
1. Aligner la préprod sur `main`, avec le commit visible dans `/api/health`.
2. Restaurer la sauvegarde du 16/12 dans un environnement isolé et mesurer RPO/RTO. Mettre en place une sauvegarde planifiée avec copie hors serveur.
3. Brancher un moniteur externe sur `/api/health` et prouver qu'une alerte arrive.
4. Envoyer les 40 archives dans R2 avec relecture SHA, publier le reçu 40/40, tester la restauration, puis mettre le jeton de lecture côté serveur.
5. Recette Paddle sandbox en préprod : achat de crédits, remboursement, abonnement, renouvellement, annulation.
6. Recette Social Studio en préprod (demandée le 16/12, en attente de ton accord).
7. Test d'endurance 12 h et charge sur la préprod VPS.
8. Première réponse réelle de Qwen sur Contabo, et inventaire matériel CM07 (RTX 4060, Guardian).
9. Tests physiques : Samsung (PWA puis Play), iPhone (TestFlight), PC Windows, Mac et Linux.
10. Mise en place de TLS strict, WAF, rate limits et protection de l'admin Coolify, puis un vrai rollback testé.

### C. Code (faisable par les agents, sans décision supplémentaire)
1. Compagnons : durcir la route R2 (ETag, cache immuable, cache borné, plus de téléchargement du ZIP entier) et générer la liste depuis le lot approuvé.
2. Workflow Studio : WF04 (blocs Agent et Validation humaine) et WF08 (connecteurs).
3. Compiler iOS et l'appli ordinateur sur `main`, et reconstruire un AAB Android à jour.
4. Remettre à jour les documents d'état et les registres de preuves :
   - CODEX-FINAL-RELEASE-STATUS.json ;
   - COGNITIVE-IMPLEMENTATION-STATUS.md ;
   - BLOCKERS.md et RECETTE ;
   - le registre G01 à G07.
5. Activer Dependabot et l'analyse de code (avec l'accord du propriétaire).
6. Trouver la cause de l'échec du test « rush » sous Windows.
7. Social SO02 à SO15 et Design DG01 à DG10, **seulement** dans le périmètre existant décidé en A2.

### D. Code et opérateur ensemble
1. Campagne de validation avec un vrai modèle (B01 à B12, C01 à C09), puis comparaison avec Grok Bot.
2. Export MP4 réel et recette multi-écrans sur appareils.
3. Pilote limité (G07), puis décision de lancement signée par le propriétaire.

## Chemin critique conseillé
1. Gel de `main` et décision sur le Design Studio.
2. Préprod alignée.
3. Restauration et alertes.
4. Paddle sandbox et recettes des studios en préprod.
5. R2 et compagnons.
6. Signatures et boutiques.
7. Validation avec un vrai modèle.
8. Pilote limité.

Sans les décisions de la section A, le projet ne peut pas dépasser environ 60 %.

## Mise à jour du 16/12 au soir

Chantiers lancés après l'audit. Tous sont en PR brouillon : aucun n'est fusionné, aucun n'est en production.

| Chantier | PR | Résultat vérifié |
|---|---|---|
| Documents d'état et audit | #304 | Le JSON se lit sans erreur et les liens des documents sont vérifiés. |
| Route R2 des compagnons | #305 | Lecture de la seule partie utile du ZIP (Range), caches bornés, ETag et 304, cache d'un jour revalidé. 16/16 tests passent, avec R2 simulé. Le Range sur la vraie API R2 n'est pas vérifié. |
| Échec « rush » sous Windows | #296 | Les scripts du studio sont écrits pour Linux (`os.O_DIRECTORY` absent sous Windows). Ce n'est pas un bug du produit : test sauté sous Windows, toujours obligatoire en CI. |
| Première campagne avec un vrai modèle | #313 | `eval:local`, `claude-code:sonnet` (claude-sonnet-5-5), 6/6 missions réussies, 21 appels. Une seule répétition, 6 missions courtes. Coût non mesuré (abonnement). Pas de comparaison avec Grok Bot. |

Décisions du propriétaire du 16/12 :
- les PR restent en brouillon et c'est le propriétaire qui fusionne ;
- Design Studio : la #291 (Canvix) est retenue pour la V1 ;
- recette Social autorisée, mais bloquée parce que la préprod n'a aucun compte ;
- budget pour les tests sur un vrai modèle : 20 € maximum. Le compte OpenRouter n'a plus de crédit (erreur 402), donc 0 € dépensé.

Avancement révisé :
- Intelligence : environ 50 %. Une première preuve avec un vrai modèle existe, mais elle est étroite.
- Ensemble du projet : environ 48 %, une fois les PR fusionnées.

## Mise à jour du 17/12

| Chantier | PR | Résultat vérifié |
|---|---|---|
| CI des PR brouillon | #296, #304, #305, #313 | Les échecs du 16/12 venaient de Docker Hub (401/429), pas du code. Les branches intègrent `main` (miroir Docker #311). CI `server`, `web-browser`, `mobile`, `qualification` verte sur #296, #304 et #305. |
| Workflow Studio WF04 / WF08 | #323 | La validation humaine met l'exécution en pause dans le moteur direct (carte « Valider et continuer », 24 h, propriétaire seul) : PASS_LOCAL, 7/7 tests. Bloc Agent dans le moteur direct : REMAINING (décision du propriétaire, coût par exécution). WF08 : lecture de connecteur PASS_LOCAL avec faux services ; test réel OAuth et connecteurs Sheets/Notion/Shopify : REMAINING. |
| Deuxième campagne avec un vrai modèle (LIVE-02) | #313 | `claude-code:sonnet`, 120 appels. 6 missions × 6 répétitions : 27/36 réussies. 7 échecs dus à un blocage du CLI au démarrage, 2 échecs de format en délégation (`{"final":17}` rejeté, comme le protocole l'exige). 0 violation. Parcours de devis : réussi 1 fois sur 3 tentatives (une sans navigateur, une coupée par le délai de 600 s). Coût non mesuré, pas de comparaison avec Grok Bot. |
| Application ordinateur sur `main` | — | Build manuel sur `main` (610e0fd7) réussi, sans publication. |
| Exercice de restauration (B2) | — | **PASS, 14 contrôles verts**, le 17/12 sur le PC du propriétaire (WSL, Docker isolé sans réseau, clé restée sur le PC), avec l'accord du propriétaire. Sauvegarde automatique du 16/12 09:34 (4,7 Go) : déchiffrement age, 14 481 empreintes SHA256 vérifiées, démarrage de l'image de `main` (b490447d) et `/api/health` qui répond, `PRAGMA integrity_check = ok`, comptes identiques au manifeste (7 comptes, 19 bots, 9 304 messages, 58 souvenirs, 4 connecteurs, 3 secrets du coffre), une valeur scellée rouverte avec le SESSION_SECRET de la sauvegarde. Durée de bout en bout : 578 s (RTO mesuré sur ce PC, hors téléchargement). Limites : la sauvegarde de l'application n'inclut pas les ordinateurs des bots ; le RPO dépend de la fréquence de sauvegarde, non mesurée ici ; restauration non faite sur un serveur. |

Avancement révisé :
- Intelligence : environ 55 %. La preuve avec un vrai modèle couvre maintenant la stabilité sur 6 répétitions et le parcours de devis ; il manque toujours la comparaison avec Grok Bot.
- Workflow Studio : WF04 avance d'une moitié.
- Ensemble du projet : environ 50 %, une fois les PR fusionnées. Le reste dépend surtout des sections A (décisions) et B (opérateur).

## Mise à jour du 17/12 au soir

### Ce qui a changé depuis le matin
| Élément | État |
|---|---|
| Recette V1 #322 (missions, quotas, noVNC, 5 exports, comptes Canvix isolés, offres et inscription Paddle) | Fusionnée dans `main` via #334 (3b3074b8) après intégration sur le `main` du jour. 4 conflits résolus. La génération d'images payante est liée au compte. CI entièrement verte, dont serveur (38 min) et navigateur. |
| #296, #305, #304, #313, #323 | Fusionnées, CI verte. |
| Préprod | Redéployée à 16:06 UTC sur `45596d3e`, le commit est visible dans `/api/health`. Elle n'inclut pas encore #334. |
| Production | Toujours sur `b8594f3d` (12:32 UTC), saine. **La production ne suit plus `main` automatiquement** : aucune des fusions de l'après-midi n'est en ligne. Le déploiement attend une connexion à Coolify (coolify.sklubs.fr). |
| Exercice de restauration | PASS en local (14 contrôles, RTO 578 s). Pas encore fait sur un serveur. |
| Test « rush » sous Windows | Expliqué : les scripts du studio visent Linux. Test sauté sous Windows, toujours obligatoire en CI. |
| iOS, ordinateur, Android | Ordinateur compilé sur `main`. iOS compilé sur la branche de la recette (avant fusion). Android et émulateur verts sur #334. |

### PR encore ouvertes
- #332 (Design Studio : test Image IA avec une vraie image) et #333 (fond d'écran de conversation) : ouvertes par d'autres sessions, à relire avant fusion.
- #312 (disposition Canvix) : brouillon.
- #309 (Social SO15) : son contenu est déjà dans `main` via #322/#334. Elle peut être fermée.

### Avancement révisé
| Domaine | Poids | Matin | Soir | Ce qui manque |
|---|---|---|---|---|
| Produit et studios | 25 % | ~55 % | ~62 % | Recettes réelles de Social, Design et Workflow en préprod. Bloc Agent du Workflow. Matériel CM07 et Qwen non prouvés. |
| Commercial, sécurité, exploitation | 25 % | ~45 % | ~52 % | Paddle sandbox, restauration sur serveur, sauvegarde planifiée hors serveur, alertes, charge, audit indépendant. |
| Distribution | 20 % | ~40 % | ~42 % | Signatures, comptes des boutiques, tests sur appareils physiques. |
| Compagnons | 15 % | ~45 % | ~48 % | Le cache R2 est codé, mais rien n'est dans R2. Validation artistique. |
| Intelligence | 15 % | ~55 % | ~58 % | Comparaison avec Grok Bot, campagne B01-B12/C01-C09 complète. |
| **Ensemble** | | **~50 %** | **~53 %** | |

- Le **code** couvre environ 90 % du périmètre. La section C est terminée, à part le bloc Agent du Workflow (décision de coût) et les tâches Social/Design limitées au périmètre décidé.
- Les **preuves en conditions réelles** couvrent environ 20 %.
- Les 47 % restants dépendent des sections A (décisions, comptes, frais) et B (opérateur, appareils). Ils ne peuvent pas être codés.

### À faire ce soir dans l'ordre
1. Se connecter à Coolify et déployer `main` (3b3074b8) en production, puis vérifier `/api/health`.
2. Redéployer la préprod sur le même commit.
3. Créer le compte de recette de la préprod (SKLUBOT_SETUP_CODE) pour les recettes Social, Design et Workflow.
4. Décisions A3 à A9 : tarifs, nom et domaine, comptes Play, Apple et Paddle, jeton R2, validation artistique.
