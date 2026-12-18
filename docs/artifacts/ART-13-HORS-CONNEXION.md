# ART-13 — Mode hors connexion d'une application ouverte dans Sklubot

Branche `claude/art13-offline`. État au 16 décembre 2026.

## Ce que voit l'utilisateur

Une création est ouverte, dans sa fenêtre d'application ou dans l'aperçu de l'Atelier, et la connexion coupe :

- **Lire** : l'approbation est demandée comme d'habitude. La dernière copie des données gardée sur cet appareil s'affiche avec la mention « Hors connexion : dernière copie de ces données sur cet appareil. ». Les modifications en attente y sont déjà appliquées. L'application reçoit `offline: true`.
- **Écrire** : l'approbation est demandée comme d'habitude. La modification est gardée et l'application reçoit la réponse que le serveur donnera si rien d'autre ne change (`queued: true`). Une ligne indique « Hors connexion : modifications en attente, envoyées au retour du réseau (n) ».
- **Retour du réseau** : les modifications partent dans l'ordre. Elles partent aussi à la réouverture de l'application si la fenêtre a été fermée entre-temps. L'application reçoit `onChange` (ART-13) pour se recharger.
- **Modification concurrente** : chaque écriture porte la révision sur laquelle elle s'appuie. Si quelqu'un a changé la même donnée entre-temps, le serveur refuse (409). La modification en attente n'est alors pas envoyée, et la personne voit « Modifications non envoyées : la donnée a changé entre-temps ou a été refusée. Recharge et refais-les ». **Rien n'est écrasé.**

## Comment c'est construit (aucun second moteur)

| Pièce | Fichier |
|---|---|
| Copies, file d'attente, réponses provisoires, envoi au retour, oubli à la déconnexion | `web/src/lib/artifactOffline.ts` (fonctions pures, stockage injecté) |
| Branchement : réponse « serveur injoignable » (code 0) → copie ou file d'attente, envoi au retour du réseau | `web/src/components/ArtifactFrame.tsx` |
| Oubli de toutes les copies et files d'attente à la déconnexion | `web/src/store.ts` (`logout`) |
| Consigne au modèle (`offline`, `queued`, indication « hors connexion ») | `server/src/artifacts/sdk.ts` |
| Messages en 7 langues | `web/src/components/artifactSharingText.ts` |

Règles :

- Rien ne change en ligne : la même approbation, les mêmes routes, les mêmes contrôles côté serveur.
- **Ce qui est gardé sur l'appareil** : seulement des réponses à des lectures que la personne a approuvées, dans le stockage du navigateur pour l'origine de Sklubot, séparées par compte. Au plus 512 Ko par réponse.
- **File d'attente** : 200 modifications au plus, 1 Mo au plus. Quand elle est pleine, la modification est refusée et la personne le voit. Rien n'est perdu sans prévenir.
- **Stockage bloqué** (navigation privée, par exemple) : le mode hors connexion ne s'applique pas et rien ne plante.
- **Invités** : le mode hors connexion ne s'applique pas ; ils restent en ligne seulement.
- **Une recherche, un filtre ou une page suivante** hors connexion : la copie est montrée telle qu'elle a été chargée, sans les modifications en attente.

## Tests exécutés

| Test | Résultat |
|---|---|
| `web/scripts/artifact-offline.test.mjs` : copie par compte et indépendante de la version du code ; modifications en attente appliquées à la liste, à l'entrée et à la valeur ; réponses provisoires ; envoi dans l'ordre avec conflit (409), refus (404) et arrêt si injoignable ; file pleine refusée ; déconnexion qui n'efface que ces clés ; stockage bloqué | 6/6 |
| Chromium sur un vrai serveur, 1100 et 390 px, données fictives. Lecture en ligne, réseau coupé, ajout d'un devis et modification de `q1`. Pendant ce temps, un autre appareil modifie `q1`. Relecture hors connexion, puis retour du réseau. | La relecture hors connexion montre la copie avec les 2 modifications et la mention. Au retour du réseau : le nouveau devis arrive avec le même identifiant ; `q1` garde la valeur de l'autre appareil (999), sans écrasement ; le conflit est signalé (1) ; l'application reçoit `onChange`. Aucune erreur de page. |
| Chromium : ajout hors connexion, fenêtre fermée, réseau rétabli, réouverture | Rien sur le serveur pendant la fermeture. Le devis arrive à la réouverture. La file d'attente est vidée. 3 essais sur 3. |
| `npm run typecheck`, `check:size`, `check:i18n`, tests web Artifacts, tests serveur `art*.test.ts` (49) | réussis |

Un tout premier essai de fermeture et réouverture, fait avant d'ajouter les mesures intermédiaires, a montré le devis déjà présent sur le serveur avant la réouverture. Ce résultat ne s'est pas reproduit en 3 essais mesurés. Même s'il se produisait, un second envoi du même ajout serait refusé (même identifiant, 409) : il ne créerait pas de doublon.

## Limites

- **Ouvrir une application sans réseau** : seul le cadre de Sklubot s'ouvre hors connexion (`sw.js`), pas le contenu de l'application (`/p/…`). Un prototype du 17 décembre l'a confirmé dans Chromium. Le cadre isolé de l'application (attribut `sandbox`, sans `allow-same-origin`) n'est pas pris en charge par le service worker, qui ne garde donc rien. Le contourner demanderait de retirer cet attribut hors connexion : le propriétaire a décidé de **garder la protection**. Pour un usage entièrement hors ligne, il reste l'export autonome (ART-14).
- **Demandes au bot** (`ask`, `connect`) et **capacités de l'appareil** : non disponibles hors connexion.
- **Appareils réels** : non qualifié sur un vrai téléphone ou ordinateur qui perd le réseau. La coupure est simulée par Chromium.
- **Appli mobile native** : non couverte (elle a son propre code).
