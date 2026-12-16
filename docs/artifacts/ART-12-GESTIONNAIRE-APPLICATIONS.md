# ART-12 — Gestionnaire d'applications (et ART-14 : applications partagées)

Suite d'[ART-08](ART-08-APPLICATIONS-BUREAU.md). Branche `claude/art12-app-manager`, construite sur `claude/art08-desktop-apps` (PR #276, pas encore fusionnée).

## Ce que voit l'utilisateur

### Dans Créations : « Créations en application »

Une section repliable, juste sous « Partagés avec moi », comme cette dernière. Elle ne charge rien tant qu'elle reste fermée. Elle propose trois onglets, avec le nombre d'éléments de chacun :

| Onglet | Contenu | Actions |
|---|---|---|
| **Créées** | Les créations de la personne qui peuvent s'ouvrir seules (artifacts). | Ouvrir, Ouvrir dans l'Atelier, Installer / Désinstaller (appli bureau) |
| **Partagées avec moi** | Les créations auxquelles quelqu'un l'a invitée, avec son rôle (Lecteur, Commentateur…). | Ouvrir, Installer / Désinstaller (appli bureau) |
| **Sur cet ordinateur** | Seulement dans l'appli bureau : les applications installées, y compris celles dont la création n'est plus listée (accès retiré, création supprimée), pour pouvoir les désinstaller. | Ouvrir, Désinstaller |

- **Ouvrir** ouvre `/?app=<jeton>` dans un nouvel onglet. Dans l'appli bureau, une application déjà installée s'ouvre dans sa propre fenêtre.
- **Installer / Désinstaller** passe par la question native de l'appli bureau (ART-08). La création et ses données restent dans Sklubot.
- **Ouvrir dans l'Atelier** n'existe que pour les créations de la personne. Il fait la même chose qu'une carte de Créations.
- Le nom « Créations en application » évite toute confusion avec la destination **Applications**, qui regroupe les services connectés.

### Applications partagées (partie d'ART-14)

- Une personne invitée sur une création (rôles `artifact_grants`) peut l'ouvrir seule par `/?app=<jeton>`. Elle a le même aperçu invité que dans « Partagés avec moi » : un lien signé, valable pour cette version, sans demande au bot ni connecteur.
- Dans la fenêtre « Partagés avec moi », la personne invitée a maintenant le bouton « Ouvrir comme application ». Dans l'appli bureau, ce bouton devient « Installer comme application ».
- **Retirer l'accès** : le serveur refuse alors l'ouverture. À l'ouverture suivante, la personne voit le message existant « Cette application n'est pas disponible avec ce compte ». L'ancien lien d'aperçu ne marche plus (404), car chaque fichier est contrôlé contre l'invitation en cours. La création disparaît aussi de « Partagées avec moi ». Un raccourci déjà installé reste dans « Sur cet ordinateur », où il peut être désinstallé.

## Comment c'est construit (aucun nouveau moteur, aucune modification serveur)

