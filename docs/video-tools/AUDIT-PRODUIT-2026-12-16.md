# Audit produit du Studio vidéo — 16 décembre 2026

Audit fait sur l'application réelle (copie locale de `main`, serveur et base vierges, compte de test fictif,
Chromium en 1440×900 et en iPhone 13), pas sur la galerie de développement. Aucune donnée SKLUBS n'a servi.

Niveau de preuve : **observé** = vu dans l'app réelle pendant cet audit. **Non testé** = je n'ai pas pu le vérifier.

## 1. Ce qui fonctionne (observé)

| Parcours | Résultat |
| --- | --- |
| Ouverture de l'app, bureau et téléphone | Aucune erreur JavaScript, aucune requête en échec |
| Groupe « Production » dans la barre de gauche | 5 entrées visibles, le Studio vidéo ouvre sa fenêtre |
| Création d'un projet (titre, 3 légendes, 2 images) | 3 plans, 12 s, ouverture de l'éditeur |
| Lecture | La tête de lecture avance (0:00 → 0:02 en 2,3 s) |
| Sélection d'un clip | Barre contextuelle : Découper, Modifier le texte, Animation, Dupliquer, Supprimer |
| Découper, Dupliquer, Supprimer, Annuler ×3 | 3 → 4 → 5 → 4 plans, retour exact aux 3 plans d'origine |
| Enregistrement automatique | « Enregistré » revient seul, une version 2 est créée |

## 2. Défauts constatés et corrigés dans cette branche

1. **Un rechargement fermait l'éditeur.** Dès l'ouverture d'un projet, l'adresse perdait son identifiant. Un
   rechargement, ou un téléphone qui remet l'onglet en mémoire après l'avoir libéré, ramenait au chat. L'onglet se
   souvient maintenant du projet ouvert (`sessionStorage`, propre à cet onglet) et le rouvre, seulement dans la
   conversation où il était. L'adresse reste propre. Un projet fermé ne se rouvre pas. Vérifié sur l'app réelle
   (rouvert après rechargement, oublié après fermeture) et par `web/scripts/artifact-restore.test.mjs`.
2. **Sélecteurs de fichiers bruts** dans la fenêtre de création (« Choose Files / No file chosen » au style du
   navigateur) : ils reprennent le bouton de l'app, 44 px au doigt.
3. **Titre en triple** sur téléphone (onglet, bandeau du panneau, barre de l'éditeur) : le bandeau du panneau est
   masqué pour un projet vidéo sur écran étroit. Gain d'environ 40 px pour l'aperçu.

## 3. Défauts constatés, non corrigés (à arbitrer)

Classés par effet sur un acheteur qui découvre le produit.

| # | Constat (observé) | Pourquoi ça compte | Piste |
| --- | --- | --- | --- |
| 1 | Premier écran sans modèle configuré : bandeau rouge « … is not answering. No model is set up yet. », plus une ligne « Model unavailable · Models · Check » dans l'en-tête, plus la carte « What remains to set up » : trois appels concurrents. L'identifiant brut du modèle (`anthropic:claude-fable-5-2`) est affiché. | Première minute d'un nouveau client : ça ressemble à une panne, pas à une étape de configuration. | Un seul message, ton neutre, une seule action. Hors du Studio : à décider avec toi. |
| 2 | Sur téléphone, le bandeau rouge reste collé au-dessus de la zone de saisie et masque en partie la carte du projet (boutons « Ouvrir / Copier ») tant qu'on ne fait pas défiler. | L'action principale de la carte est gênée. | Bandeau qui ne se superpose pas au contenu. |
| 3 | Fenêtre de création : « 4:5 format · Unavailable — The film is vertical… » en gras, pour un format qu'on ne propose pas ; « Open timeline » grisé sans dire ce qui manque ; format paysage par défaut. | Texte cryptique, bouton mort sans explication. Le format vertical est le plus courant pour le public visé. | Retirer la phrase, dire « Ajoutez un titre », choisir le format par défaut avec toi. |
| 4 | « Découper » est grisé quand la tête de lecture est au début du clip, sans explication. | On croit l'outil cassé. | Info-bulle ou texte « Placez la tête de lecture dans le clip ». |
| 5 | Bouton flottant vert « Save a quick copy » au-dessus de la frise, sans explication ; la barre « Sharing and data » ressemble à un rectangle vide. | Vocabulaire interne, effet inconnu. | Libellés explicites, ou intégrer ces actions au menu « … ». |
| 6 | La barre d'outils du clip défile sans indice : « Delete » est coupé en « Delet » à 390 px. | Paraît cassé, et le bouton le plus dangereux est celui qu'on voit mal. | Ombre de bord, ou réduire l'espacement. |
| 7 | Sur iPhone 13 dans le panneau, l'aperçu fait environ 130 px de haut (15 % de l'écran). | Pour un éditeur vidéo, l'aperçu est trop petit. | Passer le panneau en plein écran pour un projet vidéo. Change la mise en page : à valider avec toi. |

### Suivi — constats 1 à 7 retraités (PR #298 et PR #303, fusionnées dans `main`)

