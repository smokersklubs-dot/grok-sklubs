# Combineur médias (images et vidéos)

Le combineur fait passer chaque image et chaque vidéo par **le service le moins cher qui marche**, avec un **secours
automatique** : si un service échoue proprement (refus, panne, modèle qui n'accepte pas la demande), Sklubot essaie le
suivant, sans que le client ait rien à faire. Chaque appel est **payé sur le compte du client** qui l'a demandé, au
**prix réel** annoncé par le service.

Étude de prix : document « Abonnements Sklubot » (parties 4 bis et 4 ter, 7 décembre 2026).

## Ordre par défaut

| Média | Ordre | Remarque |
|---|---|---|
| Vidéo | kie.ai → OpenRouter → xAI → Gemini | `VIDEO_PROVIDERS` change l'ordre ; `VIDEO_PROVIDER` en garde un seul |
| Image | kie.ai → OpenRouter → service compatible OpenAI (`IMAGE_API_KEY`, OpenAI, xAI) | `IMAGE_PROVIDERS` change l'ordre (`api` = le service compatible OpenAI) |

Les clés **du client** (Réglages → Clés → Création) passent toujours avant celles du serveur.

**Un service ne s'allume que si sa clé et son modèle sont posés** (`KIE_API_KEY` + `KIE_VIDEO_MODEL`, etc.) : poser
une clé seule ne fait jamais dépenser sur un nouveau service.

## Réglages (Coolify ou `.env`)

| Variable | Rôle |
|---|---|
| `KIE_API_KEY` | clé kie.ai |
| `KIE_VIDEO_MODEL`, `KIE_IMAGE_MODEL` | identifiant du modèle tel qu'écrit sur docs.kie.ai (ex. `bytedance/seedance-1.5-pro`) |
| `KIE_USD_PER_CREDIT` | prix d'un crédit kie.ai (0,005 $ par défaut, d'après kie.ai/pricing) |
| `OPENROUTER_MEDIA_API_KEY` | clé OpenRouter pour les médias (sinon `OPENROUTER_API_KEY`) |
| `OPENROUTER_VIDEO_MODEL`, `OPENROUTER_IMAGE_MODEL` | identifiant OpenRouter (ex. `google/veo-3.1`, `bytedance-seed/seedream-4.5`) |
| `VIDEO_PROVIDERS`, `IMAGE_PROVIDERS` | ordre d'essai, séparé par des virgules |

Les classements changent souvent : on change de modèle en changeant la variable, sans toucher au code.

## Argent

- Avant l'appel, Sklubot **réserve un plafond** sur le budget du client (kie.ai 0,15 $/s de vidéo, OpenRouter 0,60 $/s,
  image 0,25 $ ; réglables : `VIDEO_USD_PER_SECOND_KIE`, `VIDEO_USD_PER_SECOND_OPENROUTER`, `IMAGE_CEILING_USD`).
  Un budget atteint arrête donc l'appel **avant** que le service soit payé.
- Après l'appel, c'est le **prix réel** qui est compté : `creditsConsumed × KIE_USD_PER_CREDIT` pour kie.ai,
  `usage.cost` pour OpenRouter. Le reste de la réservation est libéré.
- Un service qui échoue proprement ne coûte rien et on passe au suivant. Un appel dont on ne sait pas s'il a abouti
  (coupure, délai dépassé) n'est **jamais** relancé ailleurs : il reste compté et une carte le signale (comme avant).

## Limites connues

- **kie.ai** ne prend les images de départ que par adresse web : une vidéo « à partir d'une image » saute kie.ai et
  part chez le service suivant. kie.ai efface ses fichiers après 14 jours : Sklubot les copie tout de suite dans la
  bibliothèque du bot. Chaque modèle kie.ai a ses propres champs : Sklubot n'envoie que les champs communs (texte,
  format, résolution, durée, son).
- **Retouche d'image** : reste sur le service compatible OpenAI (OpenAI ou xAI), seul à savoir retoucher.
- Sources suivies : docs.kie.ai (createTask, recordInfo), openrouter.ai/docs (images, vidéos). Liens précis dans
  `server/src/kie.ts`, `server/src/video.ts`, `server/src/images.ts`.
