# DG01–DG10 — REA salle blanche Penpot et Canva / SKLUBOT Design Studio

Date : 2026-12-16. Demande du propriétaire : Design Studio doit être l'outil propre de Sklubot, vendable, au niveau de Canva pour l'usage marketing et de Penpot pour la rigueur, sans reprendre leur code.

## Sources étudiées et frontière de la salle blanche

| Élément | Valeur |
|---|---|
| Sources fonctionnelles | Page publique des fonctions de Penpot (penpot.app/features) et descriptions publiques de Canva (lecture seule, 16/12/2026) |
| Licences | Penpot : **MPL-2.0** (une reprise de fichiers imposerait de publier ces fichiers modifiés) ; Canva : propriétaire. **Aucune reprise de code.** |
| Méthode | Documentation publique seulement ; rien installé ni exécuté. Aucun code, texte, icône, modèle graphique ni nom interne repris. |
| Limite | REA = reproduction indépendante de comportements, pas une garantie juridique. |

## Ce que font ces outils (comportements observables)

- Penpot : édition vectorielle avec opérations booléennes, import de polices, mises en page souples et en grille, styles de couleur et de texte réutilisables, jetons de design, systèmes de design, historique des versions, prototypage, modèles. Un serveur MCP permet aux agents IA de dessiner.
- Canva : modèles prêts par usage et par réseau, redimensionnement d'un design vers plusieurs formats, suppression d'arrière-plan, kit de marque appliqué automatiquement.

## Ancrages natifs Sklubot existants

Serveur : `design-doc.ts` (vérification de chaque design), `design-svg.ts`, `design-ops.ts`, `design-export.ts` (PNG, SVG, PDF, HTML, PPTX), `design-store.ts`, `design-routes.ts`, `design-agent.ts`, `design-systems.ts` (51 systèmes Open Design, Apache-2.0, attribution conservée), `designjournal.ts`. Web : `components/design/*`, dont `designTemplates.ts` (une douzaine de modèles de départ : affiche, logo, packaging, landing, pitch, bannière…).

## Écarts constatés en production le 16/12/2026

- Génération d'images IA non configurée (`configured: false`, aucun modèle).
- Charte de marque « Absente » : les designs ne reprennent ni logo, ni couleurs, ni polices du client.
- Aucun modèle aux formats réseaux sociaux (post, story, couverture de reel, miniature).
- Images importées seulement depuis l'ordinateur (PNG, JPEG, WebP) ; pas depuis la bibliothèque des bots ni depuis Créations.
- Écarts de mise en page : titre en 40 px, badges qui débordent, arrondis mélangés.

## Feuille de route et preuves d'acceptation

| ID | Comportement à obtenir | Preuve d'acceptation |
|---|---|---|
| DG01 | Kit de marque au premier usage : logo, couleurs, polices, appliqués automatiquement à tout nouveau design | Un nouveau design sort aux couleurs et polices du client sans réglage manuel |
| DG02 | Modèles aux formats réseaux sociaux et impression, dessinés par Sklubot | Chaque format exporte à la bonne taille en pixels ou en millimètres |
| DG03 | Redimensionnement multi-formats : un design décliné en plusieurs tailles, avec réagencement des éléments | Un post carré devient story et bannière sans élément coupé |
| DG04 | Génération et retouche d'images par un fournisseur configurable, avec coût affiché avant lancement | Coût montré, accord demandé, image placée dans le design |
| DG05 | Suppression d'arrière-plan sur une image importée | Un produit détouré garde ses bords nets sur fond transparent |
| DG06 | Import depuis la bibliothèque des bots et depuis Créations | Une image produite par un bot se place sans téléchargement manuel |
| DG07 | L'agent propose 3 versions modifiables à partir d'une demande, dans la charte, jamais publiées seul | 3 brouillons créés ; aucun export ni publication automatique |
| DG08 | Styles réutilisables (couleurs, textes) et composants simples réutilisés d'un design à l'autre | Changer un style met à jour tous les designs qui l'utilisent |
| DG09 | Historique des versions avec retour en arrière | Une version antérieure se restaure sans perte de la version actuelle |
| DG10 | « Programmer dans Social Studio » depuis l'export, média déjà attaché | L'export arrive dans un brouillon social sans nouvel envoi de fichier |

## Règles

- **Indépendance commerciale :** aucun modèle graphique, icône, police ou image d'un concurrent ; les polices proposées doivent avoir une licence qui permet l'usage commercial et l'intégration.
- Les systèmes Open Design gardent leur attribution Apache-2.0.
- Ne pas reprendre : noms de fonctions, mise en page des panneaux, textes d'aide de Penpot ou de Canva.
