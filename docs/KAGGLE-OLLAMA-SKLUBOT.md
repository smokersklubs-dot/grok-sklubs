# SKLUBOT + Kaggle GPU + Ollama (test gratuit)

> Intégration **expérimentale**. Kaggle n'est ni un VPS ni un service d'inférence permanent. La disponibilité du GPU, les quotas, la durée de session et les usages autorisés dépendent de Kaggle. Ne pas utiliser ce montage pour héberger une API de production ou traiter des données sensibles.

## Principe

Le backend SKLUBOT sait déjà appeler un service compatible OpenAI : **Réglages → Modèles → Autres fournisseurs par clé API** (recommandé ici) ou **Mon service**.
Le notebook Kaggle installe Ollama, télécharge un modèle et expose **un proxy authentifié** à travers un Cloudflare Quick Tunnel.

**Détail important :** les Quick Tunnels Cloudflare ne prennent pas en charge les Server-Sent Events. Le client OpenAI de SKLUBOT a donc été adapté pour envoyer automatiquement `stream: false` vers un sous-domaine `*.trycloudflare.com`. Le moteur normal (et les autres fournisseurs) gardent leur streaming.

## Démarrage

1. Crée un notebook Kaggle, active **T4 x2** et **Internet**, sous réserve des options proposées à ton compte.
2. Exécute le notebook [`notebooks/SKLUBOT_Kaggle_Ollama.ipynb`](../notebooks/SKLUBOT_Kaggle_Ollama.ipynb). Il crée un token aléatoire et un proxy limité aux endpoints OpenAI. Il ne faut **jamais** exposer directement le port Ollama 11434 sur Internet.
3. Commence avec `qwen3:14b` pour valider la connexion, puis teste un modèle 27B adapté à la mémoire disponible si souhaité.
4. Le notebook affiche quatre informations :
   - **API Base URL** — par exemple `https://abc-def.trycloudflare.com/v1`
   - **API Key** — secret aléatoire du proxy (ne pas publier)
   - **Model** — par exemple `qwen3:14b`
   - **Contexte** — la taille fixée dans la cellule 2 (`CONTEXT_LENGTH`, 32768 par défaut)
5. Ouvre **SKLUBOT → Réglages → Modèles → Autres fournisseurs par clé API** et ajoute un fournisseur (nom libre, par exemple « Kaggle »).
6. Renseigne exactement l'URL (avec `/v1`) et la clé du notebook, ajoute le modèle `qwen3:14b` et mets **32768 dans la colonne Contexte**. Sauvegarde.
7. Sur un bot de test, choisis ce modèle dans la liste, puis envoie un message court. Vérifie `ollama ps` (colonne CONTEXT, « 100% GPU ») et `nvidia-smi` dans le notebook Kaggle.
8. Garde un autre modèle configuré comme secours : lorsque Kaggle arrête sa session, **la connexion devient indisponible** et SKLUBOT passe au secours. Ne pas activer automatiquement de fournisseur payant sans autorisation.

**Pourquoi la colonne Contexte compte :** SKLUBOT résume l'historique d'une conversation avant qu'il dépasse le contexte du modèle. Sans valeur, il suppose `CONTEXT_WINDOW_TOKENS` (200 000 par défaut), alors qu'Ollama tronque sans erreur au-delà de sa propre limite. **Mon service** fonctionne aussi (modèle `monservice:qwen3:14b`, même correctif sans streaming), mais n'a pas de champ Contexte et n'a qu'un seul emplacement : il remplacerait un service déjà configuré.

## Option configuration serveur (au lieu de « Mon service »)

Si tu administres ton propre backend SKLUBOT, tu peux utiliser les variables d'environnement, définies sur le serveur et **jamais dans le frontend** :

```dotenv
MONSERVICE_BASE_URL=https://abc-def.trycloudflare.com/v1
MONSERVICE_API_KEY=<cle-secrete-du-notebook>
MONSERVICE_MODELS=qwen3:14b
```

Le modèle se référence alors sous le nom `monservice:qwen3:14b`. Comme cette option n'a pas de champ Contexte, régler aussi `CONTEXT_WINDOW_TOKENS` si ce serveur n'utilise que ce modèle.
**Ne commite jamais** ces vraies valeurs dans le dépôt GitHub.

## Limites

- L'URL `trycloudflare.com` change à chaque création du tunnel, et la clé à chaque exécution de la cellule proxy : mettre à jour le fournisseur à chaque nouvelle session.
- La réponse n'est **pas progressive** à travers Quick Tunnel : elle arrive en un seul bloc. Les outils d'agent compatibles peuvent fonctionner, selon le modèle, mais sont à tester.
- **Limite de 100 s** : sans streaming, rien ne revient avant la fin de la génération, et Cloudflare coupe une réponse qui dépasse 100 s (erreur 524, non réglable sur un Quick Tunnel). SKLUBOT ne relance pas alors le même calcul : il passe directement au modèle de secours. Même chose pour un tunnel fermé (530). Commencer avec des questions courtes et un petit modèle ; le notebook garde le modèle chargé (`OLLAMA_KEEP_ALIVE=-1`) pour éviter un rechargement à chaque appel.
- L'accès API nécessite le secret du proxy. Un Quick Tunnel n'est **pas** une solution de production.
- Si l'API retourne `401`, vérifier la clé ; `400`, vérifier le format de la requête ; `502`, vérifier Ollama ; `429`, vérifier quotas ou limite du tunnel ; `524`, réponse trop longue (plus de 100 s) ; `530`, tunnel fermé (relancer le notebook).

Références : https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/, https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524/, https://docs.ollama.com/context-length et https://github.com/ollama/ollama/blob/main/docs/api/openai-compatibility.mdx
