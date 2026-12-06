# Validations CRM depuis Sklubot

Exécuter `node deploy/crm-approval-bridge.mjs` sur le réseau privé du CRM, avec `CRM_APPROVAL_OWNER_ID` défini sur l’identifiant du propriétaire actif dans le CRM. Le service écoute sur le port 3080 et joint le CRM interne sur `app:4192`. Il ne requiert ni la base de données ni les jetons du connecteur Sklubot.

Dans le site Caddy du CRM, transmettre uniquement le chemin ci-dessous, avant le proxy générique du CRM.

```caddyfile
reverse_proxy /api/integrations/sklubot/approvals sklubot-crm-approvals:3080
```

Le navigateur envoie la session CRM depuis Sklubot. La passerelle vérifie la session, l’identité du propriétaire et la version de la proposition avant de remettre la décision au CRM. Le serveur Sklubot réserve le lien et la page à son compte propriétaire autorisé.

Contrôler le prévol CORS depuis Sklubot, le refus depuis une autre origine et le retour 401 sans session. Exécuter également `node --test deploy/crm-approval-bridge.test.mjs`.
