# VS01–VS10 — REA salle blanche OpenCut / SKLUBOT Studio vidéo

Date : 2026-12-16. Demande du propriétaire : le Studio vidéo doit être l'outil propre de Sklubot, vendable, au niveau des éditeurs grand public (CapCut, OpenCut), sans reprendre leur code.

## Source étudiée et frontière de la salle blanche

| Élément | Valeur |
|---|---|
| Source fonctionnelle | Page publique du dépôt `OpenCut-app/OpenCut` et descriptions publiques d'OpenCut et de CapCut (lecture seule, 16/12/2026) |
| Licence | OpenCut : **MIT**. La reprise serait permise avec attribution, mais **nous ne la faisons pas** : idées et comportements seulement. Le projet est en cours de réécriture complète, donc instable comme référence. |
| Méthode | Documentation publique seulement ; rien cloné, installé ni exécuté. Aucun code, texte, icône, nom interne ni mise en page repris. |
| Limite | REA = reproduction indépendante de comportements, pas une garantie juridique. |

## Ce que font ces éditeurs (comportements observables)

- Montage sur une ligne de temps à plusieurs pistes (vidéo, image, texte, son), avec aperçu en temps réel.
- Fichiers gardés chez l'utilisateur, export sans filigrane.
- Feuille de route publique d'OpenCut : API d'édition, greffons, serveur MCP pour les agents IA, mode sans interface pour le rendu par lots, onglet de script.

## Ancrages natifs Sklubot existants

Le moteur côté serveur est déjà très riche : `videostudio.ts`, `studiomontage.ts`, `studioclips.ts`, `studiocaptions.ts`, `studiosubtitleparse.ts`, `studiowords.ts`, `studioreframe.ts`, `studiomultiexport.ts`, `studioplatforms.ts`, `studioroughcut.ts`, `studioretakes.ts`, `studioducking.ts`, `studiolayers.ts`, `studiolut.ts`, `studiomotion.ts`, `studiopresets.ts`, `studioqueue.ts`, `studioexec.ts` (rendu sur l'ordinateur Linux du bot). Côté web : `VideoStudio.tsx`, `StudioHome.tsx`, `StudioJobProgress.tsx`.

**L'écart est surtout dans l'interface :** le formulaire actuel (titre, « texte des plans » avec minutages, fichiers, bande-son) n'expose qu'une petite partie de ce que le moteur sait faire.

## Écarts constatés en production le 16/12/2026

- Montage décrit en texte (`[00:12.50]`) : pas de ligne de temps visuelle ni d'aperçu avant rendu.
- Génération vidéo IA non branchée (`video.provider: null`).
- La collection « Ateliers de Chine » vient d'un dossier commun du serveur (`data/studio-collection`) : elle s'affichait pour tous les comptes. Corrigé dans la PR #294 (`studiocollection.ts` : réservée au propriétaire du serveur, test `server/test/studio-collection.test.ts`), pas encore en ligne.
- Le rendu partage le disque du serveur, plein à 93 %.
- Le format 4:5 est annoncé « Indisponible ».

## Feuille de route et preuves d'acceptation

| ID | Comportement à obtenir | Preuve d'acceptation |
|---|---|---|
| VS01 | Ligne de temps visuelle : pistes vidéo, texte et son ; ajouter, couper, déplacer et rogner un plan ; annuler et rétablir | Un montage de 5 plans se construit sans écrire de minutage ; il survit au rechargement |
| VS02 | Aperçu en direct basse définition, synchronisé avec la ligne de temps, avant tout rendu | Déplacer la tête de lecture montre la bonne image en moins d'une seconde |
| VS03 | Sous-titres automatiques depuis la voix, modifiables mot par mot, avec styles | Une vidéo parlée de 30 s reçoit ses sous-titres ; corriger un mot ne décale pas les autres |
| VS04 | Recadrage automatique 16:9 → 9:16, 1:1 et 4:5, avec suivi du sujet | Un même montage s'exporte en 4 formats ; le sujet reste dans le cadre |
| VS05 | Modèles de départ par usage : reel produit, témoignage, déballage, présentation | Un nouveau compte produit un premier film à partir d'un modèle en moins de 5 minutes |
| VS06 | L'agent monte : à partir des médias et d'un objectif, il propose un découpage modifiable sur la ligne de temps, jamais un rendu final imposé | La proposition arrive en brouillon ; rien n'est exporté sans action de l'utilisateur |
| VS07 | Génération de plans par IA via un fournisseur configurable, avec coût affiché avant lancement | Le coût est montré, l'accord est demandé, et le plan généré arrive sur la ligne de temps |
| VS08 | Collection et bibliothèque par compte, jamais partagées entre comptes | Un compte client ne voit aucun fichier d'un autre compte ni du propriétaire du serveur |
| VS09 | Rendu fiable : place disque vérifiée avant lancement, file avec reprise, message clair en cas d'échec | Disque insuffisant : le rendu est refusé avant de commencer, avec la raison |
| VS10 | « Programmer dans Social Studio » depuis l'export, média déjà attaché | L'export arrive dans un brouillon social sans nouvel envoi de fichier |

## Règles

- **Indépendance commerciale :** aucune bibliothèque sous licence GPL ou AGPL dans le moteur. Vérifier la licence exacte de chaque composant de rendu avant de l'ajouter, et conserver les mentions des composants MIT ou Apache.
- Les médias du client restent sur son espace ; aucun envoi à un tiers sans le dire et sans accord.
- Ne pas reprendre : mise en page, raccourcis propres, icônes et textes d'OpenCut ou de CapCut.
