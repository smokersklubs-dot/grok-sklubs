# Brief pour Claude Design — Workflow Studio grand public

À remettre à Claude Design. Objectif : revoir l'utilité, le fonctionnement et le design du Workflow Studio pour une clientèle **grand public** (non technique), à partir de ce qui existe, sans reconstruire un second moteur.

**Honnêteté sur la source.** Cette synthèse vient de recherches web faites depuis le conteneur de développement : surtout des blogs d'éditeurs et des avis. Il n'y a **aucune donnée de conversion ni d'activation** dans ce qui a été trouvé. À traiter comme des pistes, pas comme des preuves. Claude Design est invité à refaire ses propres recherches (Zapier, Make, n8n, IFTTT, Power Automate, Relay.app, Pipedream, Activepieces) et à les citer.

## 1. Ce que les outils grand public font (pistes)

- **Zapier** est cité comme le plus simple pour débuter : un modèle déclencheur → action guidé, formulaires plutôt que canevas, contexte qui change au fil des étapes. Une refonte a visé « tous niveaux techniques sans perdre la puissance ». Critique récurrente : trop de « Plus » à cliquer pour accéder aux champs avancés. Sources : [Zapier, nouvelle interface](https://zapier.com/blog/updates/2210/new-zapier-fresh-look-and-easier-zap-creation), [refonte de l'éditeur](https://blog.invisionapp.com/redesigning-interactive-editor/), [onboarding assisté par IA (analyse tierce)](https://sacra.com/chat/h/cfe061c7-386f-40c3-a931-3914c2e897eb/).
- **Make** : canevas visuel glisser-déposer, « entre-deux » pour les débutants ; **n8n** : le plus puissant, courbe d'apprentissage la plus raide. Sources : [comparatif G2](https://learn.g2.com/make-vs-zapier), [Zapier vs Make vs n8n](https://zapier.com/blog/n8n-vs-make/), [guide débutant](https://lilys.ai/en/notes/makecom-20251017/zapier-make-n8n-beginners-guide) (avis, non vérifié).
- **Modèles prêts à l'emploi** : Zapier met ses modèles dans l'annuaire et l'onboarding ; Power Automate propose des modèles mais est jugé plus technique. Source : [documentation des modèles Zapier](https://docs.zapier.com/platform/publish/zap-templates). Aucun chiffre de conversion trouvé.
- **Approbation humaine** : prévoir dès la conception ce qui se passe **sans réponse** (délai, escalade), mettre les actions irréversibles **après** l'approbation, garder qui a approuvé et quand. Sources : [guide BMC](https://www.bmc.com/it-solutions/agentic-orchestration/human-approval-gates-design.html), [Zapier, human in the loop](https://zapier.com/es/blog/human-in-the-loop/), [Cloudflare](https://developers.cloudflare.com/agents/concepts/human-in-the-loop).
- **Historique et erreurs** : conserver pour chaque exécution les entrées, sorties, statut, message d'erreur ; un gestionnaire d'erreurs commun avec une charge standard (nom du workflow, étape en échec, capture d'entrée, heure) ; attention aux workflows « réussis » mais incomplets. Sources : [Zoho Flow](https://www.zoho.com/flow/articles/workflow-best-practices.html), [New Relic](https://docs.newrelic.com/docs/workflow-automation/limitations-and-faq/workflow-best-practices/), [discussion Zapier](https://community.zapier.com/how-do-i-3/best-practices-for-managing-failed-steps-in-automation-workflows-53846?postid=206701).

## 2. Ce qui existe déjà (à ne pas refaire)

Moteur et Studio en français, vérifiés avec des services simulés :
- Blocs : départ, traitement de données (champ, filtre, tri, regroupement, texte/nombre/date, mise en forme), appel à un service, lecture de connecteur, condition (deux sorties ou Switch), rapport.
- Éditeur de bloc en trois volets (Entrée | Paramètres | Sortie en direct), champs cliquables, aperçu sans rien envoyer.
- Écritures externes : jamais de rejeu après résultat incertain ; en exécution automatique chaque écriture attend l'approbation du propriétaire (24 h), puis le graphe reprend.
- Données épinglées pour tester ; filtres d'historique ; « Pour chaque élément » ; « continuer malgré l'erreur » ; panneau Routine (cron, adresse web, événement).
- Guide utilisateur : `docs/WORKFLOW-GUIDE-UTILISATEUR.md`. Audit : `docs/WORKFLOW-AUDIT-N8N.md`. Plan : `docs/WORKFLOW-PLAN-LIVRAISON.md`.

## 3. Constats honnêtes sur le produit (pour cadrer le travail)

- Le Studio actuel ressemble à un outil pour technicien : canevas, JSON avancé, chemins `/champ`, expression cron. Le grand public démarre plutôt par une **intention** (« Quand je reçois X, fais Y »), pas par un graphe.
- Aucun **parcours de première utilisation** ni **galerie de modèles** n'est livré (le plan les range en B12).
- Les concepts « approbation », « routine en pause », « version enregistrée » sont corrects mais peu expliqués à l'écran.
- Aucune relecture d'accessibilité (clavier, lecteur d'écran) ni test sur appareil réel n'a été faite.
- Aucun test avec de vrais utilisateurs.

## 4. Ce qu'on demande à Claude Design

1. **Structure** : proposer le parcours grand public (démarrer par un modèle ou une phrase d'intention → régler → tester → activer), et ce qui reste réservé au mode « avancé » (canevas, JSON, cron).
2. **Écrans clés** (mobile 390 px et bureau 1440 px) : accueil des automatisations, création guidée, éditeur d'étape (sans jargon : « champ », « liste », pas de chemins `/champ` visibles par défaut), test et résultat lisibles, historique, **carte d'approbation** (que va-t-il partir, vers qui, que se passe-t-il sans réponse), états d'erreur et d'attente.
3. **Vocabulaire** français clair pour chaque concept technique, avec messages d'erreur compréhensibles.
4. **Modèles** : une première liste de modèles utiles à des particuliers et petites entreprises, réalistes avec ce que le moteur sait faire aujourd'hui (HTTP, lecture de connecteur, données, conditions, approbation).
5. **Accessibilité** : cibles tactiles ≥ 44 px, focus clavier visible, contraste, annonces lecteur d'écran pour les états (en attente, erreur).

## 5. Contraintes à respecter

- **Garder la direction artistique actuelle** et la fidélité « Pixel Close » ; ne pas introduire de nouvelle dépendance ni de second moteur.
- Les blocs `agent` et `validation humaine` ne s'exécutent pas dans le runner : ne pas promettre ce qui n'existe pas.
- Écrire pour un moteur borné : 50 blocs, 20 appels, 5 minutes, pas de sous-workflows, pas d'attente, pas d'OAuth2.
- Toute écriture automatique exige l'approbation du propriétaire ; l'interface ne doit jamais suggérer le contraire.
- Données fictives uniquement pour les maquettes et captures ; aucune donnée SKLUBS.
- Livrer des maquettes et une spécification ; l'intégration dans le code se fait ensuite, écran par écran, avec captures et tests.
