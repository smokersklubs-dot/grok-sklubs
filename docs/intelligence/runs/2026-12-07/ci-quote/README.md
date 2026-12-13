# Devis : intégration avec réponses de modèles simulées

**Ce dossier ne contient pas une mission réussie par un modèle réel.** Le navigateur Chromium et les gestionnaires de mémoire de SKLUBOT ont réellement été exécutés ; les réponses des deux modèles sont des séquences déterministes du test.

- [Rapport JSON importable dans le tableau de bord](quote-mock-integration.json) : `mode: mock-integration`, une mission réussie, huit réponses simulées et onze opérations d'outils.
- [Capture du travailleur](quote-8874573f-0a88-474a-8540-1877f7f881ec/worker-quote-1.png).
- [Capture du vérificateur](quote-8874573f-0a88-474a-8540-1877f7f881ec/reviewer-quote-1.png).
- [Preuve de persistance mémoire](quote-8874573f-0a88-474a-8540-1877f7f881ec/memory-proof.json), lue par une connexion SQLite indépendante après la remise à zéro du contexte modèle.
- [Document synthétique source](quote-8874573f-0a88-474a-8540-1877f7f881ec/quote-source.html).

Provenance : [job GitHub 146708234680](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47842078246/job/146708234680), étape « Real browser and SKLUBOT memory, scripted model responses », neuf tests réussis, commit `de1aa67f7e99033fe9f851a3c53226fcdcfe5541`. Chromium : `141.0.7390.37`.

Les quatre artefacts référencés dans le JSON ont été téléchargés depuis l'artefact GitHub `qualification-evidence` puis vérifiés : leurs tailles et empreintes SHA-256 correspondent aux octets conservés. Empreinte de l'archive source : `12150b9b85ca8abcf51efe9ea31c09027e228a88bb0a00928dc00b6fee0a75be`.

Le premier job complet a ensuite échoué dans un sélecteur du test du tableau de bord, après cette étape réussie. Après correction de cette sélection, le [job suivant](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47843427510/job/146712796727) a réussi les neuf tests du parcours et le test navigateur du tableau de bord. Ses [captures originales](../dashboard/README.md) sont conservées.

Ces durées et ces réponses simulées ne peuvent pas servir à classer Codex, Grok, Claude ou un modèle local. Les tentatives avec la connexion Codex réelle sont conservées séparément dans le dossier parent et restent en échec.
