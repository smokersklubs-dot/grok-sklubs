# Balayage ligne par ligne : AUDIT-OPEN-GENERATIVE-AI (Anil-matcha/Open-Generative-AI)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code d'Open Generative AI n'a pas été ouvert : tout vient de `AUDIT-OPEN-GENERATIVE-AI.md` et du code de Sklubot.

**Résumé.** J'ai relu une par une les **32 lignes** du tableau marquées PARTIEL (13 dans l'audit, 14 en comptant « Solde affiché ») ou MANQUANT (18, dont « Body Swap avec consentement » et deux lignes « seulement via Higgsfield »). Résultat : **11 FAIT, 15 PARTIEL, 6 MANQUE, 0 ÉCARTÉ**. La « faille » notée dans une ligne DIFFÉRENT (réservation à 0 $ quand le prix vidéo est inconnu) est aussi corrigée. Les 7 écarts du § 3 et les 16 points du § 5 « À faire » sont couverts par ces lignes ; deux points du § 5 restent ouverts en entier : n° 5 (étiquette IA forcée dans un montage) et n° 12 (panneau « Générer un clip »).

En clair : tout ce qui touchait à l'argent et à la sécurité est fait. Prix montré avant chaque création payante, réservation avant l'appel, « rien n'a été facturé » en cas d'échec, accord pour les images payantes, étiquette « généré par IA » sur les médias récupérés, consentement élargi (recast, échange de corps, transfert de mouvement, doublage), clés vidéo et image par compte, et vidéo **gratuite** sur ta carte graphique avec Wan2GP. Il reste surtout du confort de création : un écran « Générer » dans le Studio, la reprise d'une vidéo payante après un redémarrage, l'étiquette IA imposée dans un montage, le logo, la musique, l'agrandissement d'image et les temps forts d'une longue vidéo.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Vidéo : choix du modèle (PARTIEL) | Choisir le modèle à chaque vidéo | Paramètre `engine` : auto / gratuit sur ta carte graphique / payant (`agent/tools-media.ts:43`) ; fournisseur par variable `VIDEO_PROVIDER` (`video.ts:39`) | Pas de choix d'un fournisseur ou d'un modèle précis par vidéo, ni dans l'interface | peu | M |
| Vidéo : réglages selon le modèle (PARTIEL) | Durée, format, résolution, qualité, son | Durée, format, résolution 480p/720p/1080p pour xAI (`videorefs.ts`), mots caméra (`camerawords.ts`) | Pas de qualité, de graine, de « à éviter » (négatif) ni de son natif | peu | S |
| Vidéo : plusieurs références (PARTIEL) | Donner plusieurs images, vidéos, sons de modèle | Jusqu'à 14 images de référence (xAI), test `media-edit.test.ts` (`videorefs.ts`, `tools-media.ts:208`) | Pas de vidéo ni de son de référence ; pas d'image de fin | peu | M |
| Vidéo : prolonger (MANQUE) | Rallonger une vidéo déjà faite | Rien (grep `extend` vide dans `video.ts`) | Tout | peu | M |
| Vidéo : reprendre après un redémarrage (PARTIEL) | Ne pas perdre une vidéo payée si le serveur redémarre | Wan2GP : numéro de travail gardé et repris (`mediajobs.ts`, test `media-open-gen.test.ts:294`) | xAI et Gemini (payants) : le numéro n'est pas gardé (`mediaJobs.start` écrit toujours `'wan2gp'`) ; une vidéo payée peut encore être perdue | oui | M |
| Vidéo : ajouter son logo (MANQUE) | Mettre son logo sur la vidéo en un geste | Le Studio peut superposer une image (`studioclips.ts`) | Pas de réglage simple « mon logo dans le coin » | oui | S |
| Vidéo : sous-titres IA (PARTIEL) | Transcrire une vidéo et la sous-titrer | Écran sous-titres (`StudioSubtitles.tsx`), compétence `sous-titres`, outil `transcribe` pour une **adresse** de vidéo (`agent/tools.ts:641`) | Pas de transcription automatique d'une vidéo **importée** dans le Studio | oui | M |
| Vidéo : temps forts (AI Clipping) (MANQUE) | Tirer les meilleurs passages d'une longue vidéo | Briques séparées : `transcribe`, ffmpeg sur l'ordinateur du bot | Aucun outil ni procédure « trouve les temps forts et découpe » | oui | M |
| Vidéo : transfert de mouvement (PARTIEL) | Copier le mouvement d'une vidéo filmée | Seulement par l'appli Higgsfield (connecteur, payant), avec carte de consentement (`consent.ts:19`) | Pas de chemin natif | peu | L |
| Vidéo : pub à partir de photos produit (PARTIEL) | Faire une pub à partir de photos | Higgsfield `ads_studio_*` par connecteur ; Studio pour le montage | Pas de modèle natif | peu | M |
| Lip sync : portrait + son (PARTIEL) | Faire parler une photo | Par connecteur Higgsfield ou Fish Audio, avec consentement | Pas de chemin natif | peu | M |
| Lip sync : vidéo + son (PARTIEL) | Caler les lèvres d'une vidéo sur un son | idem | idem | peu | M |
| Image : modèle, format, qualité (PARTIEL) | Choisir la forme et la qualité d'une image | `engine` (gratuit / payant), modèle de l'admin ou du compte (`images.ts`, `mediakeys.ts`) | `image_generate` n'a ni format (carré, portrait…) ni qualité (`tools-media.ts:155-156`) | oui | S |
| Image : agrandissement (PARTIEL) | Rendre une image plus grande et nette | Seulement par l'appli Higgsfield (`upscale_image`) | Pas de chemin natif (grep `upscale` vide dans `server/src`) | peu | M |
| Image : dessiner un masque (PARTIEL) | Entourer la zone à changer sur l'image | `image_edit` accepte un fichier masque PNG (OpenAI) (`tools-imageedit.ts`) | Pas d'écran pour dessiner le masque : il faut un fichier déjà fait | peu | L |
| Image : moteur local (sd.cpp) (PARTIEL) | Images gratuites sur ton ordinateur | Images gratuites par Wan2GP sur ta carte graphique (`wan2gp.ts`, `image_generate` « free_gpu ») | Rien sans carte graphique (sd.cpp tourne aussi sur processeur) | peu | L |
| Étiquette IA imposée dans un montage (PARTIEL) | Un montage avec un clip généré doit dire « généré par IA » | Case `aiLabel` au choix (`videostudio.ts:198`, `studiomp4.ts:144`) | Rien ne l'impose quand un clip vient de `video_generate` : le bot ou toi peut l'oublier (point 5 de l'audit, toujours ouvert) | oui | S |
| Galerie : réutiliser des fichiers envoyés (PARTIEL) | Choisir une image déjà envoyée pour la réutiliser | Bibliothèque du bot, chemins dans `reference_image` | Pas de sélecteur visuel dans un écran « générer » (dépend de la ligne suivante) | oui | S |
| Interface : écran « Générer » (MANQUE) | Un panneau prompt + réglages + prix + résultat | Tout passe par le chat ou le montage (aucun appel de création dans `web/src`) | Tout (point 12 de l'audit) | oui | M |
| Image : calques (MANQUE) | Séparer une image en calques | Rien | Tout | peu | L |
| Son : musique générée (MANQUE) | Créer une musique de fond | Voix off locale (Piper, Kokoro) ; effets par connecteur Fish Audio | Pas de musique générée | oui | M |

## 2. Écarté exprès

| Item | Raison |
|---|---|
| (aucune ligne PARTIEL / MANQUANT écartée) | Les exclusions sont déjà dans l'audit (suppression de filigrane, modèles « spicy », échanges sans consentement, Midjourney et modèles sans API officielle, annuaire d'apps, MuAPI) et dans A-FAIRE § 4 (« Services payants ou tiers »). |

## 3. Fait

- Vidéo gratuite Wan2GP → `server/src/wan2gp.ts`, `wan2gptarget.ts`, `mediajobs.ts`, `companion/src/main/capabilities/gpu.js` ; tests `server/test/media-open-gen.test.ts` (B1), `companion/test/unit/gpu.test.js`.
- Body Swap / Recast avec consentement → `server/src/agent/consent.ts:19` (`recast`, `body_swap`, `motion_control`, `objects_swap`, `replace_character`…) ; test `media-open-gen.test.ts:215,226`.
- Mots caméra → `server/src/camerawords.ts`, paramètres de `video_generate` ; test `media-open-gen.test.ts:341`.
- Retouche d'image avec images d'entrée → `server/src/imageedit.ts`, `agent/tools-imageedit.ts` ; test `media-edit.test.ts`.
- Étiquette IA sur `media_save` → `server/src/aiprovenance.ts` ; test `media-open-gen.test.ts:192`.
- Solde / dépense → budget et dépense de Sklubot (`thirdparty.ts`, `credits.ts`) ; le solde du fournisseur n'existe pas pour xAI / Gemini.
- Prix avant chaque création payante, réservation jamais à 0 $ → `server/src/mediacost.ts`, `agent/tools-media.ts` ; test `media-open-gen.test.ts:129`.
- Accord et réservation pour les images payantes → `agent/tools-media.ts:155-166` ; test `media-open-gen.test.ts:164`.
- « Rien n'a été facturé » après un échec → `mediacost.ts:91-97` ; test `media-open-gen.test.ts:341`.
- Clé vidéo / image par compte (et offre « byok » en hébergé) → `server/src/mediakeys.ts`, `mediaroutes.ts`, `web/src/components/MediaKeys.tsx` ; tests `media-open-gen.test.ts:240,354`.
- Bascule texte → vidéo / image → vidéo selon l'entrée → `video.ts` (image facultative), `reference_image`.

## 4. Doutes

- Les tests n'ont pas été lancés ; COUVERTURE dit « vrai Wan2GP à essayer » et « compte réel à essayer » pour les clés : rien n'a tourné avec un vrai fournisseur.
- « Solde affiché » compté fait : la ligne de l'audit disait elle-même « non applicable » pour xAI et Gemini.
- Les lignes « seulement via Higgsfield » (transfert de mouvement, agrandissement) sont comptées PARTIEL : la fonction existe pour qui a l'appli Higgsfield (payante), pas dans Sklubot.
- Je n'ai pas regardé les écrans (aucune capture) : l'absence d'écran « Générer » vient d'un grep dans `web/src`.
