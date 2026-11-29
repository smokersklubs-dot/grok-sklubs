# xAI Responses — intégration native

Vérification documentaire : 29 novembre 2026. Implémentation indépendante ; les tests de protocole utilisent des réponses simulées, pas une clé de production.

## Parcours livré

Le fournisseur intégré `xai` et les fournisseurs utilisateur dont l’adresse est exactement `https://api.x.ai/v1` ou `https://us.api.x.ai/v1` utilisent `POST /responses`. Les clés utilisateur restent chiffrées, isolées par compte et injectées par la rotation de clés existante ; les appels passent toujours par `guardedFetch`. Les passerelles tierces restent en Chat Completions.

Le parcours image conserve `POST /images/generations` et adopte le modèle par défaut actuel `grok-imagine-image-2.0` quand la clé xAI du serveur est utilisée. `IMAGE_MODEL` reste prioritaire. L’ancien défaut `grok-2-image` n’apparaît plus dans la documentation courante ; aucun échec de cet ancien alias n’est affirmé sans appel réel. Cette correction ne fournit pas encore l’édition d’images ou un sélecteur des nouvelles options de qualité.

L’adresse régionale `https://us.api.x.ai/v1` ne fournit pas les API image/vidéo. `IMAGE_BASE_URL` et `VIDEO_BASE_URL` permettent de configurer une adresse média distincte pour xAI, y compris pour les clés vidéo personnelles. Sans adresse distincte, une tentative média sur l’adresse US est refusée avant réseau avec une erreur explicite. Il n’y a aucun déplacement silencieux vers le traitement global. Si ce traitement est acceptable, utiliser `https://api.x.ai/v1` pour ces variables et conserver l’adresse US pour le chat. Les passerelles explicitement configurées restent prioritaires.

L’adaptateur transporte l’historique texte/images, les appels de fonctions et leurs résultats. Les images produites par un outil sont jointes comme entrée utilisateur avec l’identifiant de l’appel concerné. `postOwn`, `baseUrl` et la déclaration de lecture d’images restent compatibles avec la recherche native existante.

Les niveaux `low`, `medium`, `high` et `xhigh` sont transmis via `reasoning.effort`. Le niveau produit `max` est traduit en `xhigh`. Pour les anciens modèles explicitement documentés, Grok 4.5 plafonne à `high` et Grok 4.3 à `medium`. `maxTokens`, lorsqu’il est fourni, devient `max_output_tokens` ; une valeur invalide est rejetée avant tout appel.

`webSearch: true` ajoute l’outil natif `web_search`. Le réglage de recherche du Bot continue donc à déterminer cette capacité. Les citations HTTP(S) reçues sont transmises au parcours de sources existant. Les requêtes indiquent `store: false` : la conservation de l’historique appartient à l’application. Une clé de cache opaque dérivée du début de conversation et du système sert de conseil de routage ; ce n’est ni une mémoire ni un contrôle d’accès. La compaction peut changer cette clé.

## Streaming, fin de réponse et erreurs

Le parseur traite les événements SSE, les octets UTF-8 fragmentés, les fins de ligne LF/CRLF, les données sur plusieurs lignes et une dernière trame sans saut final. `response.completed` confirme une fin ; une fermeture de connexion ou `[DONE]` seul ne suffit pas. Les réponses incomplètes par limite de sortie sont signalées comme telles. Leurs appels de fonctions ne sont jamais remis à l’exécuteur. Une erreur HTTP, une erreur dans le flux ou un JSON d’arguments invalide ne devient pas une réponse réussie.

L’annulation ferme le lecteur et transmet la cause d’arrêt. Les protections existantes de durée, d’inactivité, de nouvelle tentative et de modèle de secours s’appliquent toujours. Aucune reprise automatique vers un autre protocole n’est faite par l’adaptateur, pour éviter un appel facturé supplémentaire invisible.

## Raisonnement et coûts

