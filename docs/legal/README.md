# Textes juridiques — brouillons pour relecture

> **Brouillons — à faire relire par un juriste avant publication.** Seule la politique de confidentialité est branchée
> dans l'application (mode hébergé, `/confidentialite` et `/privacy`, avec le bandeau « Brouillon ») ; les autres textes
> ne le sont pas.

| Fichier | Contenu |
|---|---|
| [CGU.md](CGU.md) | Conditions générales d'utilisation |
| [CGV.md](CGV.md) | Conditions générales de vente (abonnement, Paddle revendeur, résiliation, rétractation, remboursement) |
| [POLITIQUE-CONFIDENTIALITE.md](POLITIQUE-CONFIDENTIALITE.md) | Politique de confidentialité RGPD du service hébergé |
| [MENTIONS-LEGALES.md](MENTIONS-LEGALES.md) | Mentions légales |
| [ECARTS-PRODUIT-TEXTES.md](ECARTS-PRODUIT-TEXTES.md) | Écarts entre le produit et ce que les textes devraient promettre, avec les sources |

## Pourquoi ils ne sont pas branchés dans l'appli

L'application sert déjà des modèles à `/cgu`, `/mentions-legales` (générés dans `server/src/hostedpages.ts`, avec un
bandeau « brouillon » et des champs remplis depuis Réglages → Administration → Informations légales) et une
politique `/confidentialite` (`server/src/privacy.ts`) écrite pour l'installation personnelle. Remplacer ces pages
est une modification de code visible des clients, hors du périmètre FIN03 (stabilisation) et prématurée avant la
relecture juridique. Après validation : reporter le texte relu dans `hostedpages.ts` (CGU/CGV, mentions) et ajouter
une variante hébergée de `privacy.ts`, avec tests des routes.

## Champs à compléter par le propriétaire

Raison sociale, forme juridique, capital, adresse du siège, SIREN/SIRET/RCS, n° de TVA (ou franchise), directeur·rice
de la publication, e-mail et téléphone de contact, contact RGPD/DPO, hébergeur exact et pays des serveurs, stockage des
sauvegardes, Cloudflare (oui/non), entité Paddle contractante, médiateur de la consommation, offres et prix publiés
(TTC/HT), durée d'essai, budget d'essai, délai de grâce, engagement ou non, validité des crédits, politique de
remboursement, âge minimal, usage personnel/professionnel, liste des fournisseurs d'IA, de voix, de recherche et
d'e-mail réellement activés en production, durées de conservation des journaux, date d'entrée en vigueur.