| Pièce | Fichier |
|---|---|
| Fusion des trois sources, onglets, adresse `/?app=` (logique pure) | `web/src/lib/appManager.ts` |
| Section « Créations en application » ; `openWorkshop` (ouverture dans l'Atelier, maintenant partagée avec les cartes de Créations) | `web/src/components/AppManager.tsx`, `CreationsView.tsx` |
| Mode application : d'abord la route du propriétaire, puis l'invitation après un refus 403 ou 404 | `web/src/components/AppMode.tsx` |
| Bouton d'installation pour la personne invitée | `web/src/components/ArtifactCollaboration.tsx` (`SharingDialog`), `InstallAppButton.tsx` |
| Textes en 7 langues (`appManager.*`) | `web/src/i18n/*.ts` |

Sources de données, toutes existantes :

- **Créées** : `GET /creations?catalogue=1&kind=artifact` (les lignes avec un jeton d'atelier) ;
- **Partagées** : `GET /artifact-invitations` ;
- **Mode application d'une personne invitée** : `GET /pages/:token/collaboration` ;
- **Installées** : `window.sklubotDesktop.apps.list()`.

Les contrôles d'accès restent ceux du serveur : `access()` dans `server/src/artifactdata.ts`, et `verifiedPreview()` pour chaque fichier de l'aperçu invité. Le web n'accepte qu'un aperçu invité signé pour ce jeton et cette version (`guestPreview`). L'aperçu invité tourne avec `ArtifactFrame guest`, sans demande au bot ni connecteur.

## Tests exécutés (16 décembre 2026)

| Test | Résultat |
|---|---|
| `web/scripts/app-manager.test.mjs` (nouveau) : fusion sans doublon, jetons invalides ignorés, onglet « installées », rien d'installé hors appli bureau, lien `/?app=`, repli invité d'AppMode | ✅ 4/4 |
| Web : `npm run typecheck` (serveur et web) | ✅ |
| Web : `npm run check:i18n` | ✅ 20/20 |
| Web : `npm run check:size` | ✅ 2/2 |
| Web : `npx vite build` puis `npm run check:bundle` | ✅ |
| Web : `npm test` (suite complète) | ✅ 771 tests : 769 réussis, 0 échec, 2 ignorés (dist absent du contrôle des chemins, Docker absent) |
| Chromium (Playwright) sur un vrai serveur local, données fictives (Alice propriétaire, Bob membre de l'espace) : 20 vérifications, dont les suivantes. | ✅ 20/20 |
| — Bob sans invitation : « pas disponible ». | ✅ |
| — Invitation en Lecteur : `/?app=` affiche la création, par un aperçu `g.` signé. | ✅ |
| — Le gestionnaire de Bob liste la création partagée avec le rôle Lecteur, sans action Atelier. | ✅ |
| — La fenêtre « Partagés avec moi » propose « Ouvrir comme application ». | ✅ |
| — Le gestionnaire d'Alice liste ses 2 créations. « Ouvrir dans l'Atelier » ouvre bien l'Atelier. | ✅ |
| — Le mode application d'Alice garde l'aperçu du propriétaire. | ✅ |
| — Après le retrait de l'accès, l'ancien lien d'aperçu répond 404 et `/?app=` affiche « pas disponible ». | ✅ |
| — Après le retrait de l'accès, la création n'est plus listée chez Bob. | ✅ |
| — À 390 px, pas de défilement horizontal. | ✅ |
| Chromium avec un pont bureau **simulé** (même forme que `web-preload.js`) : 7 vérifications. Elles couvrent l'onglet « Sur cet ordinateur », l'appel `install` avec le jeton et le titre, le raccourci orphelin listé, « Ouvrir » qui passe par `open()` et « Désinstaller » qui retire la ligne. | ✅ 7/7 |

Le serveur n'a pas été modifié : la suite d'isolation serveur n'a pas besoin d'être relancée pour ce lot. L'appli bureau (`companion/`) n'a pas été modifiée non plus. Son installation pour une personne invitée réutilise l'IPC d'ART-08, qui ne fait que créer le raccourci vers `/?app=<jeton>`.

## Limites

- **Appli bureau réelle** : le gestionnaire n'a été essayé dans l'appli qu'avec un pont simulé. Il ne l'a pas été dans la vraie appli Electron, ni sous Windows ou macOS (voir les limites d'ART-08).
- **Créations liées** : un artifact rattaché à une création classique (catalogue « alias ») n'a pas de jeton d'atelier dans le catalogue. Il n'apparaît donc pas dans « Créées » ; il reste ouvrable depuis l'Atelier.
- **Liste plafonnée à 100** créations et 100 invitations, sans pagination dans cette section. La recherche reste disponible dans le catalogue et dans « Partagés avec moi ».
- **Session déjà ouverte** : une fenêtre d'application déjà ouverte au moment du retrait garde la page déjà chargée. Les fichiers suivants et la réouverture sont refusés.
- **Rôles invités en mode application** : tous les rôles ont l'aperçu en lecture. Les commentaires, propositions et données restent dans la fenêtre « Partagés avec moi ».
- **Non couverts ici** : galerie publique et applications autonomes, hors ligne, collaboration en temps réel (ART-13 et reste d'ART-14).