Les résumés explicitement exposés par le fournisseur peuvent alimenter l’indicateur d’activité. Les champs privés, les traces brutes et le contenu chiffré ne sont jamais affichés. Les éléments opaques xAI sont conservés sans modification, puis rejoués uniquement pour le même identifiant de fournisseur et la même adresse. Les blocs issus d’un autre fournisseur, d’une autre adresse ou du protocole Chat Completions sont ignorés. Les clés d’un même groupe de rotation doivent appartenir à la même équipe xAI : un changement d’équipe peut rendre un contexte chiffré inutilisable.

Les tokens entrants, sortants et lus en cache proviennent de la réponse finale. Le coût réel communiqué par xAI est converti avec `cost_in_usd_ticks / 10_000_000_000` et intégré à `TurnUsage.costUsd`. Il comprend déjà les outils serveur de la requête : il ne faut pas les ajouter une seconde fois. En cas d’interruption avant les métriques finales, le coût réel reste inconnu et n’est pas inventé.

Le parcours auxiliaire `x_search` existant passe désormais par le contrôle du budget avant d’utiliser les clés X ou xAI du serveur. Un jeton X personnel reste utilisable sans crédit sur le service ; un compte suspendu reste bloqué. La route xAI enregistre une seule ligne avec les métriques et le coût total qu’elle reçoit, attribuée au Bot appelant ; même une réponse incomplète conserve son coût déclaré. Les requêtes auxiliaires utilisent `store: false` et une limite de 2 048 tokens de sortie. La route X API ne fournit pas ici de coût monétaire : aucun tarif n’est inventé. Ce parcours ne transforme pas encore une clé xAI enregistrée dans les modèles utilisateur en clé personnelle de recherche X.

## Mode de compatibilité

Définir `XAI_API_MODE=chat-completions` puis redémarrer le serveur rétablit explicitement l’ancien adaptateur pour les fournisseurs xAI. La valeur par défaut est `responses`. Le mode de compatibilité conserve les limites de l’ancien adaptateur : il ne promet pas le web natif de cette intégration, la continuité du raisonnement chiffré ni les nouvelles métriques. Les réglages ne déclenchent aucune modification d’abonnement.

## Limites restantes

- Aucun appel de production n’est validé sans clé et autorisation de dépense ; les tests couvrent le contrat et les erreurs simulées.
- Cet adaptateur ne branche pas automatiquement `x_search`, la recherche multiagents, les connecteurs MCP distants, la voix xAI, les Collections ou un ordinateur cloud. Leur intégration doit avoir ses propres permissions, coûts et parcours.
- Grok 4.7 Fast n’est pas disponible dans l’API publique d’après la documentation consultée.
- Les plafonds d’abonnement Grok et la facturation API sont distincts.
- Les contrôles d’autorisation de l’application doivent précéder les outils externes. La compatibilité de format avec OpenAI ne signifie pas que `require_approval` est pris en charge par les outils MCP xAI.

## Références primaires

- [Migration Responses](https://docs.x.ai/developers/model-capabilities/text/comparison)
- [Streaming](https://docs.x.ai/developers/model-capabilities/text/streaming)
- [Raisonnement et continuité chiffrée](https://docs.x.ai/developers/model-capabilities/text/reasoning)
- [Appels de fonctions](https://docs.x.ai/developers/tools/function-calling)
- [Recherche web](https://docs.x.ai/developers/tools/web-search)
- [Coût réellement facturé](https://docs.x.ai/developers/cost-tracking)
- [Adresses régionales et limites média](https://docs.x.ai/developers/advanced-api-usage/regions)
- [Grok 4.7 et variante Fast](https://docs.x.ai/developers/grok-4-7)
- [Génération d’images et modèle Image 2.0](https://docs.x.ai/developers/model-capabilities/images/generation)
- [Migration des modèles image du 2 novembre 2026](https://docs.x.ai/developers/migration/imagine-image-quality-nov-2)
- [MCP et paramètres non supportés](https://docs.x.ai/developers/tools/remote-mcp)
