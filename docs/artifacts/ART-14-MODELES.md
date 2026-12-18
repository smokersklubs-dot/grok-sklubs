# ART-14 — Réutiliser une application comme modèle

Branche `claude/art14-templates`. État au 16 décembre 2026.

## Ce que voit l'utilisateur

Dans **Créations › Créer** (fenêtre « Nouvelle création »), la liste **Type** propose, en plus des 6 modèles de départ et des demandes à l'agent :

- **À partir de mes applications** : ses propres créations (applications) ;
- **À partir des applications partagées avec moi** : celles auxquelles on l'a invité.

Quand une application est choisie, une phrase indique : « Une copie privée du code est créée pour cet agent. Les données, les commentaires et les accès ne sont pas copiés. ». « Créer et ouvrir » crée la copie pour l'agent choisi et l'ouvre.

## Comment c'est construit (aucun second moteur)

- La liste réutilise celle du gestionnaire d'applications (`appRows`, ART-12) : catalogue des créations et invitations.
- La copie passe par la route existante `POST /pages/:token/duplicate`, déjà utilisée par « Créer une copie privée » dans « Partage et données ». Le serveur décide de l'accès.
- Un seul fichier modifié : `web/src/components/ArtifactStart.tsx`, avec ses textes en 7 langues.

## Tests exécutés

| Test | Résultat |
|---|---|
| `server/test/artifact-template-copy.test.ts`, données fictives : la copie de sa propre application vers un autre de ses agents contient le même code, une seule version, aucune valeur, aucun enregistrement, aucun commentaire et aucun accès ; la source garde tout ; un autre compte ne peut pas copier (404) ; on ne peut pas copier vers l'agent de quelqu'un d'autre (404) | 1/1 |
| Chromium sur un vrai serveur, 1280 et 390 px : la fenêtre « Nouvelle création » montre « À partir de mes applications », la phrase d'explication s'affiche, « Créer et ouvrir » crée la copie (ouverte dans le panneau sur ordinateur), et la copie a 0 enregistrement | réussi |
| `npm run typecheck`, `check:i18n`, `check:size`, tests web `app-manager`, `artifact-collaboration`, `artifact-workbench`, test serveur `artifact-collaboration` | réussis |

## Limites

- **Galerie publique** entre comptes qui ne se connaissent pas : non faite. Seules ses propres applications et celles partagées avec soi sont proposées. Publier une application pour tous demanderait une décision sur la modération et sur les données.
- **Titre de la copie** : « (copie) » est ajouté dans la langue du compte (« (copy) » en anglais), aussi pour « Créer une copie privée ».
- Au plus 100 créations et 100 invitations sont listées, comme dans le gestionnaire d'applications.
