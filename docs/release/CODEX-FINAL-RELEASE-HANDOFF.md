# SKLUBOT V1.0 — CODEX FINAL RELEASE HANDOFF

**Instruction opérationnelle de reprise — 12 décembre 2026.** Ce document remplace les anciennes consignes qui imposaient 288 compagnons. Il complète [le dossier maître](FINAL-RELEASE-V1-MASTER.md) et [les règles natives du dépôt](../../AGENTS.md). Les preuves historiques ne valent pas validation de la tête courante.

## Mandat impératif

Terminer, consolider, sécuriser et rendre commercialisable le produit déjà construit. Exécuter les travaux autorisés, pas seulement les documenter. Commencer au premier critère non satisfait, continuer les travaux indépendants si un accès manque, conserver les preuves par lot et ne refaire aucune opération déjà vérifiée sur le même état. Aucun nouveau studio, moteur graphique, orchestrateur, catalogue parallèle ou fonctionnalité indépendante. Fidélité pixel-close aux interfaces et aux compagnons originaux ; aucune nouvelle direction artistique, recoloration, substitution silencieuse, suppression destructive ou régénération Higgsfield. Aucune nouvelle dépense, modification d'accès public, fusion dans main, mise en production, soumission store ou achat de domaine sans autorisation explicite distincte. Préserver les données et les workloads existants sur Contabo, Coolify, CRM, sites, orchestrateur Qwen et ordinateurs Linux des bots. Exclure les données commerciales SKLUBS de toute collecte Deep Scanner et mémoire collective ; espace privé SKLUBS uniquement sur autorisation distincte.

## 0. Point d'entrée GitHub et état vérifié

