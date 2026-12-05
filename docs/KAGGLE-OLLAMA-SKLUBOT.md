# SKLUBOT + Kaggle GPU + Ollama (test gratuit)

> Intégration **expérimentale**. Kaggle n'est ni un VPS ni un service d'inférence permanent. La disponibilité du GPU, les quotas, la durée de session et les usages autorisés dépendent de Kaggle. Ne pas utiliser ce montage pour héberger une API de production ou traiter des données sensibles.

## Principe

Le backend SKLUBOT utilise déjà la connexion **Réglages → Modèles → Mon service** (compatible OpenAI).
Le notebook Kaggle installe Ollama, télécharge un modèle et expose **un proxy authentifié** à travers un Cloudflare Quick Tunnel.

**Détail important :** les Quick Tunnels Cloudflare ne prennent pas en charge les Server-Sent Events. Le client OpenAI de SKLUBOT a donc été adapté pour envoyer automatiquement `stream: false` vers un sous-domaine `*.trycloudflare.com`. Le moteur normal (et les autres fournisseurs) gardent leur streaming.

## Démarrage

1. Crée un notebook Kaggle, active **T4 x2** et **Internet**, sous réserve des options proposées à ton compte.
2. Exécute le notebook [`notebooks/SKLUBOT_Kaggle_Ollama.ipynb`](../notebooks/SKLUBOT_Kaggle_Ollama.ipynb). Il crée un token aléatoire et un proxy limité aux endpoints OpenAI. Il ne faut **jamais** exposer directement le port Ollama 11434 sur Internet.
3. Commence avec `qwen3:14b` pour valider la connexion, puis teste un modèle 27B adapté à la mémoire disponible si souhaité.
4. Le notebook affiche trois informations :
   - **API Base URL** — par exemple `https://abc-def.trycloudflare.com/v1`
   - **API Key** — secret aléatoire du proxy (ne pas publier)
   - **Model** — par exemple `qwen3:14b`
5. Ouvre **SKLUBOT → Réglages → Modèles → Mon service**.
6. Renseigne exactement cette URL (avec `/v1`), la clé du notebook et le nom du modèle ; sauvegarde, puis clique **Tester la connexion**.
7. Sur un bot de test, sélectionne **`monservice:qwen3:14b`**, puis envoie un message court. Vérifie `ollama ps` et `nvidia-smi` dans le notebook Kaggle pour confirmer l'usage des GPU.
8. Garde un autre modèle configuré comme secours : lorsque Kaggle arrête sa session, **la connexion devient indisponible**. Ne pas activer automatiquement de fournisseur payant sans autorisation.

## Option configuration serveur (au lieu de « Mon service »)

Si tu administres ton propre backend SKLUBOT, tu peux utiliser les variables d'environnement, définies sur le serveur et **jamais dans le frontend** :

```dotenv
MONSERVICE_BASE_URL=https://abc-def.trycloudflare.com/v1
MONSERVICE_API_KEY=<cle-secrete-du-notebook>
MONSERVICE_MODELS=qwen3:14b
```

Le modèle se référence alors sous le nom `monservice:qwen3:14b`.
**Ne commite jamais** ces vraies valeurs dans le dépôt GitHub.

## Limites

- L'URL `trycloudflare.com` change à chaque création du tunnel : mettre à jour « Mon service » à chaque nouvelle session.
- La réponse n'est **pas progressive** à travers Quick Tunnel : elle arrive en un seul bloc. Les outils d'agent compatibles peuvent fonctionner, selon le modèle, mais sont à tester.
- Les limites de temps internes SKLUBOT peuvent interrompre une inférence lente ; commencer avec des questions courtes et un petit modèle.
- L'accès API nécessite le secret du proxy. Un Quick Tunnel n'est **pas** une solution de production.
- Si l'API retourne `401`, vérifier la clé ; `400`, vérifier le format de la requête ; `502`, vérifier Ollama ; `429`, vérifier quotas ou limite du tunnel.

Références : https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/ et https://github.com/ollama/ollama/blob/main/docs/api/openai-compatibility.mdx
