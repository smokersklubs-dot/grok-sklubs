# Compagnons : la collection officielle de personnages

*Décision du propriétaire du 7 décembre 2026.* Les bots portent désormais des **compagnons en peluche** : 18 formes, chacune en plusieurs couleurs (177 images : 81 pastels, puis 48 « vives » et 48 « contrastes » ajoutées le 8 décembre 2026). L'ancienne restriction de couleurs est levée : les personnages gardent leurs vraies couleurs (violet, rose, jaune, pêche…).

## Origine et licence des images

- **Origine** : images fournies par le propriétaire de Sklubot.
  - Les 81 pastels : planches détourées en PNG transparents 512 × 512, une par forme et couleur, nommées `<NN>-<forme>-<couleur>.png`.
  - Les 96 vives et contrastes (8 décembre 2026) : quatre planches du propriétaire sur fond clair, 6 formes × 4 couleurs chacune, avec titres de colonnes et de lignes : `vives-01-06` et `vives-13-18` (Rouge cerise, Orange, Jaune soleil, Émeraude), `contrastes-01-06` et `contrastes-07-12` (Turquoise, Bleu nuit, Blanc perle, Charbon). Elles ont été détourées hors du dépôt en PNG 512 × 512 du même format (titres retirés, ombre de contact gardée en noir translucide, trou de l'anneau ouvert, Blanc perle séparé du fond clair par sa teinte chaude), puis passées dans le même script.
- **Licence** : propriété du propriétaire de Sklubot, utilisées par Sklubot et livrées avec lui. Ce ne sont pas des ressources de tiers : rien à ajouter à `THIRD_PARTY_NOTICES.md`. Ne pas les réutiliser hors de Sklubot sans son accord.
- **Dans le dépôt** : `web/public/companions/256/<forme>-<couleur>.webp` et `web/public/companions/96/<forme>-<couleur>.webp` (≈ 2,4 Mo pour les 354 fichiers ; le navigateur ne charge que les visages affichés). Les PNG d'origine ne sont pas dans le dépôt.

## Refaire les images

```bash
node --experimental-strip-types --no-warnings scripts/companions/build-companions.mjs <dossier des PNG>
```

Le script (`scripts/companions/build-companions.mjs`, avec `sharp`, déjà une dépendance du serveur) :
1. vérifie que les 177 images attendues sont là (liste dans `server/src/companions.ts`) ;
2. retire les restes de la planche (étiquettes, petites taches) : seul le personnage et son ombre restent ;
3. cadre chaque personnage de la même façon (centré, marge de 4 %) ;
4. écrit le WebP en 256 px (qualité 72) et en 96 px (qualité 76), avec transparence.

## Les formes et les couleurs

Trois familles, dans cet ordre dans le sélecteur (un petit espace marque le début de chaque famille) :

- **Pastels** : Violet, Menthe, Bleu ciel, Rose (toutes les formes), puis Jaune, Pêche, Corail, Lilas (quelques formes).
- **Vives** : Rouge cerise, Orange, Jaune soleil, Émeraude (`cerise`, `orange`, `soleil`, `emeraude`).
- **Contrastes** : Turquoise, Bleu nuit, Blanc perle, Charbon (`turquoise`, `nuit`, `perle`, `charbon`).

| Forme | Pastels | Vives | Contrastes |
|---|---|---|---|
| Boule, Poire, Nuage, Haricot | Violet, Menthe, Bleu ciel, Rose | oui | oui |
| Cube | + Pêche | oui | oui |
| Capsule | + Jaune | oui | oui |
| Cœur | + Corail | — | oui |
| Étoile | + Jaune | — | oui |
| Lune, Triangle, Trèfle | les quatre | — | oui |
| Galet | + Pêche | — | oui |
| Champignon, Fantôme | + Lilas | oui | — |
| Éclair | + Jaune | oui | — |
| Flamme | + Corail | oui | — |
| Anneau, Losange | les quatre | oui | — |

Identifiant d'un compagnon : `<forme>-<couleur>` sans accents (`coeur-corail`, `boule-bleu-ciel`).

## Dans le code

- **Données** : `server/src/companions.ts` (formes, couleurs et familles, liste des 177, correspondance des anciennes apparences, choix par défaut). Partagé par le serveur et l'appli web.
- **Apparence d'un bot** : `character.type = "companion"` (le type par défaut) et `character.companion = "<forme>-<couleur>"`. Les types classiques (mascotte, points, muse) restent disponibles.
- **Anciens bots** : rien n'est réécrit dans la base. Une apparence enregistrée avant la collection (type « mascotte » sans champ `companion`) s'affiche avec le compagnon qui correspond à son ancienne forme et à sa couleur (`companionFor`) ; le serveur envoie toujours un compagnon concret. Un bot qui avait choisi « points » ou « muse » les garde.
- **Nouveaux bots** : une forme qu'aucun bot du compte ne porte encore, dans une couleur qui tourne (`pickCompanion`), sauf si le créateur en choisit une. Les modèles d'équipe (`server/templates/*.md`) nomment leurs compagnons (`companion=…` dans la ligne `look`).
- **Choix** : `web/src/components/CompanionPicker.tsx` : une forme parmi 18, puis une couleur parmi celles qui existent pour elle, rangées par famille ; la teinte de chaque pastille et la couleur d'accent de la discussion viennent de `COMPANION_TINT` (`web/src/lib/colors.ts`) (fenêtre « Créer un bot », Réglages du bot → Général → Apparence).
- **Affichage** : `web/src/components/Character.tsx` met l'image dans les mêmes calques animés que les autres personnages (respiration, travail, saut de joie, sommeil ; tout s'arrête si l'appareil demande moins d'animations). Les images sont des fichiers statiques (`/companions/…`), jamais dans les scripts ; le navigateur prend le fichier de 96 px pour les petits visages et celui de 256 px pour les grands ou les écrans fins. Le serveur les sert avec une semaine de cache.
- **Mobile** : `mobile/src/components/Character.tsx` charge la même image depuis le serveur du compte (`expo-image`, en cache sur le téléphone).
- **Fichiers d'équipe** : la ligne `look` porte `companion=<forme>-<couleur>` (`none` pour les types classiques).


