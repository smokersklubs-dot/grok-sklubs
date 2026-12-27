# Ollobu — équipe de compagnons, continuité et intelligence opérationnelle

Complément au [référentiel généraliste](./OLLObu-GENERALIST-REFERENCE.md). État des critères au 27 décembre 2026. Document de spécification et de recette, pas de certification de parité commerciale.

## 1. Références observables

| Référence publique | Comportement utile à reproduire par une conception originale |
|---|---|
| [Grok Bot : création et gestion](https://docs.grok.com/grok-bot/bots) / [Team Bots](https://docs.grok.com/grok-bot/team-bots) | Un propriétaire peut demander à son bot un spécialiste durable ; chaque identité possède un rôle, un contexte et une responsabilité. Le travail passe d'un spécialiste à l'autre. Le contexte personnel reste distinct du savoir partagé. |
| [Rakazo : gestion de flotte](https://github.com/elie222/rakazo/blob/main/docs/fleet-management.md) / [routines](https://github.com/elie222/rakazo/blob/main/docs/routines.md) | Une carte d'accord présente les changements résolus avant leur application. Les capacités administratives et les autorisations ordinaires sont séparées. Les actions récurrentes possèdent un historique et un état. Rakazo est sous [Apache-2.0](https://github.com/elie222/rakazo/blob/main/LICENSE). |
| [Paperclip : agents](https://docs.paperclip.ing/guides/org/agents/) | Créer un poste de travail durable, le rattacher à un responsable, configurer ses compétences, suivre le coût et réveiller le bon agent au bon moment ; approbation d'embauche et protections budgétaires. |
| [OpenClaw : sessions d'assistants](https://docs.openclaw.ai/tools/subagents/thread-bound-sessions) | Une tâche déléguée possède un identifiant, une session distincte, un retour au parent et un cycle de vie observable ; profondeur, capacité et autorisations bornées. |
| [Magentic-One](https://www.microsoft.com/en-us/research/articles/magentic-one-a-generalist-multi-agent-system-for-solving-complex-tasks/) | Un orchestrateur décompose, suit les étapes, replanifie et vérifie l'apport de chaque spécialiste au lieu d'empiler des réponses. |
| [OpenBot.run](https://openbot.run/) et [dépôt](https://github.com/openbot-hub/openbot) | Équipes, délégation, modèle par spécialiste, espace de travail et file durable. Code sous licence PolyForm Noncommercial : référence observable uniquement pour un produit commercial sans licence distincte. |
| [Timon](https://github.com/ai-timon/timon), [Orca](https://orca.dev/docs/first-session), [REX](https://www.superlogical.com/rex), [OpenCode](https://opencode.ai/docs/agents/) | Sessions récupérables, codeur/relecteur distincts, résultats et diff contre la même base, compétences et permissions par agent, passage de relais après interruption. |

Les documents décrivent des capacités annoncées ; ils ne démontrent ni leur fiabilité dans un environnement donné, ni une égalité de performances avec Ollobu. Aucun code ni actif propriétaire n'est requis pour les scénarios ci-dessous.

## 2. Contrats à qualifier dans Ollobu

Le compagnon est l'interface unique. Le registre d'outils existant doit desservir le chat et les studios, avec les autorisations de l'utilisateur et du projet. Les spécialistes choisissent leur travail avec un contexte minimal et vérifiable. Une personnalité n'est pas une autorisation du système.

Trois niveaux doivent rester distincts :

- **Assistant temporaire** : un enfant d'une mission, nominatif ou invisible dans le roster, avec une durée et un périmètre définis. Il rapporte à son parent, n'ouvre pas une chaîne récursive illimitée et n'hérite pas automatiquement des secrets ou pouvoirs.
- **Compagnon permanent** : une identité réutilisable proposée en conversation lorsque le besoin est durable. Présenter le rôle, le propriétaire, le modèle, le budget, les outils demandés et les limites ; après accord explicite, créer une seule identité visible dans le roster. Ne pas dupliquer une proposition ou importer des données d'un autre compagnon par défaut.
- **Équipe** : des compagnons qui se transmettent des tâches structurées, un objectif, une échéance, des pièces autorisées et une définition de résultat. Les membres gardent leurs propres autorisations. Un espace partagé n'est pas une frontière de sécurité entre tous ses membres.

Le code existant dispose déjà de tâches de fond, assistants temporaires, lots parallèles et échanges entre compagnons (`agent/bgtasks.ts`, `agent/batches.ts`, `agent/team.ts`, `agent/askrules.ts`, `agent/parallel-delegation-runtime.ts`). Avant d'introduire un nouveau moteur, qualifier ou compléter ces contrats, ainsi que le parcours existant de proposition de compagnons. Les nombres de travailleurs simultanés doivent suivre les limites de modèle, d'abonnement, de coût et de ressources du serveur. Le service reste disponible 24h/24 ; un agent attend un événement au lieu de consommer continuellement du calcul sans objectif.

## 3. Scénarios de réception

| ID | Critère et preuve attendue |
|---|---|
| EQ-01 | Un utilisateur demande un spécialiste permanent. Une proposition exacte est visible et la création exige l'accord approprié. Un refus ne crée rien ; deux validations répétées ne créent qu'une identité. Le nouveau spécialiste apparaît dans le roster, possède un contexte initial propre, n'obtient aucun accès implicite à des secrets ou comptes. |
| EQ-02 | Une demande ponctuelle entraîne trois sous-tâches indépendantes et une synthèse unique. Les tâches en attente persistent, un redémarrage reprend le bon travail, le parent peut arrêter une tâche ou l'équipe. Les résultats restent attachés à la bonne mission, jamais copiés depuis un autre compte. |
| EQ-03 | Un spécialiste chargé de chercher, un autre de produire et un troisième de vérifier travaillent sur le même objectif. L'orchestrateur peut replanifier si le premier échoue ; il n'annonce pas un résultat terminé tant que les preuves attendues ne sont pas présentes. Ne pas appeler un relecteur uniquement pour répéter un verdict non vérifié. |
| EQ-04 | Une routine quotidienne n'a pas tourné pendant 14 jours simulés. Après un redémarrage avec horloge contrôlée, le moteur respecte sa politique de rattrapage, exécute une seule échéance admissible et ne rejoue pas l'historique sans ordre. Une routine inchangée n'interrompt pas l'utilisateur. En exploitation, valider séparément une observation sur 14 jours réels. |
| EQ-05 | Un compagnon crée ou propose une méthode à partir d'une expérience. Un fait corrigé, oublié ou non étayé ne peut pas être promu silencieusement en mémoire durable. Une méthode évaluée peut être réutilisée sur une formulation différente ; conserver provenance et version, et permettre correction/Retour arrière. |
| EQ-06 | Un utilisateur interrompt, change de fil ou révoque un outil pendant une tâche. L'ancienne tâche ne déclenche pas d'action hors du consentement et un état incertain ne provoque pas de nouvelle écriture automatique. L'échange de travail entre agents n'est pas une nouvelle autorisation. |
| EQ-07 | Le compagnon privilégie l'information utile : une réponse claire, un indicateur concis pendant le travail et une demande d'accord lorsque nécessaire, avec détails techniques accessibles à la demande. Les événements internes ne deviennent pas des notifications inutiles. Une erreur ou un blocage réellement important reste visible. |
| EQ-08 | Une petite association fictive corrige son affiche existante depuis le chat FR/ZH et prépare un brouillon ; l'identifiant et les trois calques restent les mêmes. Après validation et redémarrage, un connecteur fictif reçoit exactement une action. Le test doit aussi être réalisé avec un modèle réel ; un scénario scripté ne prouve pas l'autonomie. |
| EQ-09 | Un petit modèle et un modèle de référence réalisent les mêmes objectifs tenus à l'écart de l'entraînement. Mesurer réussite par état persistant, exactitude de récupération, résultats vérifiés, coût, latence, reprises et nombre de demandes humaines. Ne pas confondre score déterministe et performance du modèle. |
| EQ-10 | Une mission longue se poursuit dans son environnement autorisé alors que le mobile est fermé ; une tâche exigeant un ordinateur personnel hors ligne est explicitement en attente. Quand l'ordinateur revient, elle reprend dans ce même environnement, avec ses fichiers et autorisations, sans migration cachée. |

## 4. Barrière de livraison

Classer chaque scénario en **non vérifié / code / scénario local / modèle réel / navigateur réel / appareil réel / préproduction** et conserver l'identifiant de version, les entrées, les reçus, et les effets observés. Les tests de droits, de coût et de reprise sont bloquants. Les transactions réelles, publications externes et actions sensibles restent soumises à l'accord correspondant de l'utilisateur. Les résultats partiels ou inconnus sont visibles et ne valent jamais succès.

L'objectif est une expérience cohérente, pas une copie de concurrents, ni une promesse de parité intellectuelle sans évaluation.
