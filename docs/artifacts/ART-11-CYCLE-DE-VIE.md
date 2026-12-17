# ART-11 — Cycle de vie d'une application

Ce lot vérifie le cycle de vie avec le moteur existant, sans nouveau mécanisme : versions des pages (`pagestore`), routes `versions` / `restore` / `collaboration`, fenêtre d'application (`AppMode.tsx`, ART-08) et stockage des données (ART-10).
Une seule modification de code : une consigne ajoutée au modèle pour qu'une mise à jour garde lisibles les données déjà enregistrées.
État au 16 décembre 2026, branche `claude/art11-lifecycle`.

## Exigences

| Exigence | Statut | Preuve ou manque |
|---|---|---|
| Mise à jour des applications installées | prouvé par test automatique et dans Chromium ; **non qualifié sur appareil réel** | Le lien installé (`sklubot://app/<jeton>`, `/?app=<jeton>`) garde le même jeton après une mise à jour et une restauration. La fenêtre du propriétaire et celle d'un invité chargent la nouvelle version (`artifact-lifecycle.test.ts`). Dans Chromium, une fenêtre `/?app=` ouverte sur la version 2 est passée seule à la version restaurée, en 55 ms et sans rechargement. La fenêtre Electron charge la même adresse (ART-08), mais elle n'a pas été relancée pour ce lot. |
| Historique des versions | prouvé par test automatique | Chaque mise à jour et chaque restauration créent une version. Les 3 versions restent listées. |
| Retour arrière | prouvé par test automatique | La version 1 restaurée redevient exactement le code exporté. Une restauration qui part d'une version périmée est refusée (409) au lieu d'écraser une version plus récente. |
| Conservation des données | prouvé par test automatique | Les données personnelles et partagées sont intactes après la mise à jour et après la restauration. La désinstallation sur l'ordinateur ne retire que l'icône (ART-08). Sauvegarde et restauration en fichier : PR #299. |
| Nouvelle validation des permissions lors des changements sensibles | **par conception** | Aucune permission n'est mémorisée pour une application. Chaque lecture ou écriture de données, chaque demande au bot (`ask`, `connect`) et chaque capacité de l'appareil (ART-09) attendent l'accord de la personne, à chaque appel (`ArtifactFrame.tsx`, testé par `artifact-sdk-browser.test.ts`). Une nouvelle version ne peut donc hériter d'aucune autorisation. Il n'existe pas d'autorisation « faire confiance à cette application » : l'ajouter demanderait de décider quand la redemander. |
| Migrations de données | **partiel** | Les données sont du JSON défini par l'application. Elles ne sont jamais modifiées par une mise à jour ou une restauration. Il n'y a pas de migration automatique. Nouveau : le modèle reçoit la consigne de garder les noms de collections et de champs, de donner une valeur par défaut aux nouveaux champs, de convertir une ancienne entrée à la lecture, et de ne jamais supprimer ou renommer des données sans le dire (`artifactGuidance`, `server/src/artifacts/sdk.ts`). Cette consigne n'a pas été évaluée avec un vrai modèle. |
| Révocation des applications et de leurs accès | prouvé par test automatique pour un invité | Après révocation, la fenêtre installée de l'invité ne charge plus rien : 404 sur `collaboration`, `versions`, enregistrements et données partagées, et liste d'invitations vide. La fenêtre et les données du propriétaire ne changent pas. Quand le propriétaire supprime l'application, tout disparaît : ses routes répondent 404 et la base ne garde aucun enregistrement, aucune valeur ni aucun accès pour elle. |

## Tests exécutés

| Commande ou essai | Résultat |
|---|---|
| `cd server && npx tsx --test test/artifact-lifecycle.test.ts` | 2/2 réussis |
| Même test, consigne retirée de `sdk.ts` | 1 échec, comme attendu |
| Chromium sur un vrai serveur, données fictives : mise à jour par l'outil `artifact_update`, ouverture de `/?app=<jeton>`, puis restauration de la version 1 par la route du propriétaire | Ouverte sur « Devis v2 (fictif) ». Passée à « Devis packaging (fictif) » en 55 ms sans rechargement. Aucune erreur de page. |
| Tests serveur Artifacts (`artifact*.test.ts`) et `npm run typecheck` | réussis |

## Limites

- **Appareils réels** : la fenêtre Electron installée n'a pas été relancée sous Windows, macOS ou Linux pour ce lot.
- **Consigne de migration** : elle guide le modèle, mais rien ne vérifie qu'une nouvelle version lit bien les anciennes données. Un test de l'application elle-même reste à la charge de celui qui la modifie.