### Réception hors ligne de la V1.0

Le catalogue officiel reste celui de `COMPANION_IDS` : 177 identifiants, 18 formes, 16 couleurs réparties par forme. Les 111 autres combinaisons théoriques et leurs candidats de production ne sont pas un critère de livraison et restent hors catalogue. Aucune régénération ni substitution de couleur.

La récupération historique contient 2 832 boucles essentielles (16 par identifiant) et les 18 bonus originaux du Cœur menthe. Les sauvegardes sources et les WebP 96/256 px doivent rester dans un stockage privé autorisé ; les archives de preuve et les planches de revue ne sont pas des archives de production.

Depuis un **worktree jetable, propre et non déployé**, avec les dépendances existantes installées et les 40 ZIP originaux reconstitués dans un répertoire privé hors dépôt, sous leur nom exact `<artifactId>-<name>.zip` :

```bash
python3 scripts/companions/higgsfield-recovery/assemble-original-candidate.py --list-original-archives > /chemin/prive/original-ledger.json
python3 scripts/companions/higgsfield-recovery/backup-archives.py --ledger /chemin/prive/original-ledger.json --destination /chemin/prive/archives --verify-only
python3 scripts/companions/higgsfield-recovery/assemble-original-candidate.py --archive-dir /chemin/prive/archives --stage /chemin/prive/stage-v1-neuf --apply-release
node --experimental-strip-types scripts/companions/audit-release-inventory.mjs --release --report=/chemin/prive/inventory-v1.json
npm run typecheck
npm run build
```

Le mode hors ligne ne dépend plus des archives temporaires GitHub Actions. L'assemblage contrôle les SHA-256, l'identité des références, les GIF historiques, les WebP et la matrice complète avant d'appliquer le manifeste et les fichiers au worktree. Le contrôle `--release` refuse tout catalogue incomplet, tout bonus manquant ou non officiel et toute animation déclarée sans ses deux tailles. Il exige 177 paires statiques et 2 850 paires animées, soit 354 WebP statiques et 5 700 WebP animés.

Ne pas publier le contenu brut des archives, ne pas committer automatiquement le worktree généré, ne pas déployer sur la seule foi d'un registre. Vérifier la réception artistique sur fonds clair/sombre et la lecture réelle dans tous les espaces Web et natifs ; tester les gestes et les états sur appareils physiques. Une compilation ou un inventaire réussi ne vaut pas validation visuelle ni production.

