# Design Studio : image IA (Nano Banana 3)

## Ce qui est branché

L'éditeur a un outil **Image IA** (barre d'outils de gauche). Il ouvre un écran : description de l'image, compagnon qui porte la
dépense, prix affiché. Un premier clic demande de **confirmer le prix** ; rien n'est envoyé avant. L'image reçue devient un calque
image de la page courante, marqué `provenance.source = "ai"` (avec la description en note), en une seule étape d'annulation.

Il n'y a **pas de nouveau moteur** : l'écran appelle la route payante existante `POST /api/design/image` (`server/src/design-routes.ts`),
donc les mêmes garde-fous que l'Atelier : compagnon possédé par le compte, prix accepté explicitement (`acceptUsd`), réservation de
budget, plafond d'images, clé du compte ou clé du serveur (`imageServiceFor`). `GET /api/design/image/status` donne le modèle et le prix.

## Activer Nano Banana 3 (opérateur du serveur)

Le fournisseur Higgsfield de `server/src/images.ts` (`higgsfield.ts`) est éteint tant que trois choses manquent :

- `IMAGE_PROVIDERS=higgsfield`
- `HF_KEY=<id>:<secret>` (ou `HIGGSFIELD_API_KEY_ID` / `HIGGSFIELD_API_KEY_SECRET`)
- `HIGGSFIELD_IMAGE_MODEL=nano_banana_3/text-to-image`

L'écran affiche « Nano Banana 3 » quand le modèle configuré est celui-là, sinon le nom du modèle. Sans service d'image configuré,
l'écran le dit et n'envoie rien.

## Preuves, et leurs limites

- **Validé avec un modèle réel (hors code SKLUBOT)** : une image `nano_banana_3` a été générée par le connecteur Higgsfield du
  propriétaire (1 image, 0,5 crédit, 1024×1024) : `proof/nano-banana-3-real-sample.png`. Cela prouve le modèle et la qualité du texte
  rendu, **pas** le fournisseur de SKLUBOT.
- **Testé hors ligne, navigateur réel** (`web/scripts/e2e-design-ai.mjs`, 11 contrôles, `proof/design-studio-ai-e2e-results.json`) : service non
  configuré, nom du modèle, prix, confirmation avant envoi, corps de la requête (compagnon, prix accepté exact, nonce), calque image
  `ai` avec description, refus (budget) sans ajout. Le **service d'image est simulé** dans ce test (pas de clé, pas de dépense), mais il répond avec la **vraie image Nano Banana 3** ci-dessus : le studio la reçoit, la garde carrée (972×972 dans 1080×1080), et la scène la peint réellement (plusieurs couleurs échantillonnées).
- **Non validé** : un appel réel du fournisseur Higgsfield de SKLUBOT avec une clé `id:secret` sur le serveur ; la route
  `/api/design/image` n'est couverte que par les tests existants de l'Atelier. Les compagnons n'ont pas d'outil « générer une image
  dans le studio » (ils gardent leurs outils d'image habituels).
