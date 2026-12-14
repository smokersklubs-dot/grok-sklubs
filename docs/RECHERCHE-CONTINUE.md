# Recherche continue et commandes sur processeur

## Commandes directes

Avec un modèle de la passerelle privée Qwen, tu peux écrire dans ta discussion personnelle les phrases suivantes.

- « Recherche approfondie : Quels sont les formats du WebM ? | Quels navigateurs les prennent en charge ? »
- « Crée une vidéo Améthyste : Une idée brillante | Prend vie | Dans ton studio »

Le séparateur vertical permet d’indiquer les questions ou les phrases du montage. La recherche accepte une à huit questions distinctes, dans la limite de 350 caractères au total. Le projet vidéo reste un brouillon privé. L’export MP4 se demande depuis le Studio.

Le serveur propose uniquement les deux outils natifs correspondants. Il vérifie le déclencheur et le modèle au début du tour et laisse le circuit habituel contrôler les autorisations. Une réponse de modèle, un message de bot, un membre invité, une routine, une reprise ou un document joint n’active pas ces raccourcis. Les demandes de recherche web sont envoyées aux fournisseurs de recherche configurés. Ne mets aucune donnée confidentielle dans une requête publique. Pour ces deux commandes, une fois le succès de l’outil enregistré, Sklubot confirme le brouillon ou la mise en file directement dans la discussion. Il n’attend pas une génération du modèle pour cette confirmation. Un nouveau message reçu pendant le travail garde son traitement normal. La passerelle de modèle continue à recevoir du texte. Elle ne reçoit aucun accès général au bureau.

## Lecture de pages publiques

Exemple à envoyer en discussion personnelle avec Qwen privé.

> Lis cette page : Améthyste montage | https://raw.githubusercontent.com/smokersklubs-dot/grok-sklubs/3aaaf8a7a2cc26ebae3179bb573a2d3bcd653b1d/docs/STUDIO-VIDEO.md

Pour comparer plusieurs pages, écris « Lis ces pages » et sépare jusqu’à six liens HTTPS par des barres verticales. Donne un sujet précis avec les mots du document. La commande accepte aussi « Read this page » et « Read these pages ». Le serveur utilise le lecteur de pages publiques. Il cherche des extraits pertinents sans ouvrir de session, sans envoyer la question à un moteur de recherche et sans appeler un modèle pour la synthèse. Le mode pages refuse les paramètres, fragments et changements d’origine. Les droits du bot sont vérifiés avant chaque lecture et redirection. Une page qui exige une connexion ou du JavaScript peut rester illisible.

La commande passe par les autorisations de l’outil de recherche et conserve les étapes dans le rapport du bot. Les nouveaux rapports terminés disposent dans la discussion de boutons d’export Markdown et PDF par impression. Ils reprennent le texte du message de cette version du rapport, même après une relance. La copie est produite dans le navigateur. En cas d’interruption du traitement, le bot indique dans la discussion combien de questions ont été enregistrées et où reprendre.

Aucune migration. En cas de retour à la version précédente, laisser les lectures en file se terminer avant le changement.

## Questions restées sans réponse

Dans **Recherche approfondie**, ouvrir le rapport terminé puis utiliser **Relancer les questions sans source**. Les mêmes réglages de recherche et de synthèse s’appliquent, avec leur consommation éventuelle. La commande conserve les citations et dates des réponses déjà étayées. Une nouvelle passe peut remplacer les notes d'une question sans source. Le message d’origine reste disponible dans la discussion. Si une panne interrompt cette passe, **Reprendre à la dernière étape** poursuit les questions restantes. Un deuxième clic issu de l’ancien rapport ne relance rien.

L’API privée POST `/bots/:id/research/:report/gaps` exige la révision `updated` fournie lors de la lecture du rapport. Le propriétaire, la génération du bot, le droit web, la présence de la source X si demandée et la limite par compte sont revérifiés. Les points de reprise sont enregistrés dans le JSON du rapport. Aucune migration. Avant un retour à une ancienne version, laisser se terminer les recherches en reprise.

## Vérification

Les essais de `server/test/research-reports.test.ts` utilisent un site local et des réponses de contrôle. Ceux de `server/test/qwen-private.test.ts` exercent la boucle de discussion et les outils natifs avec une passerelle simulée. Ils vérifient le routage et les limites. La qualité des réponses d’un modèle réel demande un essai séparé.