## Compagnons animés (8 décembre 2026)

Un compagnon peut avoir des boucles animées, une par humeur, pour que son visage vive comme celui de la mascotte (il respire, cligne des yeux, salue, rit, réfléchit, dort).

- **Fichiers** : `web/public/companions/anim/<px>/<forme>-<couleur>-<humeur>.webp` (WebP animé transparent, 96 et 256 px), humeurs des états `idle`, `wave`, `joy`, `think`, `sleep`, `talk` (parole ; `talk_happy` en réserve), regard `look_left`, `look_right`, `look_up`, `look_down`, émotions `surprised`, `love`, `laugh`, `shy`, `curious`, `sad`, `pout`, `wink`, `dizzy`, `yawn`, `excited`, `peekaboo`, `giggle`, gestes pour rire `peace`, `rock`, `finger_guns`, `shaka`, `dab`, `swagger`, `heart_hands`, petit ninja `ninja_seals`, `ninja_poof`, `ninja_zen` (34 boucles ; poses de rue génériques, pas de vrais signes de gangs ; signes ninja génériques, rien de repris d’un anime).
- **Origine** : générées avec GPT Image 2.6 (via Higgsfield) à partir de l'image officielle du compagnon, puis recadrées comme les images fixes. Même licence que les images fixes.
- **Jeu avec la personne** (`web/src/components/character/companionPlay.ts`, grands emplacements `interactive` seulement) : il suit la souris des yeux ou regarde où le doigt touche ; un toucher ou un clic le fait rire, sursauter, cligner de l'œil ou rougir ; un appui long le fait fondre d'amour ; le frotter le chatouille ; cinq tapes rapides lui font tourner la tête ; laissé seul, il fait de temps en temps coucou, coucou-caché ou trépigne pour jouer (pas quand le bot travaille ou dort). Petite vibration sur Android. Page de test en développement : `?dev=companion`.
- **Liste** : `ANIMATED_COMPANIONS` dans `web/src/components/character/companion.tsx`. Un compagnon absent de la liste garde son image fixe.
- **Humeur jouée** (`companionMood`) : repos, écoute, attente et parole → `idle` ; réponse fraîche (`happy`) → `wave` ; réflexion et travail → `think` ; sommeil → `sleep` ; euphorie (pépite trouvée) → `joy`, et la feuille de style fait défiler ses couleurs en arc-en-ciel.
- **Moins d'animations** : si l'appareil le demande, ou si la page est en arrière-plan, l'image fixe est affichée et l'arc-en-ciel s'arrête.
- **Premier compagnon animé** : `coeur-menthe` (test). Poids : environ 5,8 Mo par compagnon pour ses 34 boucles, donc environ 1 Go pour les 177 : à servir hors du dépôt (stockage objet) avant de tout générer.
- **Les 177 sont animés** (8 décembre 2026) : 16 boucles clés chacun (`KEY_MOODS`), 34 pour le Cœur menthe. L'ensemble pèse environ 450 Mo (96 et 256 px), trop lourd pour git : seules les boucles de `coeur-menthe`, `boule-violet`, `flamme-orange` et `etoile-jaune` sont dans `web/public/companions/anim`. Le reste va dans le bucket Cloudflare R2 `sklubot-compagnons` (même arborescence `96/` et `256/`), et la variable de build `VITE_COMPANION_ANIM_URL` (adresse publique du bucket) anime alors les 177. Sans elle, seuls les quatre compagnons du dépôt bougent. Sauvegarde des fichiers : branche `claude/compagnons-boucles`.

## Volume des animations en préproduction

Le service `sklubot-preprod` lit les 164 fichiers du build en priorité. Le volume Docker `sklubot_preprod_fin03`, monté en lecture seule sous `/app/web/public/companions`, apporte les 5 536 WebP des 173 autres compagnons. La route existante cherche dans ces deux répertoires avant de solliciter le coffre facultatif. La préproduction ne nécessite donc pas de clé de stockage. Ne pas supprimer ce volume lors d'une reconstruction. Il est séparé de la base applicative.

