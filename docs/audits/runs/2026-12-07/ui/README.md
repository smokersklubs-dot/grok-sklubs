# Captures vérifiées de la qualification de l'interface

## Provenance

Ces quinze captures originales proviennent du [job de qualification réussi](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47860136149/job/146771686762) du commit `9cd431f3caa761e3c2ac502d2e96b27e53ad480e`, le 7 décembre 2026. Elles ont été extraites de l'artefact `qualification-evidence` sans recadrage, retouche ni modification. Le [manifeste](provenance.json) conserve les identifiants GitHub, l'empreinte de l'archive et celles de chaque image.

Ce job a réussi 25 tests : neuf tests du parcours Chromium et mémoire, un test du tableau de bord, et quinze tests et sous-tests des conversations, réglages et contrôles partagés. Aucun échec, annulation ni test ignoré. Ce succès est celui du job indiqué ; l'état des autres suites et des commits ultérieurs est tenu à jour dans la [PR #54](https://github.com/smokersklubs-dot/grok-sklubs/pull/54).

## Ce que les images montrent

- `chat-mobile-*` : saisie et commandes de conversation à 390 px, en clair et sombre.
- `chat-parallel-draft-*` : nouveau brouillon préservé pendant un envoi, à 1440 px, en clair et sombre.
- `settings-email-load-error-*` : erreur de lecture et bouton de reprise, à 390 et 1440 px, dans les deux thèmes.
- `settings-email-2fa-error-*` : formulaire avec code de double authentification, saisie préservée et erreur lisible, aux mêmes dimensions et thèmes.
- `settings-smtp-390-light.png` : réglage SMTP après reprise ; le port invalide maintient le bouton Enregistrer désactivé.
- `settings-forgot-390-light.png` et `settings-reset-390-light.png` : formulaires de récupération après reprise réussie.

L'examen visuel de ces images n'a pas trouvé de chevauchement, de texte coupé ou de bouton masqué dans ces états. Les contrôles automatisés vérifient en complément les interactions, le focus et les débordements. L'observation visuelle ne constitue pas à elle seule une certification d'accessibilité.

## Exemples

### Conversation sur téléphone

![Conversation à 390 px, thème sombre](chat-mobile-390-dark.png)

### Formulaire e-mail après un code refusé

![Erreur 2FA avec formulaire et bouton visibles à 390 px](settings-email-2fa-error-390-light.png)

### Réglage SMTP sur téléphone

![SMTP à 390 px avec port invalide et sauvegarde désactivée](settings-smtp-390-light.png)

## Limites

Les composants sont ceux de l'application, mais les API et les modèles sont simulés. Les captures e-mail montrent un panneau isolé portant la mention « Audit d'interface — API simulée » ; elles ne sont pas des captures d'un compte de production. La date de janvier 1970 dans le parent du fil parallèle appartient aux données de test.

Cette archive couvre les états et dimensions ci-dessus. La régression ajoutée ensuite à 360 px pour le long bouton SMTP et les contrôles de toute la galerie ont leurs résultats dans la CI correspondante. Ces images ne prouvent ni un appel réussi à Claude Code réel, ni une campagne vocale, ni une comparaison avec Grok Bot.
