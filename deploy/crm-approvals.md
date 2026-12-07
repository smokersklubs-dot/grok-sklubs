# Validations CRM depuis Sklubot

Exécuter `node deploy/crm-approval-bridge.mjs` sur le réseau privé du CRM, avec `CRM_APPROVAL_OWNER_ID` défini sur l’identifiant du propriétaire actif dans le CRM. Le service écoute sur le port 3080 et joint le CRM interne sur `app:4192`. Il ne requiert ni la base de données ni les jetons du connecteur Sklubot.

Dans le site Caddy du CRM, transmettre uniquement le chemin ci-dessous, avant le proxy générique du CRM.

```caddyfile
reverse_proxy /api/integrations/sklubot/approvals sklubot-crm-approvals:3080
```

Le navigateur envoie la session CRM depuis Sklubot. La passerelle vérifie la session, l’identité du propriétaire et la version de la proposition avant de remettre la décision au CRM. Le serveur Sklubot réserve le lien et la page à son compte propriétaire autorisé.

Contrôler le prévol CORS depuis Sklubot, le refus depuis une autre origine et le retour 401 sans session. Exécuter également `node --test deploy/crm-approval-bridge.test.mjs`.

Pour Sklubot PC, livrer aussi `crm-approval-device.mjs` à côté de la passerelle. Fournir le même secret aléatoire de 32 octets encodé en hexadécimal via `CRM_DEVICE_SECRET_FILE` dans la passerelle et `SKLUBOT_CRM_DEVICE_SECRET` dans le fichier privé du connecteur Sklubot. Le secret reste côté serveur. Les trois modes de liaison utilisent la route Caddy existante.

Le navigateur ouvre uniquement la page de liaison du CRM. Elle réutilise la session propriétaire existante. Le code expire au bout de cinq minutes et sert une fois. La passerelle garde la session du CRM pendant trente jours au plus et la vérifie auprès du CRM à chaque opération. Avec `CRM_DEVICE_STATE_FILE`, elle la conserve dans ce fichier, chiffré avec une clé dérivée du secret de liaison, pour survivre à un redémarrage ; sans cette variable, la liaison reste en mémoire. Pendant cette durée, la session Sklubot liée suffit pour valider une demande, enregistrer un devis ou un mouvement. La liaison correspond à une seule session Sklubot.

Pour le deuxième compte, renseigner `CRM_APPROVAL_CHARLEY_ID` avec son identifiant CRM actif. Chaque lien doit être ouvert dans le profil qui possède la session CRM de la même personne. Le CRM vérifie ensuite ses permissions sur chaque dossier.

Le parcours d’installation du MCP est disponible via `/api/integrations/sklubot/approvals?mode=setup` sur le CRM. Cette page ouvre le panneau des applications de Sklubot. L’activation réutilise le jeton CRM personnel déjà configuré côté serveur. Les aperçus privés restent dans Sklubot et la confirmation transmet les écritures aux contrats standards du CRM avec une clé d’idempotence. Les mouvements inscrivent une déclaration dans le grand livre du CRM.

## Fichier privé du connecteur

Les fichiers compose montent le volume `sklubot_crm` en lecture seule sur `/run/sklubot-crm`. Ce volume survit aux redéploiements et reste hors du volume `/data` et de ses sauvegardes.

1. Écrire `access.json` dans ce volume : un objet JSON dont les clés sont les variables `SKLUBOT_CRM_*` (`SKLUBOT_CRM_ORIGIN`, `SKLUBOT_CRM_OWNER_ID`, `SKLUBOT_CRM_OWNER_TOKEN`, puis les trois variables `SKLUBOT_CRM_CHARLEY_*` et `SKLUBOT_CRM_DEVICE_SECRET` au besoin). Le fichier doit être lisible par l’utilisateur du conteneur et par lui seul.
2. Redéployer. Le service lit `/run/sklubot-crm/access.json` par défaut ; `SKLUBOT_CRM_CONFIG_FILE` permet de choisir un autre chemin.
3. Contrôler avec la session propriétaire : `/api/crm/approvals` renvoie la page des demandes. Une réponse `404 crm_unavailable` indique que le fichier est absent, illisible ou incomplet.

## Fil des nouvelles du CRM

Le bot lit ce qui s'est passé dans le CRM avec l'action `crm_nouvelles_lire` (contrat v1 du 7 décembre 2026, `GET /api/ai/events`, en service côté CRM depuis la r106). Code : `server/src/sklubs-crm-events.ts`.

- Sklubot garde, pour chacun des deux comptes autorisés, le dernier numéro lu. Chaque lecture repart de là ; le numéro ne recule jamais.
- Le bot reçoit le nombre de nouvelles par type et les références. Les titres et détails s'ouvrent dans un lien privé de 15 minutes, comme les autres lectures du CRM.
- Un type de nouvelle inconnu est ignoré sans erreur. Un numéro manquant n'est pas une erreur.
- Si le CRM refuse le jeton (401), rien n'est lu et le bot dit de prévenir Lemexx.
- Une lecture prend au plus 1 000 nouvelles ; s'il en reste, le bot le dit et la lecture suivante continue.
- Pour une lecture automatique, créer une routine du bot, par exemple : « Chaque matin à 9 h, lis les nouvelles du CRM et fais-moi le point. »
- Cette action ne fait que lire. Toute écriture reste une proposition validée par une personne.