Pour restaurer le volume, partir des paquets de distribution vérifiés et extraire dans un espace privé vide les deux tailles des 173 compagnons absents du build. Conserver les chemins `anim/{96,256}/<identifiant>-<humeur>.webp`. Pour cette version, la somme SHA-256 du manifeste trié est `4a9429fce55d6784fc76ee0a5b296d47d0b6f89136d79fac677253b976903725`. Chaque ligne contient la somme hexadécimale d’un fichier, deux espaces, le chemin commençant par `web/public/companions/anim/` et un saut de ligne LF. Trier les chemins par octets. Vérifier avant installation, sans modifier les dessins, les couleurs ou les quatre variantes du build.

### Restaurer depuis les cinq paquets de distribution

Sur l’hôte de recette, placer les cinq ZIP de distribution et `LIVE01-runtime-integrity.json` dans un dossier privé hors dépôt. Utiliser Python 3.9 ou plus récent. La destination doit être nouvelle, dans un répertoire privé existant. L’extraction vérifie les empreintes du manifeste, des ZIP et de chaque WebP, puis relit le résultat avec les fichiers de la version courante. Elle ne modifie ni le dépôt ni un volume actif. Les 164 boucles fournies avec la version gardent la priorité.

```bash
python3 -B scripts/companions/stage_fin03_runtime.py --packs /srv/fin03/paquets --staging /srv/fin03/candidat
python3 -B scripts/companions/stage_fin03_runtime.py --verify /srv/fin03/candidat/companions/anim
node --experimental-strip-types scripts/companions/audit-release-inventory.mjs --release --extra-animations=/srv/fin03/candidat/companions/anim
```

Sauvegarder et vérifier l’ancien volume avant toute bascule. Seul le contenu de `candidat/companions` va à la racine du volume de recette. Le dossier `anim` doit être directement à cette racine et lisible par le serveur. Conserver les archives et les reçus hors de ce volume. Après copie, relancer `--verify` sur le dossier `anim` réellement monté. En cas d’écart, conserver le volume précédent et suspendre la bascule. Pour revenir en arrière, restaurer ensemble la version et le volume de recette précédents.

Le reçu de l’outil des 40 archives originales distingue les archives relues (`r2_custody_verified`) des clés canoniques relues après envoi (`r2_upload_complete`). Une clé à plat peut fournir une sauvegarde exploitable. Le lecteur R2 du serveur demande une clé incluant l’empreinte. Une sauvegarde seule ne prouve donc pas la lecture par les clients.

### Contrôler le catalogue servi

Depuis la racine du dépôt, contrôler le build et son complément avec la commande suivante.

```bash
node --experimental-strip-types scripts/companions/audit-release-inventory.mjs --release --extra-animations=/chemin/prive/anim
```

Sur une copie du commit candidat avec les dépendances installées, utiliser `--companions` pour contrôler les dix groupes d’identifiants et décoder quatre échantillons. Pour la réception complète, `--companions=full` vérifie aussi l’empreinte cumulée des 5 700 fichiers aux URL versionnées. Le transfert représente environ 817 Mo et ne démarre que si le commit du serveur correspond à la référence attendue. Une erreur HTTP, une boucle absente ou une empreinte différente bloque ce contrôle.

```bash
node --experimental-strip-types scripts/release-check.mjs https://sklubot-preprod.sklubs.fr --ref HEAD --companions=full --strict
```

L'audit exige 177 paires de portraits, 2 832 paires de boucles et 18 paires de bonus. Le test serveur contrôle aussi la priorité du build et la revalidation HTTP. Après déploiement, vérifier le commit via `/api/health`, puis chaque groupe de 18 identifiants au plus via `/companions/animations.json?ids=…`. Télécharger les deux tailles de chaque humeur sur le service de recette. Les 5 700 chemins de cette version représentent 816 938 800 octets. Pour le manifeste calculé avec les chemins HTTP commençant par `/companions/anim/`, la somme attendue est `0c48ad57f4a6b2ebce8989ab614c9eb1e4283bf5b54621653411900fe744c1cb`.

Le web et le mobile ajoutent `?v=0c48ad57f4a6` aux liens des boucles. Ce préfixe de la somme HTTP écarte les réponses 404 encore en cache après une restauration. Conserver la version si le contenu ne change pas. Si les fichiers changent, recalculer la somme sur les chemins sans paramètres, actualiser `COMPANION_LOOP_VERSION` et le test de récupération, puis vérifier les liens versionnés depuis l’extérieur.

