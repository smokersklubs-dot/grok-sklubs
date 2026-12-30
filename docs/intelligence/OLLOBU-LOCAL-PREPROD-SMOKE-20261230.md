# Ollobu — démarrage complet en préproduction locale jetable

Candidat code `23ed417902bbbba6f556cb5332c6a380b8721146` (PR brouillon #489), compilation serveur complète réussie ; web inchangé depuis le build intégral du candidat précédent. 57 tests Node ciblés et 22 Python réussis ; registre BF16 non activé. L'audit npm réseau du lockfile inchangé signalait 0 vulnérabilité sur 384 dépendances au contrôle précédent ; ce résultat ne vaut pas audit complet.

Lancement de l'entrée serveur compilée complète et du web construit sur port éphémère, copie d'index.js ajustée uniquement pour bind 127.0.0.1 (non commitée). Base et HOME neufs temporaires, clé de session et code de setup aléatoires locaux, environnement nettoyé, NO_SCHEDULER=1, COMPUTER=browser et VOICE_LOCAL=0. Pas de compte ou données de production, pas de clés payantes, pas de poids ni de GPU. L'isolation réseau du système n'a pas été vérifiée : la tentative de configuration d'un namespace réseau ne permettait pas l'activation loopback ; ne pas assimiler cette exécution de smoke à un worker GPU isolé certifié.

| Contrôle HTTP réel | Résultat |
|---|---|
| GET /api/health (contrôle de démarrage supplémentaire) | 200, status ok, build commit inconnu dans l'archive |
| Page web compilée | 200 |
| Qualification sans session | 401 |
| Création propriétaire via vraie route signup et code de setup | 200 |
| GET /api/me, vrai cookie de session, propriétaire confirmé | 200 |
| Statut qualification propriétaire | 200, gpuUsageVerified:false |
| Texte sans worker configuré | 503 |
| Média non activé | 404 |

Résultat : 7/7 plus santé HTTP 200. Arrêt propre de l'instance temporaire (code 0), base jetable nettoyée. Aucun appel de modèle, aucune utilisation GPU, aucune installation sur Contabo ni fusion. L'accès Coolify a expiré avant vérification de fin de déploiement CRM ; le VPS n'a pas été modifié. Le vrai raccordement des 5 modèles, validation BF16 et qualité commerciale restent bloqués par l'absence de worker GPU compatible autorisé et isolé. Aucun achat ni recharge.