Vérifié dans l'app réelle locale (iPhone 13, compte de test fictif) ; non revérifié sur appareil physique ni sur l'app en ligne.

| # | État | Ce qui a changé |
| --- | --- | --- |
| 1 | Corrigé (PR #298) | Premier écran sans modèle : bandeau neutre « No model connected ». |
| 2 | Corrigé avec le 1 | Le bandeau n'est plus rouge ; la carte du projet reste lisible (non remesuré pixel par pixel). |
| 3 | Corrigé | Le « 4:5 Unavailable » a disparu avec la refonte. « Open timeline » grisé explique au toucher : « Donne un nom à ta vidéo pour continuer » (aucun texte permanent). |
| 4 | Corrigé | « Découper » grisé reste touchable et affiche 3 s : « Place la tête de lecture sur le plan pour le couper ». |
| 5 | Partiel | « Sharing and data » est le bouton de partage, rangé dans la ligne Versions / Télécharger. « Save a quick copy » reste sans texte ajouté. |
| 6 | Corrigé | Fondu au bord droit de la barre quand d'autres boutons sont cachés. |
| 7 | Amélioré | En-tête du panneau réduit à une ligne : l'aperçu gagne environ 44 px (zone de 241 à 259 px de haut). Il reste modeste : l'en-tête de l'éditeur et la zone de saisie du chat occupent encore la place. |

**Défaut trouvé pendant ce suivi et corrigé :** sur téléphone, la tête de lecture centrale était dessinée environ 2 s en avance sur l'horloge (la grille comptait une colonne de libellés masquée, le plan démarrait à x = 0). Mesure après correction : début du plan à 195 px pour une tête à 194 px, et le défilement suit l'horloge.

### État au 16 décembre 2026 (fin de journée)

| Élément | État | Preuve |
| --- | --- | --- |
| PR #284 (rechargement, sélecteurs, titre) | Fusionnée, en ligne | CI 15/15 vert avant fusion |
| PR #298 (premier écran sans modèle + accolade CSS manquante) | Fusionnée sans attendre le CI complet, sur accord du propriétaire | `css-balance.test.mjs` ; CSS servi vérifié |
| PR #303 (frise téléphone, barre d'outils, panneau compact, explications au toucher) | Fusionnée (`e725fc7a`), déployée | CI de `main` vert sur ce commit (fusion faite avant tout résultat de CI) |
| Version en ligne | `e725fc7a` | `/api/health` : 200 |

**Incident à retenir.** Ma résolution de conflit dans la PR #284 avait supprimé l'accolade fermante d'un bloc `@media (pointer: coarse)` de `VideoStudio.css`. Le bundler referme ce bloc sans erreur, donc la build et le CI sont restés verts, mais tout ce qui suivait ne s'appliquait plus qu'aux écrans tactiles : le bureau s'affichait en HTML brut. Cela a été en ligne à partir de 16 h 25 UTC et corrigé dans la PR #298. `web/scripts/css-balance.test.mjs` échoue désormais sur ce défaut.

**Choix du propriétaire consignés.** Pas de petits textes d'aide permanents dans le Studio : les boutons grisés expliquent seulement au toucher. Le déploiement Coolify est désormais piloté par une autre session ; cette session ne déploie plus.

**Vérifié par le propriétaire sur son téléphone, app en ligne (17 décembre 2026).** Le projet se rouvre après un rechargement ; la tête de lecture est alignée sur la règle et le plan avance avec la lecture ; le fondu apparaît sur le bord droit de la barre du bas ; « Découper » et « Open timeline » grisés expliquent au toucher. Constat rapporté de vive voix : pas de capture ni de mesure, modèle du téléphone et du navigateur non précisés.

**Reste à faire (non traité).** Libellé « Sharing and data » ; aperçu encore modeste sur téléphone ; trois endroits pour « connecter un modèle » (lien d'en-tête, bandeau, carte « ce qui reste à configurer ») à fusionner ou non ; une seule vérification sur appareil physique (celle du propriétaire, sans capture) ; export MP4 réel, vrai modèle et autres langues non testés.

## 4. Non testé (à ne pas présenter comme validé)

- Export MP4 réel et bouton « Lire l'export » : le serveur local n'a pas le Docker bureau.
- iPhone, iPad et Android réels (tout est en émulation Chromium).
- Génération avec un vrai modèle et Higgsfield (aucun modèle n'est configuré sur la copie locale).
- Création de compte par e-mail, paiement, plusieurs utilisateurs en même temps.
- Montage long (plusieurs minutes, médias lourds), mémoire et fluidité.
- Lecteur d'écran, et rendu visuel des 6 autres langues.
- Le site en ligne : aucun compte et pas de Chrome dans cette session.

## 5. Ordre proposé pour rendre le produit vendable

1. Premier écran sans modèle (n° 1, 2) : c'est ce que voit tout nouvel utilisateur avant le Studio.
2. Textes et états morts du Studio (n° 3, 4, 5, 6) : de petits changements de libellés, sans toucher aux moteurs.
3. Disposition téléphone de l'éditeur (n° 7) : la décision de design la plus lourde.
4. Qualification sur matériel réel (iPhone, Android) et avec un vrai export MP4, avant toute promesse publique.