Pour tester la sélection, choisir Poire puis Pêche. La demande reste en attente, Cube et Galet sont proposés. Annuler doit rétablir le dernier compagnon validé. Sélectionner une forme compatible permet de l’enregistrer. Dans la conversation, toucher le compagnon ouvre son activité et toucher son nom ouvre le menu. Contrôler aussi les silences, les erreurs, les demandes de validation et la réduction des animations.

## Parole mobile et qualification

L’appel serveur Android mesure la fenêtre PCM correspondant à la tête de lecture AudioTrack. Le candidat iOS non-store mesure l’énergie des trames mono rééchantillonnées selon l’horloge du lecteur AVAudioPlayerNode. Les événements natifs sont bornés en fréquence et associés à un identifiant de lecture distinct de celui du serveur, y compris après reconnexion. La bouche sélectionne la boucle de parole uniquement lorsque l’énergie de sortie franchit le seuil. Deux fenêtres calmes rétablissent le repos ou l’écoute. Le microphone ne pilote pas cette animation. La reconnaissance et la synthèse intégrées au téléphone et les anciens binaires n’ont pas de mesure de sortie : leur animation reste estimée.

Les WebP de parole sont des boucles d’animation existantes, pas des visèmes phonétiques. Il faut une représentation articulée ou des images de visèmes et une recette audio/vidéo sur appareils physiques pour certifier la synchronisation phonème par phonème. Le gate iOS store ne change pas. Les tests JS, Kotlin (workflow Android) et Swift (workflow iOS) mesurent notamment silence, énergie, interruption, reconnexion et rejet des événements périmés. La compilation et le démarrage du simulateur ne valident pas à eux seuls le parcours vocal ni les conditions Bluetooth.

## Présence expressive — candidat de recette

Le comportement visé est celui d'un assistant visible, attentif et utile, non d'une mascotte qui bouge sans lien avec le travail. La référence fonctionnelle est la capacité d'un assistant à signaler une activité et à solliciter une décision sans masquer le travail réel. Aucun dessin, code ou animation d'un produit tiers n'est reproduit. Les 177 modèles et leurs boucles d'origine restent inchangés.

