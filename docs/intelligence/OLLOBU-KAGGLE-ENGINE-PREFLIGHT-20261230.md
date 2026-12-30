# Ollobu — précontrôle CPU du moteur et arrêt borné du serveur texte · 30 décembre 2026

PR brouillon #489, base initiale 84bcbdcd8d94bd7cc9b0cc25c86e3a4d8d968ab4, réconciliée avec 98d8cade3fb6c4199d26eb0a2c36fbf3c376d32b qui ajoute le profil I2V product-locked. Aucun lancement Kaggle, aucun déploiement, aucune fusion. L'accès navigateur Kaggle ne répondait pas lors de ce contrôle. V3 texte et V5 vidéo terminées, préservées, non relancées. Dernier quota compte connu 25 h 22 min disponibles/30 h ; pas d'actualisation possible. Aucun autre fournisseur ni notebook privé consulté.

## Défauts corrigés sur le candidat privé

Le lanceur texte choisissait jusque-là `llama-server` depuis PATH, exécutait le binaire pour interroger sa version, héritait largement de l'environnement et autorisait un serveur non borné. Le nouveau lancement refuse de faire confiance au PATH ou au seul numéro de version. Les deux archives originales de la version utilisée dans le notebook historique sont désormais exigées et épinglées :

| Archive | SHA-256 historique |
| --- | --- |
| llama-b13710-bin-ubuntu-cuda-12.8-x64.tar.gz | 9a5cfdffc0db01695cebe2f8ee542669d8c8c75b01cdebcfb7ecf897e942d02e |
| cudart-llama-b13710-bin-ubuntu-cuda-12.8-x64.tar.gz | a2ad746f9e1b88e04dd6475ec2ef0d6c4e1081f050da7c9b47810caaa1469dda |

Origine de ces empreintes : cellule d'installation conservée du notebook historique Ollobu Kaggle T4x2, pas une interrogation de la version publiée aujourd'hui. Les données Kaggle candidates n'ont pas été téléchargées ou revérifiées depuis cette session. Un manifeste public annonçant ces empreintes ne suffit pas : les deux archives originales doivent être présentes et leurs octets vérifiés. Des fichiers extraits ou des alias vides ne sont pas un remplacement. Aucun binaire non vérifié n'est exécuté pour découvrir sa version.

`verify` réalise uniquement les contrôles CPU sans lister les GPU ni appeler d'exécutable : archive régulière, SHA-256 d'une copie privée, extraction filtrée, ELF exécutable unique, présence des bibliothèques CUDA attendues et résolution des alias non vides dans le répertoire privé, toutes signatures GGUF et sommes SHA-256 exactes des poids, shards et draft du catalogue. Le manifeste modèle doit toujours provenir d'une source indépendante de la copie Kaggle ; le précontrôle ne certifie pas l'origine des données opérateur.

`serve` répète ces contrôles avant l'inventaire CUDA, utilise uniquement l'exécutable extrait, un environnement minimal sans clefs API héritées, un token en fichier privé et le loopback. Le temps restant est calculé à partir du démarrage du précontrôle ; le serveur enfant est borné au maximum à 900 s, avec arrêt du groupe de processus et nettoyage des fichiers temporaires. Vérifications CUDA préalables bornées (20 et 30 s). Une sortie système brutale ou un processus qui s'échappe de son groupe n'est pas couverte ; les fichiers officiels réels et leur structure ne sont pas disponibles ici pour vérifier la compatibilité effective. Le mécanisme ne constitue ni une garantie de fin de session Kaggle, ni de quota distant, ni un serveur exposé. L'opérateur doit toujours avoir confirmé le contrôle global du quota. Ne pas transférer ce code privé à Kaggle sans autorisation précise.

## Tests

`python -m unittest discover -s scripts/intelligence -p 'test_ollobu_kaggle*.py'` sur une copie des deux suites lab et moteur : **35/35** (25 tests de régression existants, dont product-locked, 10 nouveaux dont archives synthétiques correctes/corrompues/manquantes, alias cassés, bibliothèque vide, chemin d'archive hors racine, en-tête GGUF, refus avant inventaire CUDA, commande verify sans invocation et vrai timeout d'un processus CPU). Les tests du quota préexistant ne sont pas inclus dans ce chiffre ; les archives et poids des fixtures sont synthétiques, aucune inférence ni GPU sollicité. Pas de compilation CUDA, pas de test des vraies archives, pas de nouvelle mesure de débit.

## Reste à qualifier

- Entrées Kaggle : Muse Q4_K + dflash, Qwen deux shards et MiniCPM5 exact, sommes de confiance indépendantes manquantes ; b13710 complet et archives originales non démontrés.
- Wan V5 I2V stable sur l'exemple court ; profils I2V product-locked et T2V product-wide à 40 étapes préparés mais pas de nouveau rendu. Conserver V5 et éviter tout test répété.
- Protection globale Kaggle non vérifiée ; aucun démarrage avant préflight valide et contrôle d'arrêt supporté.
- Routes Ollobu et sélecteur : pas de worker isolé réellement accessible ; 503 attendu, pas d'inférence native, pas d'activation.

Budget GitHub non certifié : publication [skip ci] exclusivement. Aucun coût supplémentaire.
