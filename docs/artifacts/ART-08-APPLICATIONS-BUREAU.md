# ART-08 — Installer une création comme application sur l'ordinateur

## Ce que voit l'utilisateur

- Dans le panneau d'une création ouvert depuis le chat (sous « Télécharger cette version »), dans l'Atelier au-dessus de l'aperçu, et dans **Créations › Créations en application** (appli bureau), pour une création dont il est propriétaire :
  - **dans l'appli bureau Sklubot** : « Installer comme application ». L'appli pose sa propre question (Installer / Annuler). Une fois installée, la création s'ouvre dans sa fenêtre. Les boutons deviennent alors « Ouvrir l'application » et « Désinstaller » ;
  - **dans un navigateur** : « Ouvrir comme application », qui ouvre la création seule dans un nouvel onglet (`/?app=<jeton>`).
- **Windows** : une icône est créée sur le bureau. Sa fenêtre a sa propre identité dans la barre des tâches.
- **Linux** : une entrée est ajoutée au menu des applications (`~/.local/share/applications/sklubot-app-<jeton>.desktop`).
- **macOS** : pas d'icône séparée. L'application s'ouvre depuis le menu **Sklubot › Applications**. Une vraie icône macOS demanderait un second paquet `.app`, signé et notarisé.
- Un double-clic sur l'icône ouvre **seulement** la fenêtre de l'application, pas la fenêtre principale de Sklubot.
- **Désinstaller** retire l'icône et l'entrée de menu. La création, ses versions et ses données restent dans Sklubot. Dans la question de désinstallation, le bouton par défaut est « Annuler ».

## Comment c'est construit (aucun second moteur)

| Pièce | Fichier |
|---|---|
| Lien `sklubot://app/<jeton>` (rien d'autre n'est lu, paramètres ignorés) | `companion/src/main/deep-link.js` |
| Logique pure : URL, titre, raccourcis Windows `.lnk` / Linux `.desktop`, liste bornée à 100 | `companion/src/main/installed-apps.js` |
| Liste des applications installées (fichier `sklubot.json`, 0600) | `companion/src/main/app-settings.js` |
| Fenêtres, questions natives, menu Applications, IPC réservé à la fenêtre principale | `companion/src/main/app-window.js` |
| Préchargement de la fenêtre d'application (aucun appel IPC) | `companion/src/preload/app-preload.js` |
| Page « mode application » du web (même `ArtifactFrame`, même `window.sklubot`) | `web/src/components/AppMode.tsx`, `web/src/main.tsx` |
| Bouton dans l'Atelier | `web/src/components/InstallAppButton.tsx`, `AtelierPreview.tsx` |

Règles de sécurité :

- **Contenu de la fenêtre d'application** : la fenêtre charge la page du serveur de l'utilisateur, dans la même partition connectée et avec le même verrou d'origine que la fenêtre principale.
- **Contrôle du serveur** : c'est toujours le serveur qui décide de l'accès (`GET /pages/:token/versions`, réservé au propriétaire).
- **Ce que contiennent le lien et l'icône** : uniquement le jeton public de la page. Ni session, ni serveur, ni secret.
- **Ce que reçoit la page web** : uniquement l'identifiant et le titre. Jamais un chemin de fichier.
- **Décision d'installer ou de désinstaller** : prise dans une question native de l'appli bureau. Elle s'ouvre devant la fenêtre, même si la page la demande pendant son chargement.
- **Mises à jour** : la fenêtre affiche toujours la dernière version enregistrée sur le serveur. Une modification faite depuis le chat ou l'Atelier apparaît donc à l'ouverture suivante, et les données restent sur le serveur.

## Tests exécutés

| Test | Résultat |
|---|---|
| `companion/test/unit/installed-apps.test.js` : liens, titres, raccourcis Windows et Linux (injection dans `Exec` refusée), liste persistante et bornée | ✅ |
| `companion` : `npm test` (179 tests) et `npm run typecheck` | ✅ |
| `companion/test/e2e/apps.e2e.test.js`, vrai Electron sous Xvfb (Linux, mode dev) : le lien ouvre seulement la fenêtre de l'application, avec un pont minimal et sans Node | ✅ |
| Même test : un second lien est transmis à l'appli déjà lancée | ✅ |
| Même test : un lien malformé n'ouvre rien | ✅ |
| Même test : installation avec la vraie question native (Entrée = Installer), fichier `.desktop` écrit, application listée et ouverte | ✅ |
| Même test : à la désinstallation, Entrée = Annuler | ✅ |
| Tests e2e existants de la fenêtre (`desktop.e2e`, `autolink.e2e`) | ✅ Inchangés |
| Navigateur (Chromium) sur un vrai serveur avec données fictives : le propriétaire voit l'application et `window.sklubot` | ✅ |
| Même essai : un autre compte reçoit « pas disponible » | ✅ |
| Même essai : une personne non connectée est invitée à se connecter | ✅ |
| Même essai : 390 et 1440 px | ✅ |
| Web : typecheck, i18n (7 langues), taille des fichiers, bundle de production, 49 tests Atelier / Artifacts / bureau / accessibilité | ✅ |

## Limites restantes (non qualifiées ici)

- **Non essayés** : Windows (raccourci `.lnk`, identité de barre des tâches) et macOS. Le code Windows suit l'API Electron `shell.writeShortcutLink`, mais doit être essayé sur une vraie machine Windows.
- **Pas de paquet installable** : l'appli de bureau n'a pas été empaquetée ici (`dist:*`).
- **Hors connexion** : l'application installée a besoin du serveur, comme Sklubot. Le mode hors connexion fait partie d'ART-13.
- **Personnes invitées** : depuis [ART-12](ART-12-GESTIONNAIRE-APPLICATIONS.md), une personne invitée peut aussi ouvrir et installer une création partagée avec elle. Le gestionnaire « Créations en application » est décrit au même endroit.
