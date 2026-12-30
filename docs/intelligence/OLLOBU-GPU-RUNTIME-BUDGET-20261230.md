# Ollobu — budget d'exécution média et contrôle Kaggle — 30 décembre 2026

Périmètre : PR brouillon #489, deux notebooks Kaggle autorisés, aucun lancement GPU ou déploiement. Base initiale examinée `c8ccbddc23aab23f271d5852d1902de9ae8dca43` ; candidat réconcilié avec la tête `de7b14070f1947bcb49999004f2d7805ae35bd81` qui ajoute le profil Wan product-wide à 40 étapes. Le profil est préservé.

## Risque confirmé par lecture de l'éditeur V5

L'éditeur média était arrêté (Draft Session off, accélérateur GPU T4 x2 sélectionné, quota 04:37/30 h affiché, cohérent avec le contrôle précédent). Le code existant impose 900 s à pip, puis 4 200 s **à chacun** des deux workers séquentiels Wan, ce qui représente jusqu'à 9 300 s (2 h 35) pour ces trois appels, hors autres opérations. Ce sont des maxima théoriques, pas le temps réellement consommé : la V5 réussie a duré 12 min 02 s. Dans la boîte Save version > Advanced Settings, le choix d'accélérateur était visible, mais aucun plafond global de 15 minutes n'était proposé. Aucune soumission, aucune modification enregistrée ni relance. La boîte a été inspectée uniquement ; le navigateur a ensuite expiré avant confirmation de sa fermeture. Aucun clic sur Save/Run. Le quota non expliqué du compte n'est pas attribué à ces maxima.

## Correctif du worker natif

Avant : l'adaptateur Ollobu permettait 10 800 s (3 h) pour une vidéo, 900 s pour une image, arrêt du seul enfant direct. Après :
- Durée maximale du processus local 900 s, images et vidéos, et réglage optionnel `OLLOBU_GPU_MEDIA_RUNTIME_SECONDS` dans [1,900]. Valeur invalide refusée avant le chargement.
- Exécution Linux sans shell, groupe de processus dédié ; en cas de timeout, annulation ou dépassement des journaux, SIGKILL au groupe avec échec fermé. Les descendants ordinaires sont arrêtés ; les processus de confiance ne doivent pas quitter leur groupe ou se daemoniser.
- Plafond combiné stdout/stderr 1 Mio ; aucun retry et aucun fallback.
- Artefacts toujours vérifiés par descripteur et hash, répertoire temporaire nettoyé, code privé conservé sur GitHub.

Le délai débute à la création du processus local ; il ne certifie pas l'arrêt d'une session GPU distante, son temps de provisioning, ni le quota Kaggle. Pour un prochain batch Kaggle conforme, il faut un délai global monotone couvrant toutes les opérations et les enfants, et surtout un mécanisme supporté d'arrêt du job, confirmé avant soumission. Le contrôle préalable hors ligne existe et reste non soumis à Kaggle. Le compte global n'est pas attesté vide de sessions dans le périmètre autorisé.

## Tests réels CPU (sans poids)

`node --experimental-strip-types --test --test-concurrency=1 scripts/intelligence/ollobu-gpu-artifact-security.test.mjs scripts/intelligence/ollobu-gpu-runtime-budget.test.mjs scripts/intelligence/ollobu-gpu-media-precision.test.mjs`

**14/14 réussis** (7 budget/arrêt + 3 sécurité + 4 précision/profil). Les contrôles de profil utilisent un processus et un rapport synthétiques et un MP4 archivé, non une nouvelle inférence. Délai réel sur un processus CPU, annulation après démarrage d'un descendant avec absence d'écriture différée, limites 1–900 s, refus d'une annulation préalable, échec du processus, succès, journal borné, et régression des contrôles d'artefact. Une première exécution combinée a montré une course dans le test de démarrage du descendant ; la recette finale attend explicitement le signal de démarrage pour tester l'arrêt du groupe. Aucun GPU ni modèle chargé. Pas de compilation intégrale ni de CI distante.

## Recette restante et garde-fous

- Wan I2V : conserver V5 (stable sur une référence courte seulement) ; pas de nouvelle exécution à l'identique.
- Wan T2V : V5 a rendu techniquement mais ne satisfait pas le cadrage/stabilité. Un futur essai distinct, T2V seul, devrait supprimer le mouvement de rotation du produit et réserver une marge autour de l'objet ; vérifier silhouette, cadrage, couleur, fond, ainsi que l'écart de frames par rapport à V5. Ce n'est pas une qualité mesurée.
- Inférence Ollobu : le 503 historique reste un refus correct faute de worker isolé accessible. Un notebook terminé/arrêté n'est pas un serveur Ollobu. Aucun tunnel, service permanent, transfert de code privé ni substitution de GPU externe.
- Sélecteur : ne pas activer sans inférence native documentée et validation métier. Toutes les preuves V3/V4/V5 conservées.
- 0 € d'achat, pas de fusion, pas de déploiement ; budget GitHub non certifié, commit `[skip ci]`.
