# Balayage ligne par ligne : AUDIT-GDOC-DIGITAL-TWIN (guide public « bot + jumeau numérique »)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le guide d'origine n'a pas été rouvert : tout vient de `AUDIT-GDOC-DIGITAL-TWIN.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu une par une les **18 lignes** du tableau marquées PARTIEL (11) ou MANQUANT (7). Résultat : **2 FAIT, 15 PARTIEL, 1 MANQUE, 0 ÉCARTÉ**. J'ai aussi relu les 6 points de « Ce qui serait utile » : le n° 1 (garde-fou de clonage et étiquette IA), le n° 2 (compétence « jumeau numérique ») et le n° 6 (« connecteur d'abord ») sont faits ; les n° 3, 4 et 5 restent en partie (lignes 34, 4-5, 20).

En clair : le plus important est fait. Avant toute copie de voix ou de visage, Sklubot s'arrête maintenant sur une carte « C'est toi, ou la personne a donné son accord écrit ? », valable une seule fois, et les images et vidéos générées reçoivent l'étiquette « généré par IA ». Une compétence « Jumeau numérique » guide le bot pas à pas (accord, enregistrement, brief, 3 essais, bac des ratés, comparaison côte à côte, contrôle du son). Mais presque tout le reste est une **méthode que le bot suit**, pas une fonction de Sklubot : pas de connecteur dédié pour cloner ta voix ou créer un avatar parlant, pas de bac des ratés ni de comparaison dans l'appli, pas de contrôle automatique du son, et l'étiquette IA ne se pose pas sur un fichier audio.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| 4 | Brancher un service d'avatars vidéo | Connecteur Higgsfield (ton compte payant, vidéos, images, sons) (`server/src/catalog.ts:145-152`) ; connecteurs d'API génériques avec ta clé dans le coffre (`server/src/apiconnectors.ts`) ; navigateur du bot avec prise de main | Pas de connecteur dédié à un service d'avatar parlant (aucun nom trouvé dans `catalog.ts`) | oui | M |
| 5 | Cloner ta propre voix | Voix des bots par fournisseurs (`server/src/voice/providers.ts`) ; `voice/fish.ts:7` dit toujours « no voice is cloned here » ; la carte d'accord est prête si un connecteur le fait (`agent/consent.ts`) | Pas de création de clone de ta voix dans Sklubot | oui | M |
| 8 | Appli téléphone sur iPhone | Appli Android ; réglages iOS présents dans `mobile/app.config.ts:65` | Appli iPhone non publiée (voir Doutes) | oui | L |
| 19 | La boucle script → voix → avatar → retours → publication | Studio vidéo (`server/src/videostudio.ts`, `videoworkflows.ts`) ; compétence `server/skills-library/jumeau-numerique/SKILL.md` | Pas d'étape « avatar parlant » dans le studio | oui | M |
| 20 | Vérifier qu'un enregistrement est propre (une voix, pas d'écho) | La compétence donne les commandes ffmpeg (volume, saturation, silences, format) à lancer sur l'ordinateur du bot (`jumeau-numerique/SKILL.md` § 5) | Aucun contrôle automatique dans Sklubot ; pas de détection « plusieurs voix » ni « écho » | oui | M |
| 21 | Clone rapide : choisir 1 à 2 min du meilleur son | La compétence décrit l'enregistrement (§ 1) | Pas de carte pour choisir les extraits | peu | S |
| 23 | Nommer et tester une voix clonée | Essai de voix (`web/src/components/VoicePicker.tsx`) | Seulement pour les voix des fournisseurs, pas une voix clonée à toi | peu | S |
| 24 | Régler vitesse, stabilité, style | Réglages de voix des bots (`web/src/components/BotVoices.tsx`, `server/src/voice/botvoice.ts`) | Stabilité et style selon le fournisseur : non | peu | S |
| 26 | Vérifier « une seule prise, 1080p, 2 min » avant l'envoi | Envoi de gros fichiers (`server/src/uploadparts.ts`) ; la compétence propose `ffprobe` | Pas de vérification faite par Sklubot | peu | S |
| 29 | Savoir quels droits donner à la clé du fournisseur de voix | Coffre et relais des clés (`server/src/egress.ts`) | Pas d'aide « quels droits cocher » | peu | S |
| 33 | Un brief écrit et une comparaison côte à côte de deux essais | La compétence exige le brief (§ 2) et fabrique un fichier côte à côte avec ffmpeg (§ 4) | Pas de carte de comparaison côte à côte dans l'appli ou sur le téléphone | oui | M |
| 34 | Le bac des ratés (versions rejetées avec leur raison) | La compétence range les ratés dans `~/files/jumeau/rates/` avec `notes.md` ; versions de pages (`PageVersions.tsx`) | Rien dans l'appli pour garder les médias rejetés avec la raison | oui | S |
| 36 | Relire une vidéo : son, lèvres, fond | Relecture par un autre bot (`server/src/peerreview.ts`) ; la compétence cite « bouche décalée, mots coupés » | Pas de liste de contrôle « son / lèvres / fond » pour la relecture | peu | S |
| 38 | Une vidéo interne racontée par ton jumeau | Studio vidéo, explications voxel | Pas de narration par ton avatar | peu | M |
| 40 | Étiquette « généré par IA » posée d'office | Images et vidéos générées ou enregistrées par le bot étiquetées (`server/src/aimedia.ts`, `aivideo.ts`, `aiprovenance.ts`, test `server/test/media-open-gen.test.ts`) | Rien pour un fichier **audio** de synthèse (voix) ; `aiprovenance.ts` ne traite qu'images et vidéos | oui | S |
| 22 | Clone professionnel (entraînement de plusieurs heures) | Tâches de fond longues (`server/src/agent/bgtasks.ts`) | Rien de propre à ce cas (suivi de l'entraînement chez le fournisseur) | peu | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Aucun | Aucune ligne de cet audit ne correspond à une raison du § 4 ou du § 5 d'A-FAIRE. (Le connecteur Higgsfield est payant, mais c'est ton compte, choisi par toi : ce n'est pas un écart.) |

## 3. Fait

- 27 et 42 Pas de copie de voix ou de visage sans accord : carte unique « C'est toi, ou la personne a donné son accord écrit ? », jamais « toujours » → `server/src/agent/consent.ts` (`cloneConsent`, appelé dans `agent/authorize.ts:94`), tests `server/test/security-lot1.test.ts`, `server/test/media-open-gen.test.ts`
- « Utile » n° 2 Compétence « Jumeau numérique » → `server/skills-library/jumeau-numerique/SKILL.md`
- « Utile » n° 6 Connecteur d'abord, navigateur ensuite → `server/src/agent/nodguidance.ts` `CONNECTOR_FIRST` (dans `agent/prompt.ts`)

## 4. Doutes

- 8 : je n'ai pas vérifié l'état de publication sur l'App Store ; la configuration iOS existe (`mobile/app.config.ts`), A-FAIRE disait l'iPhone bloqué par un compte Apple.
- 4 : le connecteur Higgsfield sait peut-être faire des avatars parlants (je n'ai pas lancé ses outils) ; si oui, la carte d'accord s'appliquerait d'après le nom de l'action.
- La compétence `jumeau-numerique` affirme que « Sklubot asks this itself » pour le consentement : c'est vrai dans le code (`consent.ts`), mais la détection se fait sur le **nom** de l'action ; un outil au nom inattendu pourrait passer sans carte (le fichier le dit : « A heuristic »).
- Tests non relancés (consigne) : un « FAIT » veut dire « code et test trouvés », pas « test passé aujourd'hui ».