- Au repos, une réaction douce et courte (regard, clin d'œil, salut) est choisie dans les seules boucles de l'identité courante, sans répétition immédiate. Les gestes plus exubérants restent réservés aux interactions volontaires.
- En écoute, seul le regard dirigé peut remplacer le repos sur le web. Pas de jeu spontané ni de vibration pendant l'écoute. Toute animation ludique cède à la parole, au travail, à une demande de validation, au sommeil ou à un salut de réponse. Le changement de mode annule la réaction antérieure.
- Sur mobile, le compagnon de l'en-tête de la conversation ouverte peut désormais réagir au repos. Une réponse complète, constatée depuis le début de la tâche dans la même génération de conversation et dans le même canal, permet un salut bref. Pas de salut sur erreur, réponse partielle, interruption, ancienne réponse rechargée ou changement de compte, de serveur ou de conversation.
- Les images déjà chargées sur le web peuvent être affichées directement lors d'un changement d'expression pour limiter les flashs du portrait fixe. Un échec conserve le portrait exact, sans autre couleur ni ancienne boucle de parole.
- La réduction de mouvement et les règles de visibilité restent inchangées. Les réglages d'intensité restent individuels. Aucun geste ne déclenche une action externe ni n'affirme une réussite de mission.

Recette visuelle encore requise sur la préproduction et les appareils physiques : repos prolongé, regard, écoute, parole avec silences, travail, validation et réponse finalisée, puis interruption, retour arrière-plan, changement de modèle, réduction de mouvement et connexion réseau ralentie. Comparer les transitions à une vidéo de référence autorisée de Dot plutôt que de prétendre reproduire son moteur ou ses ressources.

### Présence discrète — référence visuelle du 22 décembre 2026

L'enregistrement fourni par le propriétaire (63,9 s, 512 × 1112, 30 i/s) montre un petit avatar vivant pendant une conversation écrite : clignements, regards latéraux et léger changement de posture. La piste audio est silencieuse et aucun appel vocal n'y est montré. Ne pas en déduire une précision labiale, des timings internes ou un moteur propriétaire.

- Portrait interactif web à partir de 36 px et en-tête mobile déjà opt-in : les réactions spontanées en taille compacte sont limitées au regard, au clin d'œil et à la curiosité si la boucle existe. La cadence est plus courte qu'en grand format, avec variation stable par modèle et selon l'intensité et le mouvement de repos choisis. Le mode statique, les préférences de clignement et la réduction de mouvement priment.
- Les mouvements de repos `float`, `sway` et `bounce` influencent respectivement la retenue, le regard latéral et les réactions plus expressives. Ces réglages ne changent ni la capacité ni l'autonomie de l'agent. Les gestes volontaires existants restent disponibles dans les grands emplacements.
- Préchargement web limité aux états fréquents et aux micro-expressions disponibles, jamais pour les grilles non interactives. Pas de nouveau visuel, pas de remplacement d'une identité. Sur mobile, une réaction programmée pour l'ancienne identité ne s'affiche pas sur la nouvelle et une transition interrompue par la réduction de mouvement remet l'accent corporel à zéro.
- Les tests ciblés parcourent les 177 identités du manifeste et contrôlent les cadences, les expressions discrètes et les préférences. La validation visuelle des WebP réels reste à effectuer en préproduction. Le mouvement de bouche reste une boucle raster commandée par l'audio, pas un système de visèmes synchronisés : il faudra des couches de bouche ou des ressources phonétiques compatibles avec les images d'origine, puis une mesure sur appareils physiques.


### Corps synchronisé sur la sortie audio — 23 décembre 2026

Le mouvement de parole ne doit plus être un battement arbitraire sur mobile. Le niveau PCM de sortie déjà fourni par les lecteurs iOS/Android est transmis par `ServerCall` au canal visuel en mémoire `playbackMotion` (sans écriture du store ou transmission de texte/audio). Une génération de session et l'identité du bot isolent les abonnés ; un niveau périmé, invalide ou appartenant à un ancien lecteur est ignoré. Interruption, fin, changement de compte/bot, perte de focus et reconnexion remettent le canal à zéro. Un nouvel avatar ne reprend pas un échantillon vieux de plus de 220 ms ; l'absence de mesure ferme aussi la boucle de parole après ce délai sans interrompre ni acquitter le flux audio. Les transitions écoute/parole rendent le corps plus stable au lieu de déclencher un rebond à chaque silence.

`useBodyMotion` transforme l'énergie uniquement en légère déformation du corps, avec attaque et relâchement sur le pilote natif et arrêt si la réduction de mouvement est activée. La courbe commune `server/src/clientshared/companionSpeechMotion.ts` est également utilisée dans `web/src/components/character/life.ts`. Sur Android avec synthèse locale sans niveau PCM, la pose reste discrète et la boucle de parole reste approximative. Rien ne dépend du niveau micro pour animer la bouche du compagnon.

**Limite :** les WebP d'origine restent des boucles raster ; aucun visème distinct, aucun alignement de phonèmes n'est revendiqué. Tests déterministes de la courbe, du canal et du transport ; tests réels de parole, transitions et synchronisation à réaliser sur appareils physiques. Pas de modification d'assets, de configuration voix, ni de production.


### Visèmes acoustiques — candidat isolé

Le contrat v1 transporte uniquement une piste horodatée de neuf formes labiales (`rest`, `closed`, `teeth`, `mid`, `wide`, `round`, `pucker`, `bite`, `tongue`) associée au WAV exact. Le candidat peut utiliser un exécutable Rhubarb Lip Sync déjà contrôlé par l'opérateur (https://github.com/DanielSWolf/rhubarb-lip-sync, mode phonetic, JSON). Aucun binaire, modèle ou nouvelle dépendance n'est installé par ce commit. L'analyse est facultative, locale, bornée (un processus, 1,5 s maximum d'exécution, WAV <= 10 s) ; pas de texte envoyé, fichiers temporaires nettoyés. Ne définir `OLLOBU_PREPROD_VISEME_BINARY` qu'en recette isolée après vérification de la provenance/licence, des ressources et de la latence. Aucun alignement déduit du texte, aucune analyse de morceaux streamés incomplets. Si l'analyse manque ou échoue, l'audio historique continue.