- Dépôt : smokersklubs-dot/grok-sklubs. PR de reprise : [#166](https://github.com/smokersklubs-dot/grok-sklubs/pull/166), branche `fix/fin03-official-177-offline-release`. Elle reste en brouillon. Tête technique constatée avant ajout du handoff : `13690e60bc9ccbbe3df4581d327642384eaa553a`.
- Main observé : `b6afc4ea4b202b6360cdf8bc0eec2e502b868e87`, fusion de [#167](https://github.com/smokersklubs-dot/grok-sklubs/pull/167). Le moteur natif R2 est DÉJÀ intégré dans main. Ne pas le recréer ni revenir au registre de quatre compagnons.
- [Qualification 49012522478](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/49012522478) : assemblage complet réussi. [Qualification 49016532023](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/49016532023) : toutes les étapes réussies, dont le nouvel installateur hors ligne, sélection des 40 archives, assemblage, inventaire, typecheck, compilation Web. Ce dernier run est associé au commit 13690e60. Ne pas attribuer automatiquement ces résultats aux futurs commits.
- CI générale précédente : run 49012586198 ; serveur, Web et mobile verts, jobs spécialisés ignorés à qualifier séparément.
- [Registre de reprise des archives](../../scripts/companions/higgsfield-recovery/recovery-ledger.json), [matrice Higgsfield](../../scripts/companions/higgsfield-recovery/coverage-index.json), [reçu Drive](../../scripts/companions/higgsfield-recovery/drive-backup-receipt.json). Le registre contient des candidats et preuves historiques hors périmètre : ne pas les confondre avec les ZIP originaux.
- **Discordance à résoudre en P0** : le texte de la PR #167 affirme que 40 ZIP ont été transférés. Une lecture directe du compte Cloudflare connecté à ChatGPT après la fusion montre le bucket privé `sklubot-assets`, aucun domaine personnalisé, r2.dev désactivé, deux JSON historiques, deux WebP pilotes, et **zéro ZIP sous originals/fin03/sha256/**. Ni la PR ni un manifeste ne prouvent la présence du binaire. Vérifier si l'opérateur a utilisé un autre compte/bucket/environnement, puis identifier celui réellement configuré dans le serveur. Ne pas écraser ni retransférer un objet déjà vérifié.
- Le mapping `server/src/companionArchives.ts` de main comporte exactement 177 IDs, 39 clés ZIP distinctes concordant avec le registre. Le 40e ZIP contient les 18 bonus du Cœur menthe, actuellement déclarés comme bundlés. Vérifier cette restauration et le secours des bonus indépendamment.
- Les deux WebP du Cœur menthe, mouvement idle, ont été réellement copiés dans R2 avec contrôle Git blob et relecture SHA-256 :
  - 96 px : 45 280 octets, SHA-256 `61da9d892388cbb9ed0f26fc6de9b1729a971d7717328ccc8617a18e1a4b3d29`.
  - 256 px : 128 672 octets, SHA-256 `75788bb06f6f96d8257a4ac1da09cb5369f699cbea300028a9251681064a95c9`.
  - Clés : `distribution/fin03/sha256/<sha>/anim/<px>/coeur-menthe-idle.webp`. Ce test pilote ne représente pas les 40 ZIP ni une activation de production.
- Sauvegardes historiques : 59/73 archives (3 056 143 296 octets) recensées comme vérifiées sur Google Drive ; les 14 restantes (1 512 361 699 octets) sont localisées dans la bibliothèque privée ChatGPT, dossier Projets/SKLUBOT - FIN03 - Sauvegarde originale, avec reçu SHA/CRC. Les 73 comprennent les preuves de revue ; seules 40 sont nécessaires au moteur. Drive a refusé des écritures : ne pas contourner ses permissions, ne pas refaire les transferts existants. Les archives Actions historiques expirent le 17 décembre 2026 ; vérifier dates effectives et disponibilité.
- Aucun accès SSH/Coolify authentifié n'a été établi depuis cette conversation ; Codex doit utiliser les accès opérateur existants, sans exposer de secrets.

## 1. Périmètre contractuel : exactement 177

Source de vérité : `COMPANION_IDS` dans `server/src/companions.ts`. Interdiction de prendre le produit cartésien 18 x 16 comme catalogue obligatoire.

| Forme | Variantes | Boucles essentielles |
|---|---:|---:|
| boule | 12 | 192 |
| poire | 12 | 192 |
| cube | 13 | 208 |
| nuage | 12 | 192 |
| capsule | 13 | 208 |
| haricot | 12 | 192 |
| coeur | 9 | 144 |
| etoile | 9 | 144 |
| lune | 8 | 128 |
| triangle | 8 | 128 |
| trefle | 8 | 128 |
| galet | 9 | 144 |
| champignon | 9 | 144 |
| eclair | 9 | 144 |
| anneau | 8 | 128 |
| losange | 8 | 128 |
| fantome | 9 | 144 |
| flamme | 9 | 144 |
| TOTAL | 177 | 2832 |

Familles : 81 pastels, 48 vives, 48 contrastes. 16 couleurs uniques : violet, menthe, bleu-ciel, rose, jaune, peche, corail, lilas, cerise, orange, soleil, emeraude, turquoise, nuit, perle, charbon. Les quatre pastels de base existent sur les 18 formes ; les autres couleurs uniquement pour les IDs validés dans COMPANION_IDS. Ne pas inventer de variantes absentes du catalogue.

KEY_MOODS : idle, wave, joy, think, sleep, talk, look_left, look_right, surprised, love, laugh, wink, giggle, dizzy, peace, ninja_poof. Bonus du seul coeur-menthe : look_up, look_down, shy, curious, sad, pout, yawn, excited, peekaboo, talk_happy, rock, finger_guns, shaka, dab, swagger, heart_hands, ninja_seals, ninja_zen.

Totaux obligatoires : 177 portraits, 354 WebP statiques (96/256), 2832 GIF essentiels + 18 bonus = 2850 mouvements logiques, 5700 WebP animés, 6054 fichiers WebP de distribution. Les GIF originaux et leurs références restent dans le stockage privé. 40 ZIP originaux, exactement 4510587224 octets. Les 111 autres combinaisons et les packs supplémentaires déjà produits restent archivés, hors V1.0 ; ne pas les supprimer ni les promouvoir. Les formes/couleurs historiques ne sont pas modifiées.

## 2. P0 — Réconcilier la tête de code et protéger l'infrastructure

### Côté dépôt

Dans le clone autorisé, vérifier que les modifications locales d'autres travaux sont préservées. Utiliser un worktree séparé si nécessaire.

```sh
git status --short
git fetch --prune origin
git log -1 --oneline origin/main
git log -1 --oneline origin/fix/fin03-official-177-offline-release
gh pr view 166
gh pr view 167
gh pr checks 166
```

Travailler sur la branche de #166 ou un candidat de réconciliation identifié, jamais directement sur main. Intégrer le main courant dans le candidat de travail après inspection du diff et coordination des modifications concurrentes ; pas de force-push ni reset destructif. Si #166 n'est pas mergeable, résoudre sans écraser #167 et revalider. Vérifier si un correctif a déjà été porté, éviter commits doublons.

**Attention à deux incompatibilités possibles après #167 :**

1. `assemble-original-candidate.py` générait son manifeste en recherchant l'ancien marqueur `const COMMITTED = `. Main utilise désormais `ALL_COMPANION_IDS`. Adapter l'assembleur au contrat partagé courant : comparer le manifeste généré aux 177 IDs et 2850 moods qualifiés, conserver le manifeste natif existant s'il est équivalent, refuser une divergence ; ne pas remplacer aveuglément le moteur R2 ni réintroduire l'ancien registre.
2. `web/scripts/companion-catalogue-audit.test.mjs` de #167 exige un inventaire Git bundlé exact (82 mouvements logiques) et couverture des autres par R2. Le test d'assemblage hors ligne exige, lui, les 2850 mouvements physiquement présents. Conserver les deux contrats en distinguant clairement le mode bundle + vault et le mode snapshot complet. Un mapping vers un ZIP n'est pas une preuve d'accès ni de lecture réelle. Ne pas affaiblir les assertions pour obtenir artificiellement une CI verte.

### Côté Contabo/Coolify

Utiliser la session opérateur déjà autorisée, le coffre et les identifiants gérés. Vérifier les cibles par identité réelle (VPS, projet, application, commit, réseau, volumes, DB, bucket), les quotas, le stockage libre et les inodes ; réserver une marge pour archives, copies, staging, build, rollback. Pas de secrets dans les commandes journalisées, Git, screenshots, rapport ou messages. Pas de redémarrage global. Créer/réutiliser un staging isolé, sans données clients, sans inscriptions ni paiements réels, secrets/volumes/réseaux propres. Sauvegarder la configuration et les données du périmètre avant changement, tester la restauration.

## 3. P1 — Sauvegarde intégrale dans le R2 privé

### 3.1 Inventaire live avant toute écriture

Vérifier l'identité du compte Cloudflare et le bucket configurés par le serveur ; ne pas imprimer les tokens. Vérifier accès privé, domaines, lifecycle, facturation/quota et coût supplémentaire nul dans les conditions autorisées. Utiliser un token de transfert minimal autorisé pour le REST R2 et un token de lecture distinct pour le runtime. Ne pas activer r2.dev, ne pas créer un deuxième bucket par défaut, ne pas publier de ZIP.

Lister les objets du préfixe `originals/fin03/sha256/` en parcourant toutes les pages. Comparer les 40 clés, tailles et SHA-256 au ledger. Pour un objet présent, relecture complète et vérification ; en cas de divergence, arrêter sur cet objet et journaliser le conflit, jamais écraser. Si le transfert annoncé par #167 est confirmé sur le bon bucket, ne pas le recommencer.

### 3.2 Reconstituer les originaux hors ligne

Réutiliser `scripts/companions/higgsfield-recovery/assemble-original-candidate.py`, `backup-archives.py` et les reçus existants. Choisir un répertoire privé hors dépôt, en lecture restreinte. Les chemins ci-dessous sont des exemples à adapter à l'hôte réel. Ne pas supposer que /srv/fin03 est déjà disponible.

```sh
umask 077
# Exécuter depuis le candidat réconcilié
python3 scripts/companions/higgsfield-recovery/assemble-original-candidate.py --list-original-archives > /srv/fin03/original-ledger.json
python3 scripts/companions/higgsfield-recovery/backup-archives.py --ledger /srv/fin03/original-ledger.json --destination /srv/fin03/archives --verify-only
```

Si manque un ZIP : consulter le registre de sauvegarde et le dossier privé de la bibliothèque, concaténer uniquement les parties attestées dans l'ordre numérique du manifeste, vérifier taille exacte, SHA-256 et CRC de l'archive reconstituée avant utilisation. Format : `<artifactId>-<name>.zip`. Les ZIP déjà existants peuvent être vérifiés ; le mode `--execute` de backup-archives ne doit être utilisé que pour les fichiers manquants si GitHub Actions les possède encore. Après expiration, reprendre exclusivement les copies privées, sans nouvelle génération.

### 3.3 Qualification locale et upload

L'installateur `scripts/companions/install-fin03-private-r2.py` est déjà écrit et qualifié en mode hors ligne sur les 40 ZIP dans le run 49016532023. Réutiliser plutôt que réécrire. Après adaptation éventuelle au main actuel, requalifier. Confirmer les dossiers privés, staging neuf, mono-écrivain (verrou opérateur sur tout le transfert, absence de job parallèle), et espace disque suffisant.

```sh
python3 scripts/companions/install-fin03-private-r2.py --archives /srv/fin03/archives --staging /srv/fin03/staging-local-v1 --offline
# Seulement après contrôle des permissions/coûts, et secrets injectés par le coffre :
python3 scripts/companions/install-fin03-private-r2.py --archives /srv/fin03/archives --staging /srv/fin03/staging-r2-v1 --offline --upload
```

Vérifier le journal `fin03-object-receipts.jsonl` et le reçu `fin03-install-receipt.json`. Exiger 40 lignes uniques, statuts uploaded_verified ou already_verified, 4510587224 octets, SHA-256 identiques par objet, r2_upload_complete vrai. Une lecture ETag ou HTTP 200 ne suffit pas. Le compte privé migré peut disposer des objets sous originals/fin03/<artifactId>-<nom>.zip. La restauration essaie le chemin SHA canonique puis ce chemin exact seulement sur HTTP 404. Le reçu verified_r2_key indique le chemin effectivement relu et vérifié. Aucun second upload si le chemin migré contient les octets attendus. Reprise après coupure : nouveau staging, même répertoire d'archives vérifiées, relecture des objets déjà présents, aucune duplication ni overwrite. Conserver preuves privées ; publier seulement des reçus expurgés (pas de credentials, URL signées ni ZIP).

### 3.4 Restauration réelle

```sh
python3 scripts/companions/install-fin03-private-r2.py --archives /srv/fin03/restore-archives-v1 --staging /srv/fin03/restore-staging-v1 --restore-r2
```

Partir de deux répertoires privés vides. Exiger restauration 40/40, hashes, 177 références et 5700 WebP identiques à la qualification d'origine. Ne pas utiliser un cache préexistant comme preuve de restauration. Conserver un second exemplaire indépendant.

## 4. P2 — Activation effective et sûre dans le produit

### 4.1 Conserver les points d'intégration natifs de #167

- `server/src/companions.ts` (catalogue), `server/src/clientshared/companionAnimation.ts` (manifestes/états), `server/src/companionArchives.ts` (mapping ZIP), `server/src/companions-r2.ts` et `server/src/index.ts` (route), `server/src/config.ts`, `.env.example`.
- `web/src/components/character/companion.tsx`, `Character.tsx`, `CompanionPicker.tsx`, `companionPlay.ts`, mobile `mobile/src/components/Character.tsx` et les vrais points d'entrée Desktop. Vérifier chemins exacts dans l'arbre courant, ne pas créer une UI en parallèle.
- Route existante : /companions/anim/:px/:file. Fichiers statiques : /companions/{96,256}/<id>.webp ; animés : /companions/anim/{96,256}/<id>-<mood>.webp.
- Configuration R2 déjà reconnue dans le code : COMPANIONS_R2_BUCKET (défaut sklubot-assets), CLOUDFLARE_ACCOUNT_ID et CLOUDFLARE_API_TOKEN. Vérifier leur passage **au seul service serveur** dans docker-compose.coolify.yml / paramètres Coolify. Le Dockerfile.production utilise /app/web/dist et le runtime est en lecture seule. Ne pas exposer de token au navigateur, service de bots, mobile, desktop ou build client.
- Conserver service disque d'abord, fallback R2 privé, puis portrait fixe du même ID en cas d'erreur ; aucun remplacement par une autre couleur. Assurer que la capacité réellement disponible est distinguée de la déclaration de 177 IDs.
- Conserver les 34 mouvements du Cœur menthe ; tester le cas où ses bonus ne sont pas bundlés et où le 40e ZIP doit être utilisé. Comparer les 39 clés de mapping existantes aux rapports exacts et ne pas perdre le ZIP bonus.

### 4.2 Performance et sécurité du serveur de médias

Auditer le code réellement présent : téléchargement actuel d'un ZIP complet à froid, cache ZIP/entrées, taille maximale, déduplication et inflation. Ne pas imposer cette latence à chaque réaction d'un bot en production.

Réutiliser le staging issu de l'installateur pour préremplir un cache local privé de WebP déjà vérifiés, servi depuis l'ancre native disque d'abord ; ne pas charger les GIF ou ZIP dans le navigateur. Ajouter uniquement si manquant un chemin configurable de cache validé, volume read-only côté application, version immuable/snapshot approuvé, promotion atomique et rollback. Alternative : servir via le vault existant si les mesures réelles le justifient. Garder les originaux ZIP privés. Éviter 5700 uploads individuels redondants si la restauration/cache fournit exactement les mêmes octets. Le pilote de deux WebP reste conservé. Ne jamais présenter le nombre de WebP individuels dans R2 comme une condition si les 40 ZIP vérifiés suffisent au moteur choisi.

Vérifier : délais réseau, limite de taille avant mise en mémoire, taille maximale après inflation (y compris zip bomb), validation checksum/identité, refus traversal et taille non supportée, format MIME WebP, déduplication par clé, limites de mémoire globales/TTL, concurrence multi-clients, cache-Control et invalidation par version, 404 réel (jamais index.html), aucune fuite de secrets ou d'archives. Mesurer RSS/latence à froid et à chaud et sur plusieurs bots/couleurs. Fixer un budget adapté au serveur existant ; pas de changement arbitraire des ressources des autres services.

### 4.3 Gate d'activation

Sur staging isolé, vérifier le vrai serveur et non un serveur mock : 354 URL statiques et 5700 URL animées avec les deux tailles, toutes en HTTP 200 image/webp et mêmes SHA que le snapshot choisi. Vérifier la lisibilité et durée de chaque animation, les 177 IDs visibles dans le sélecteur, aucun doublon ni variante hors catalogue. Tester une origine R2 indisponible : portrait fixe du même ID, état explicite dans diagnostic, récupération au retour du réseau. Tester les clients avec les préférences persistées, rechargement et synchronisation.

Les 173 compagnons au-delà des quatre historiques ne sont considérés activés qu'après preuve de lecture en staging de leurs boucles. Ne pas confondre 177 IDs déclarés dans main avec 177 accessibles dans l'application en production.

## 5. P3 — Réception artistique et fonctionnelle exhaustive

Mettre à jour un registre 177 x 16 + 18 bonus, identifiant exact, mood, fichier/empreinte, décodage, comparaison visuelle, état de lecture, éventuelle réserve et environnement. Examiner les portraits et mouvements en clair/sombre, en 96/256, transparence, cadrage, forme, teinte, identité, continuité fin/début, regard gauche/droite, bouche, temporisation et réactivité. Respecter les effets de disparition intentionnels (ex. eclair-jaune/ninja_poof) ; ne pas assimiler un effet transparent à un fichier absent sans analyse. Les anciens échantillons de 48 mouvements Anneau 02 sont des preuves partielles ; aucune approbation visuelle globale n'est acquise.

Rejouer les 16 comportements (plus bonus Cœur menthe) et les transitions entre états : repos/respiration, salut, réflexion/travail, parole, joie, surprise, regards, sommeil, affection, clin d'œil, rire/fou rire, vertige, paix, ninja. Les réactions doivent respecter la priorité de l'état de travail/parole/sommeil, les entrées souris/tactile, le reduced motion, hors écran et arrière-plan, le retour au repos, la reprise après interruption, les erreurs réseau et la conservation des préférences. Ne pas inventer une animation différente quand une réserve est détectée. Préférer un original historique alternatif déjà disponible et vérifier provenance/hash ; toute nouvelle génération payante requiert autorisation distincte.

Recetter dans chaque interface existante : accueil/tableau de bord, création/édition de bot, profils, chat, équipes/agents, missions, applications, connaissances, atelier, Design Studio, Social Studio, Workflow Studio, autres écrans et sélecteurs existants. Rechercher exhaustivement les usages de CompanionPicker, Character, CompanionImg, DesignMascot, companionFor/companionOf et les anciennes collections. Comparer palette et ressources exactes sur chaque écran, ne pas reconstruire les interfaces Claude. Supprimer des sélecteurs les anciennes collections si encore visibles ; préserver préférences existantes et compatibilité, migration explicite et réversible, sans supprimer les implémentations avant preuve. Conserver la continuité pixel-close de FIN03/#155/#156.

## 6. P4 — Qualification multiplateforme

Exécuter les tests réellement dans les projets natifs existants. Ne pas inventer de résultat matériel à partir d'un émulateur.

```sh
npm ci
npm run typecheck
npm run build
npm run test
npm run check:docs
npm run release:check
```

Adapter aux scripts présents et aux environnements nécessaires (Docker, dépendances mobile/desktop, secrets test, navigateurs). Exécuter en plus les tests de `server/test/companions-r2.test.ts`, `web/scripts/companion-catalogue-audit.test.mjs`, character-live, companion accent, mobile lifecycle, interactions et sélecteurs ; identifier les commandes à partir des package.json et workflows existants. Utiliser le contrôle --release après assemblage intégral dans un worktree jetable, ne pas le faire passer sur un simple bundle partiel sans preuve R2 équivalente.

Matrice minimum : Web Chromium/Firefox/Safari, PWA, Android émulateur puis téléphone réel, iOS/iPadOS simulateur puis appareil réel, Windows, macOS, Linux desktop natif. Vérifier affichage 390px et grandes résolutions, modes clair/sombre, tactile/souris, reduced motion, audio, tous les écrans, cache hors ligne, sélection et réouverture après redémarrage. Produire versions de build, OS/appareils, captures/vidéos expurgées et vrais résultats. Ne jamais transformer un SKIP en PASS. Vérifier CI générale, Android, iOS, desktop, inventaire et assemblage sur la tête réconciliée.

## 7. P5 — Consolidation générale de SKLUBOT (sans extension)

Suivre [FINAL-RELEASE-V1-MASTER.md](FINAL-RELEASE-V1-MASTER.md) P0–P7 et le dernier audit d'unification. Relever le main courant et la PR #157 fusionnée ; ne pas rouvrir les chantiers déjà intégrés. Vérifier exclusivement les écarts bloquants :
- Restaurer interfaces natives et raccordements réellement fonctionnels de Claude, valider pixel-close sans nouvelle DA ni deuxième studio.
- Vérifier les chantiers existants CM07, Resource Guardian, Power Manager, isolation, reprise, Qwen et GPU/CPU, ordinateurs virtuels des bots, accès SFTP/PTY, migrations, sécurité, sauvegardes/rollback, permissions et charges réelles. Préserver CRM, sites, autres services. Utiliser des données de test isolées et ne pas entraîner de modèle avec sorties propriétaires Claude/OpenAI/Anthropic.
- Recetter toutes les fonctions existantes des studios et du produit, paiements et publication uniquement sandbox/avec les autorisations requises. Confirmer les données réellement persistées et actions réelles sans effets externes imprévus.
- Préparer distribution Web, Android, iOS/iPadOS, Windows, macOS, Linux : formats déjà supportés, signature/identifiants, conformité, confidentialité, restauration, tests physiques. Aucun achat, rebranding imposé, publication store, création de domaine ou changement de DNS sans choix explicite. Reprendre le dernier dossier de release/compliance existant plutôt que créer une architecture parallèle.
- Vérifier charge, supervision/alertes, restauration et rollback réels et versions/commits affichés par l'API health. Pas de fusion/deploiement simplement parce qu'une CI est verte.

## 8. P6 — Rapport de réception, conditions de sortie

Mettre à jour [CODEX-FINAL-RELEASE-STATUS.json](CODEX-FINAL-RELEASE-STATUS.json) à chaque étape, avec commit, environnement, date, commande et lien vers preuve, résultat PASS/FAIL/SKIP/BLOCKED et détail des écarts. Conserver les preuves privées pour les binaires et secrets. Ne pas remplacer une preuve précédemment vérifiée par un compteur théorique.

Ordre obligatoire : P0 réconciliation et accès -> P1 backup 40/40 + restauration -> P2 serveur et activation 177/177 -> P3 réception artistique/fonctionnelle -> P4 multiplateforme -> P5 consolidation globale -> P6 rapport. Les tâches indépendantes peuvent avancer en parallèle si elles ne modifient pas le même fichier/service. Si blocage d'accès, résoudre les tests locaux, la qualification, les interfaces et la documentation indépendante ; identifier exactement l'action opérateur manquante. Ne pas promettre un travail futur non exécuté.

Conditions minimales du verdict PRÊT :
- 177 IDs officiels exactement, 177 paires statiques, 2832 paires essentielles + 18 bonus, aucune référence manquante/corrompue.
- 40 archives privées vérifiées + restauration vide réussie. Aucun accès public aux originaux.
- 5700 WebP animés accessibles et validés, 177 compagnons utilisables en staging et toutes interactions recettées.
- Toutes interfaces et plateformes existantes qualifiées, tests physiques critiques exécutés, zéro défaut bloquant ouvert, rollback testé.
- CI du commit final réussie ; preuve d'absence de fuite/casse des workloads existants ; validations commerciales et sécurité accomplies.

Si un seul critère est absent : verdict NON PRÊT, blocage explicite, poursuite des travaux autorisés. Ne pas fusionner main, déployer en production ni annoncer FINAL RELEASE livrée sans preuve de réception et accord explicite du propriétaire. La prochaine étape est l'exécution, pas la réouverture de la production artistique.

**Objectif unique : SKLUBOT V1.0 — FINAL RELEASE.**
