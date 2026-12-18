# Recette Social Studio sur la préproduction — 18/12/2026

Préproduction `https://sklubot-preprod.sklubs.fr`, commit servi `2ebff284691d5f23b7f909916d7e5db0359a397f`
(`/api/health`, construit le 18/12 à 09:57 UTC, redéploiement automatique depuis `main`). Compte de test créé par le
propriétaire ; Chrome du PC du propriétaire ; données **fictives** uniquement ; aucun compte de réseau connecté.

| Étape | Résultat | Preuve |
|---|---|---|
| Ouverture de Social Studio | OK | Tableau de bord : 0 programmée, 0 à valider, 0 compte ; bandeau « Aucun compte connecté : rien ne peut être publié » |
| Créer une campagne | OK | « Recette fictive 18-12 » créée (`sc_71b9c5f9995144e6af62`) |
| Créer un brouillon | OK | `sp_bbe56c1ce3ba40baabe8`, statut `draft`, rattaché à la campagne |
| Modifier + persistance | OK | après rechargement : révision 2, texte « Version 2 modifiée » |
| Modification périmée | OK (refusée) | `PUT` avec `expectedRevision: 1` → 409 `stale` ; le brouillon reste en révision 2 |
| Approbation | **ÉCART** | `POST …/approve` → 409 `nothing_pending` : la garde `social_local_only` **ne s'applique pas**, car la préproduction a une liste `SOCIAL_REMOTE_NETWORKS` (mode publication distante permis). Rien n'est parti (aucun compte connecté, rien en attente). Essais d'approbation arrêtés, conformément à la passation. |
| Onglets | OK | Calendrier, File et historique, Comptes (Facebook Pages, Instagram Login « Pas encore activé »), Statistiques (« Pas encore de statistiques ») s'ouvrent |
| Nettoyage | OK | `DELETE` du brouillon et de la campagne → 200 ; il reste 0 publication et 0 campagne |

Remarques :
- Le badge affiché est « Production », pas « Mode local » : ce badge n'existe que sur la branche candidate
  `claude/peaceful-hypatia-i41yml`, que la préproduction n'exécute pas. Cette recette qualifie donc `main` (`2ebff284`), pas la branche candidate.
- Décision du propriétaire attendue : garder `SOCIAL_REMOTE_NETWORKS` sur la préproduction (OAuth réel possible) ou le vider
  (mode local strict, approbation refusée `social_local_only`).