Les clients peuvent lire l'expression depuis l'horloge AudioContext (Web/desktop) ou la position PCM rendue des lecteurs natifs (iOS/Android). L'ancienne version native sans position ne simule pas de synchronisation. Une piste invalide, un autre bot, un ancien appel ou une interruption ne doivent jamais animer la bouche. Les sources `currentCallViseme` et `currentNativeViseme` sont raccordées au transport, **pas encore à un portrait articulé**.

Le registre de rig exige neuf cadres exacts approuvés par identité. Il n'existe pas encore de cadres de visèmes homologués dans les 2 850 boucles originales ; ne pas les inventer, redessiner ou remplacer par une autre couleur. Une recette artistique des dérivés à partir des sources autorisées est indispensable, avant de raccorder le rendu. Le contrôle `validateVisemeRig` valide les chemins et la complétude déclarée, pas l'existence des fichiers ni leur qualité visuelle.

Recette physique restante : enregistrer la parole et l'écran simultanément sur iPhone, Android et Windows avec une phrase française et anglaise, silences, p/b/m, f/v, voyelles arrondies et ouvertes, interruption, reconnexion, Bluetooth, changement de compagnon et réduction de mouvement. Comparer les timestamps audio/visuels et les formes à une annotation humaine; ne pas certifier un alignement phonème par phonème à partir d'une simple simulation. Préproduction uniquement.

### Réception d'un coffre privé contenant les anciennes clés à plat

Les archives `originals/fin03/<basename>.zip` ne sont pas un certificat d'intégrité et ne doivent pas être recopiées automatiquement dans R2. Pour éviter le doublon de 4,51 Go, le candidat accepte uniquement un reçu opérateur complet (40 archives, SHA-256 intégral et taille du ledger, blocs de 4 Mio SHA-256). Il lie le reçu au compte, bucket, chemin canonique attendu et chemin à plat. Chaque Range à plat est ensuite contrôlé par les empreintes des blocs avant extraction ; une réponse 200 entière, un Range erroné ou des octets modifiés donnent 404 sans repli non vérifié. Aucun jeton ni ZIP ne transite vers le client. Le cache de blocs est limité à 32 Mio, les téléchargements de blocs sont sérialisés et le cache de boucles existant est conservé.

Après autorisation séparée du compte, quota d'opérations et lecture du bucket seul : l'opérateur crée un répertoire privé 0700 sur un volume persistant, définit **explicitement** `CLOUDFLARE_ACCOUNT_ID`, `COMPANIONS_R2_BUCKET` et un jeton REST de lecture autorisé, puis lance `python3 scripts/companions/verify-fin03-flat-proof.py --verify-flat --receipt <répertoire-privé>/receipt.json`. Ne jamais utiliser un jeton d'administration/écriture. La vérification effectue des GET complets et limités aux 40 ZIP, ne stocke pas les ZIP, ne modifie pas R2 et ne laisse aucun reçu partiel. Le reçu privé 0600 doit être protégé des autres utilisateurs et des sauvegardes publiques. Ne pas le modifier à la main. Le serveur lit le reçu à son démarrage via `COMPANIONS_R2_FLAT_PROOF_FILE` (chemin dans son volume). Sans ce réglage, reçu valide ou bonne identité compte/bucket, la lecture à plat n'est jamais activée. Ne pas utiliser ce réglage sur un coffre public. La validation réelle du protocole Range 206 et des 177 identités/2 850 boucles constitue une recette préproduction distincte.

**Permission importante** : ce code conserve l'API REST de lecture historique. Un jeton R2 Object Read only limité au bucket utilise l'API S3, et ne doit pas être injecté comme Bearer REST. Si la permission REST `Workers R2 Storage Bucket Item Read` n'est pas réductible au coffre (le compte contient d'autres données), ne pas attribuer une permission de compte plus large. L'adaptateur S3 SigV4 en lecture seule et l'outil de preuve sont qualifiés sur fixtures synthétiques (voir [configuration dédiée](COMPANIONS-R2-S3-READ.md)); la lecture réelle du coffre reste à valider avec les credentials spécifiques au bucket avant d'activer. Documentation : https://developers.cloudflare.com/r2/api/tokens/ et https://developers.cloudflare.com/api/r2/objects/methods/get/. Aucun changement de compte, jeton, domaine public ou déploiement n'est implicite.
