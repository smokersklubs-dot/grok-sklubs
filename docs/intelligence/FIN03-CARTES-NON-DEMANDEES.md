# Cartes et notices non demandées : plan · 22 décembre 2026

Demande du propriétaire : « on valide, ça continue de travailler, c'est tout ». Un client ne doit jamais voir dans la
conversation une carte qu'il n'a pas demandée et dont le bot n'a pas besoin pour continuer. Grok Bot et Claude ne le font pas.
Règle écrite dans [AGENTS.md](../../AGENTS.md) (section « Actions dans la conversation », règle 0).

Méthode : chaque type de carte (`web/src/components/Cards.tsx`, 32 types) et chaque fichier du serveur qui ajoute une
notice au fil (88 fichiers après la fusion de main du 22/12) a été relu, avec son émetteur et ce qui dépend de la réponse.
État : **codé et testé hors ligne**. Pas encore vérifié avec un modèle réel ni sur téléphone en préprod.

## Ce qui reste (le bot a besoin de vous, ou vous l'avez demandé)

| Élément | Pourquoi il reste |
|---|---|
| Autorisation, question, prise en main, dépense, limite atteinte, échec, action incertaine, secret, compte à relier, mot de passe collé | Le travail est bloqué sans la réponse ; on répond, le bot continue |
| Tâche, lots, graphique, code, fichiers modifiés, sondage, guide, plan, créations, actions de réunion, objectif | C'est le résultat de ce qui a été demandé |
| Suggestions (`nudge`) | Désactivées par défaut : elles n'existent que si le propriétaire les a activées pour ce bot |
| « Note mise de côté à ta demande », « Note retirée de la mémoire » | Confirment une action du propriétaire |
| « Contrôle de fin : ceci a besoin de toi / est bloqué » | Le travail ne peut pas finir sans le propriétaire |
| « Budget du mois épuisé, je suis en pause » | Le travail est arrêté |
| Alerte de crédit OpenRouter | Le propriétaire en a fixé le seuil lui-même |
| « Nouvelle note apprise » (une ligne) | Équivalent du « Mémoire mise à jour » de ChatGPT ; à revoir si le propriétaire le souhaite |
| Proposition de connecteur d'API | Seulement quand la tâche demandée en a besoin (consigne de l'outil resserrée) |
| Notices d'état : arrêté, redémarré, modèle changé, limite de temps… | Disent ce qui arrive au travail en cours, comme Grok ou Claude |

## Ce qui ne s'affiche plus (ce lot)

| Élément | Avant | Maintenant |
|---|---|---|
| « Allégations à vérifier » (`claims`) | Carte sous les réponses | Plus de carte. Le contrôle reste : le bot reçoit la note et corrige son texte ; le propriétaire peut demander `claims_check` |
| Compétence proposée après une tâche (`skill`) | Carte après chaque tâche de 5 actions ou plus | Plus de passe automatique. « Apprendre maintenant » (`/apprendre`) reste ; le bot ne propose une compétence que si on le lui demande |
| « Laquelle est juste ? » (`memory`) | Carte quand l'utilisateur contredit une note | Note ordinaire : la phrase la plus récente de l'utilisateur la remplace (l'ancienne est archivée). Note épinglée ou sensible : rien ne change, elle passe en « Contestées » (Réglages → Mémoire) et le bot ne s'y fie plus |
| Rangement quotidien de la mémoire | Notice « J'ai rangé ma mémoire… » avec Annuler, carte pour une note sensible | Silencieux ; les notes mises de côté restent dans Réglages → Mémoire (Archivées) ; une note sensible n'est jamais fusionnée |
| Disque presque plein au démarrage de l'ordinateur | Carte préventive | Carte seulement quand une action échoue faute de place |
| « Capacité manquante notée pour vous » | Notice et lien vers Réglages → Équipe | Notée dans Réglages → Équipe, sans notice |
| « Transmis aussi à l'assistant au travail » | Notice | Rien : c'est interne |
| « Je n'ai pas pu apprendre de nos messages » | Notice | Journal du serveur seulement (sans clé ni erreur brute) |
| « Une nouvelle version de Craft Anything existe » | Notice | Journal du serveur seulement |
| « 80 % du budget utilisé » | Notice | Jauge du budget dans Réglages → Consommation |
| Thème de couleurs proposé | Carte possible à tout moment | Seulement quand le propriétaire demande un thème |

## À revoir ensuite (11, liste qui ne peut que diminuer)

Trouvés en classant toutes les sources ; pas encore changés.

| Source | Ce qui apparaît |
|---|---|
| `agent/identity-propose.ts` | « Changement d'identité proposé — en attente de ta validation dans Réglages → Identité » : décision envoyée dans Réglages |
| `agent/facttools.ts` | Le bot propose de lui-même un fait à valider |
| `boardplan.ts` | « Personne n'a ce rôle : voici un bot proposé » |
| `continuity.ts` | « Étape suivante » proposée par le bot |
| `workboard.ts` | Récapitulatif du tableau de travail envoyé sans demande |
| `teamwatch.ts` | « J'ai alerté les responsables » |
| `netjournal.ts` | « Le bot a suivi un lien vers un nouveau site » |
| `usage.ts` | « X % de la fenêtre de l'abonnement atteint » (à séparer du budget épuisé, qui reste) |
| `autobackup.ts`, `diskwatch.ts`, `hosted.ts` | Administration du serveur ou de l'abonnement dans la conversation |

## Garde

`web/scripts/conversation-surfaces-guard.test.mjs` liste chaque type de carte et chaque fichier serveur qui ajoute une
notice au fil, avec sa catégorie (bloque, état, demandé, ancienne, à revoir) et sa raison. Une nouvelle carte, une
nouvelle source de notice ou une notice de plus fait échouer le test tant qu'elle n'est pas classée ; la liste « à revoir »
ne peut que diminuer ; les cartes retirées ici ne peuvent pas revenir. La garde ne prouve pas qu'une raison est vraie :
elle oblige à l'écrire et à la relire. `web/scripts/conversation-settings-guard.test.mjs` garde les sauts vers Réglages.

## Hors de ce lot

- Les anciennes cartes déjà enregistrées dans les conversations restent affichées et utilisables (rien n'est effacé).
- Le contrôle avec un vrai modèle et sur téléphone en préprod reste à faire.
