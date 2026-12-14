# VIDEO STUDIO PRO — Cahier de maquettes et recette FIN03
Version 1.0 — 13 décembre 2026 — spécification à implémenter, non preuve de réalisation.
## Périmètre
Une seule application, un seul projet, un seul moteur de commandes. Préserver la DA SKLUBOT, les tokens, compagnons et moteurs existants. Références fonctionnelles : cinq captures CapCut du propriétaire (barre basse défilante, sous-menu texte, ajout son/texte, playhead centré, aperçu 16:9 dans écran portrait, export haut droit); Premiere/DaVinci pour opérations avancées. Ne pas copier publicité, marque, icônes propriétaires. Les captures contiennent du contenu SKLUBS : ne pas les publier dans le dépôt public ni les indexer. Les maquettes ci-dessous sont spécifications filaires normatives, pas des captures du produit ni une validation artistique.
## Reprise
Lire CLAUDE.md, docs/STUDIO-VIDEO.md, StudioTimeline.tsx, useStudioPhoneTimeline.ts, studioTimelineEdit.ts, studioTimelineOps.ts. Réconcilier #146, #127, #129, #147, #149, #158, #171, #177, #180 et FIN03; vérifier l'état au HEAD exact avant toute modification. Ne pas fusionner en bloc les branches historiques. Aucun second moteur.
## Gabarit mobile normatif
Référence 390×844 CSS px, safe areas dynamiques; contenu entre insets. Header 56 px; toolbar basse 76 px + inset; transport 44 px; règle 28 px; pistes 48–64 px (vidéo 64); zone aperçu et timeline flex avec séparateur ajustable. En portrait viser aperçu 42–55% de l'espace utile, timeline 30–42%, reste contrôles; si manque d'espace, réduire aperçu avant de réduire cibles tactiles. 44×44 CSS px minimum pour actions, espacement 8 px, texte 12–14 px, labels accessibles, focus visible, contrastes WCAG AA cible. Pas de défilement horizontal du document; seulement toolbar et timeline. Aperçu contain par défaut, fond neutre issu des tokens existants, aucun étirement. Safe areas, clavier, orientation, Dynamic Type; toolbar fixe au-dessus de l'inset. À 320 px garder fermer, lecture, export et retour; autres actions dans overflow accessible. Sheet 35–65% hauteur, état étendu possible; ne pas masquer bouton confirmer. Ne pas créer de nouvelle palette; Claude Design doit récupérer les valeurs réelles.
## Interactions communes
Tap sélectionne; tap vide désélectionne. Timeline : glisser horizontalement sur fond pour scrubbing, vertical pour pistes, pinch ancré au temps médian, drag clip après seuil 8 px ou appui long 250 ms (valeurs initiales à qualifier), poignées trim dédiées; pointer capture uniquement durant geste, annuler sur pointercancel; clavier/lecteur ne déclenchent pas drag. Playhead central en mode défilement, temps 0 accessible via marge; snap désactivable, seuil 8 px, conversion en temps selon zoom; scrub suspend lecture et reprend seulement si lecture initialement active. Une interaction continue = une transaction undo; preview locale, validation atomique au relâchement; échec restaure état confirmé. Retour sheet annule brouillon non appliqué, sauf autosave explicite signalé. Undo/redo, sélection, scroll, zoom et playhead conservés au retour. Aucune action inactive sans explication; afficher capacité non disponible et raison, pas de faux bouton. Toutes les opérations partagent le contrat existant video_studio_edit/catalog; vérifier identifiants réels.
## Barre basse (ordre)
Modifier | Son | Texte | Effets | Superposition | Légendes | Filtres | Ajuster | Stickers | Médias IA | Avatar IA | Format | Arrière-plan | Animation | Couleur. Défilement horizontal, position conservée. Sous-menu Texte : retour, Ajouter du texte, Légendes automatiques, Stickers, Dessiner, Modèles de texte, Texte en audio, Paroles automatiques. Si outil non supporté, raison et chemin alternatif qualifié. Pas de promotion commerciale dans la timeline.
## Navigation
S01 → S02/S04; S02 → S03/S04; S03 → S04; S04 → S05–S26/S33 via contexte; S04 → S27 → S28 → S29; S30 accessible depuis chaque échec. S31/S32 sont adaptations du même état. Fermer un panneau retourne à S04 sans perdre sélection. Retour système ferme d'abord sheet, puis projet après sauvegarde ou avertissement.
## Écrans — contrat individuel
Chaque ligne décrit la maquette à produire, ses interactions et sa recette spécifique. Claude Design doit livrer pour chaque écran un frame nommé Sxx, les variantes vide/chargement/erreur/indisponible pertinentes et les composants annotés; Claude Code doit relier le frame à un test et une capture réelle.

### S01 — Accueil projets (P0)
- **Disposition :** En-tête Studio, Nouveau, recherche; grille/liste de projets avec miniature, durée, date, statut; menu projet.
- **Interactions :** Nouveau → S02; ouvrir → S04; renommer/dupliquer; supprimer avec confirmation; filtre sans perte de sélection.
- **Recette :** Projet créé une fois malgré double tap; réouverture même révision; aucune fuite entre comptes.
- **Preuves :** frame S01, capture avant/après, test S01 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S02 — Nouveau projet (P0)
- **Disposition :** Sheet format 9:16/16:9/1:1/4:5, nom facultatif, importer/créer avec IA; retour.
- **Interactions :** Choix format puis import ou projet vide; annuler sans créer de brouillon parasite.
- **Recette :** Ratio exact; projet vide éditable; aucun appel IA implicite.
- **Preuves :** frame S02, capture avant/après, test S02 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S03 — Bibliothèque et import (P0)
- **Disposition :** Onglets appareil/bibliothèque du bot/projet; grille miniatures, sélection numérotée, progression, bouton Ajouter.
- **Interactions :** Sélection multiple ordonnée; import reprenable si disponible; annuler/retry par fichier; média incompatible explicite.
- **Recette :** MOV H264, MP4, WebM selon capacités; original intact; ordre conservé; échec partiel ne perd pas les succès.
- **Preuves :** frame S03, capture avant/après, test S03 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S04 — Montage principal (P0)
- **Disposition :** Topbar fermer/titre/état/qualité/export; aperçu; commandes lecture/undo/redo; règle; playhead central; piste principale; + son/+ texte; toolbar basse.
- **Interactions :** Tap clip → S05; tap vide désélectionne; scroll temporel; pinch zoom; play/pause; ajout à la tête ou fin selon action explicite.
- **Recette :** Aucune barre du chat; ratio sans déformation; écran 320 px sans overflow global; timeline et aperçu synchrones.
- **Preuves :** frame S04, capture avant/après, test S04 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S05 — Clip vidéo sélectionné (P0)
- **Disposition :** Contour sélection, poignées, toolbar Retour/Scinder/Volume/Vitesse/Animation/Recadrer/Dupliquer/Supprimer.
- **Interactions :** Scinder au playhead; trim par poignées avec snap; déplacer par appui puis drag; suppression confirmée si destructive pour structure.
- **Recette :** Coupe conserve source et durée totale; undo restaure exactement; limites source respectées; annuler drag ne modifie rien.
- **Preuves :** frame S05, capture avant/après, test S05 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S06 — Montage avancé (P1)
- **Disposition :** Sélecteur outil ripple/roll/slip/slide, verrou piste, lien audio/vidéo, sélection multiple.
- **Interactions :** Ripple décale clips concernés; roll préserve durée globale; slip change in/out sans déplacement; slide conserve durée clip; aperçu delta.
- **Recette :** Tests fixtures avec voisins, chevauchements, pistes verrouillées et audio lié; pas de pertes silencieuses.
- **Preuves :** frame S06, capture avant/après, test S06 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S07 — Audio bibliothèque (P0)
- **Disposition :** Onglets import/extrait/voix off/musique bot; lecteur de préécoute; ajouter.
- **Interactions :** Préécouter sans modifier; ajouter crée piste; extraire conserve vidéo; enregistrer après permission micro.
- **Recette :** Refus micro géré; préécoute arrêtée en quittant; audio source non écrasé.
- **Preuves :** frame S07, capture avant/après, test S07 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S08 — Mixage audio (P0)
- **Disposition :** Forme d'onde, volume, mute/solo, fondus, balance si supportée, points volume; panneau avancé EQ/compresseur.
- **Interactions :** Slider préécoute; appliquer une transaction; déplacer points en temps source; solo temporaire explicite.
- **Recette :** Export vérifié sur deux pistes; aucune saturation non signalée; annulation courbe; distinction mute/solo export.
- **Preuves :** frame S08, capture avant/après, test S08 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S09 — Texte et titres (P0)
- **Disposition :** Retour, Ajouter texte, modèles, stickers, dessin, texte vocal; éditeur texte/police/couleur/contour/position.
- **Interactions :** Ajouter au playhead; modifier sur canvas; poignée durée; clavier ne masque pas validation.
- **Recette :** Texte éditable après réouverture; polices de repli explicites; export même placement.
- **Preuves :** frame S09, capture avant/après, test S09 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S10 — Sous-titres (P0)
- **Disposition :** Langue, source audio, générer; progression; liste segmentée avec timecode; styles; SRT/VTT.
- **Interactions :** Transcrire à la demande; tap ligne seek; corriger timing/texte; style global ou segment; annuler génération.
- **Recette :** Aucun faux sous-titre si silence; texte et timings persistés; export incrusté et fichier vérifiés.
- **Preuves :** frame S10, capture avant/après, test S10 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S11 — Stickers et dessin (P1)
- **Disposition :** Bibliothèque autorisée, recherche, aperçu, canvas dessin, couleur/épaisseur.
- **Interactions :** Ajouter calque; déplacer/scale; dessiner avec undo; supprimer trait.
- **Recette :** Licence ressources; overlay indépendant; aucune perte en changeant de menu.
- **Preuves :** frame S11, capture avant/après, test S11 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S12 — Transitions (P0)
- **Disposition :** Tap jonction; catalogue avec aperçus; durée; appliquer ici/partout.
- **Interactions :** Prévisualiser sans commit; appliquer; retrait; clamp selon handles sources.
- **Recette :** Durée valide; coupe son/image cohérente; export correspond à aperçu.
- **Preuves :** frame S12, capture avant/après, test S12 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S13 — Effets et filtres (P1)
- **Disposition :** Catégories, miniatures, intensité, pile effets, avant/après.
- **Interactions :** Prévisualiser; appliquer; réordonner; masquer/retirer; réglages contextuels.
- **Recette :** Effets réellement supportés seulement; pile persistée; rendu identique dans tolérance.
- **Preuves :** frame S13, capture avant/après, test S13 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S14 — Ajuster / couleur (P1)
- **Disposition :** Exposition, contraste, saturation, température, ombres; reset; onglet avancé courbes/LUT/scopes.
- **Interactions :** Slider preview; appliquer; copier réglages explicitement; import LUT validé.
- **Recette :** Réglage neutre sans altération; valeurs limites testées; LUT invalide refusée.
- **Preuves :** frame S14, capture avant/après, test S14 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S15 — Superposition / calques (P0)
- **Disposition :** Ajouter overlay, pistes empilées, ordre, opacité, fusion; sélection directe dans aperçu.
- **Interactions :** Drag position/scale; modifier in/out; déplacer ordre; verrouiller.
- **Recette :** Ordre rendu stable; piste principale intacte; sélection correcte sur overlap.
- **Preuves :** frame S15, capture avant/après, test S15 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S16 — Masques et incrustation (P1)
- **Disposition :** Forme, position, douceur, inversion si supportée; couleur fond/pipette/tolérance.
- **Interactions :** Détecter fond sur frame; ajuster preview; appliquer; reset.
- **Recette :** Fond complexe non promis; limites validées; transparence export conforme.
- **Preuves :** frame S16, capture avant/après, test S16 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S17 — Animation / images clés (P1)
- **Disposition :** Diamant, liste keyframes, propriété, valeur, interpolation, entrée/sortie/boucle.
- **Interactions :** Ajouter au playhead; déplacer; supprimer; aperçu scrub; courbe si supportée.
- **Recette :** Interpolation déterministe; aucune clé hors clip; undo; export aux mêmes frames.
- **Preuves :** frame S17, capture avant/après, test S17 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S18 — Vitesse et temps (P0)
- **Disposition :** Vitesse constante; conserver hauteur audio si disponible; onglet courbe/arrêt/inverse si qualifié.
- **Interactions :** Modifier vitesse avec durée affichée; appliquer; recalculer temps source; avertir si manque de support.
- **Recette :** Audio sync; mapping temps testé; pas de promesse speed ramp sans moteur.
- **Preuves :** frame S18, capture avant/après, test S18 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S19 — Format / fond / transformation (P0)
- **Disposition :** Ratios, fit/fill, recadrage, rotation, miroir, fond couleur/image/flou; zones sûres.
- **Interactions :** Changer format sans écraser original; pinch preview uniquement en mode transform; reset.
- **Recette :** 9:16/16:9/1:1/4:5; export résolution exacte; textes restent accessibles.
- **Preuves :** frame S19, capture avant/après, test S19 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S20 — Médias IA / avatar (P1)
- **Disposition :** Prompt, média source, fournisseur/capacité, coût, durée, résultat, ajouter.
- **Interactions :** Autoriser transfert/coût avant appel; annuler tâche; préécouter/voir résultat; insérer explicitement.
- **Recette :** Aucun appel payant implicite; provenance; aucune fausse génération; indisponible motivé.
- **Preuves :** frame S20, capture avant/après, test S20 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S21 — Assistant réalisateur (P0)
- **Disposition :** Sheet rétractable, prompt/voix si disponible, sélection ciblée, historique, plan proposé et diff.
- **Interactions :** Analyser → proposition → appliquer/annuler; sélection scope; conflit révision → rebase ou rejet.
- **Recette :** Bot et UI même moteur; transaction idempotente; modifications réversibles; aucun accès autre bot.
- **Preuves :** frame S21, capture avant/après, test S21 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S22 — Dérushage / montage texte (P1)
- **Disposition :** Transcript timecodé, sélection passages, propositions silence, aperçu avant/après.
- **Interactions :** Sélectionner passages; appliquer plan; conserver original; modifier manuellement.
- **Recette :** Aucun silence coupé sans accord selon mode; mapping mots/source correct; undo complet.
- **Preuves :** frame S22, capture avant/après, test S22 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S23 — Motion design (P1)
- **Disposition :** Catalogue compositions, preview, paramètres éditables, durée, statut moteur.
- **Interactions :** Ajouter composition isolée; éditer paramètres; rendre; fallback explicite.
- **Recette :** Pas de code arbitraire serveur principal; polices/assets épinglés; export frame déterministe.
- **Preuves :** frame S23, capture avant/après, test S23 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S24 — Tracking et retouche IA (P2)
- **Disposition :** ROI, suivi, état perte de cible, masque, capacité matériel.
- **Interactions :** Choisir zone; lancer; vérifier points; corriger; ne pas inventer points manquants.
- **Recette :** Occlusion signalée; résultats bornés; coût et ressources contrôlés.
- **Preuves :** frame S24, capture avant/après, test S24 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S25 — Multicaméra (P2)
- **Disposition :** Sources synchronisées, angle actif, aperçu et boutons angles.
- **Interactions :** Aligner audio/timecode si moteur; commuter au playhead.
- **Recette :** Décalage mesuré; édition non destructive; indisponible si moteur absent.
- **Preuves :** frame S25, capture avant/après, test S25 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S26 — Versions et commentaires (P0)
- **Disposition :** Révision active, historique, statut sauvegarde, duplication, commentaires si support.
- **Interactions :** Comparer/restaurer copie; conflit visible; retour projet sans perte.
- **Recette :** Restauration ne détruit pas historique; concurrence bot/client testée.
- **Preuves :** frame S26, capture avant/après, test S26 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S27 — Export configuration (P0)
- **Disposition :** Ratio/résolution/FPS/codec/qualité, estimation si mesurée, destination; bouton Exporter.
- **Interactions :** Sélection capacités réelles; snapshot révision; lancer une fois; avertir manque stockage.
- **Recette :** 720p/1080p si qualifiés; UHD et upscale IA jamais confondus; paramètres export vérifiés.
- **Preuves :** frame S27, capture avant/après, test S27 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S28 — Rendu en cours (P0)
- **Disposition :** Progression réelle ou indéterminée, file, annuler, fermer, retry.
- **Interactions :** Fermer puis rouvrir; annuler job; reprise après redémarrage selon moteur; retry idempotent.
- **Recette :** Job persistant; état terminal fiable; aucun doublon; pas de pourcentage fictif.
- **Preuves :** frame S28, capture avant/après, test S28 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S29 — Export terminé / Social (P0)
- **Disposition :** Aperçu fichier, taille/durée, télécharger, bibliothèque, transférer Social Studio.
- **Interactions :** Lire MP4; partage natif si dispo; transfert sans publication automatique.
- **Recette :** FFprobe + décodage; vidéo accessible au propriétaire uniquement; publication séparée autorisée.
- **Preuves :** frame S29, capture avant/après, test S29 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S30 — Erreurs et récupération (P0)
- **Disposition :** Bannière hors ligne, sauvegarde locale si support, retry, conflit, média absent, quota; diagnostic.
- **Interactions :** Reconnexion; restaurer dernier commit; relier média; retry sans perte.
- **Recette :** Aucune fausse confirmation; erreurs accessibles; aucune perte de modification confirmée.
- **Preuves :** frame S30, capture avant/après, test S30 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S31 — Tablette / paysage (P0)
- **Disposition :** Aperçu gauche ou centre, inspecteur droit, timeline basse redimensionnable; toolbar contextuelle.
- **Interactions :** Rotation conserve lecture/selection/zoom; ouvrir panneau sans cacher commandes essentielles.
- **Recette :** 768x1024 et 844x390; pas de débordement; clavier externe et tactile.
- **Preuves :** frame S31, capture avant/après, test S31 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S32 — Desktop professionnel (P0)
- **Disposition :** Bibliothèque gauche, viewer centre, inspecteur droit, timeline bas; panneaux redimensionnables.
- **Interactions :** Drag média, raccourcis espace/undo/redo/coupe selon mapping; clavier hors champs texte; multi-select.
- **Recette :** 1280x720 et 1920x1080; mouse/keyboard; mêmes opérations et projets mobile.
- **Preuves :** frame S32, capture avant/après, test S32 sur moteur réel, résultat PASS/FAIL/BLOCKED.

### S33 — Couverture et marque (P1)
- **Disposition :** Frame picker, image importée, texte/logo, zones sûres; aperçu.
- **Interactions :** Choisir frame sans déplacer montage; enregistrer couverture séparée; appliquer modèle marque.
- **Recette :** Couverture exportée séparément; logo privé; timeline inchangée.
- **Preuves :** frame S33, capture avant/après, test S33 sur moteur réel, résultat PASS/FAIL/BLOCKED.
## Critères transversaux (bloquants P0)
- G01 : projet fixture synthétique 79 s, 3 rushs, 2 voix, musique, titres, légendes et overlay; aucun contenu SKLUBS privé.
- G02 : 320×568, 390×844, 430×932, 844×390, 768×1024, 1280×720, 1920×1080; iPhone/Android physiques requis pour réception; Safari/Chrome et shells natifs. Simulateur ≠ appareil physique.
- G03 : mesure p95 réponse interaction <100 ms, ouverture cache <2 s, timeline cible 60 FPS, lecture proxy 30 FPS sur fixture et matériel documentés; rapport dropped frames, RAM, CPU, taille média, versions. Objectifs à qualifier, pas résultats.
- G04 : synchro audio/vidéo à une frame max sur fixture CFR; VFR et rotation MOV normalisés; horloge unique; comparaison frames export/preview aux coupes, titres, effets, keyframes; seuils pixel documentés, pas de fausse égalité entre codecs.
- G05 : sauvegarde confirmée <2 s cible sur réseau de référence; offline et redémarrage sans perte confirmée; double clic, retry, conflits bot/UI; révision export immuable.
- G06 : 2 comptes, 2 bots, ACL testées sur sources, proxies, exports, jobs et commentaires; URL/chemins validés; sandbox des compositions; aucune donnée SKLUBS dans mémoire collective/Deep Scanner.
- G07 : quota CPU/RAM/disque, Resource Guardian, export interrompu/repris, annulation et libération ressources; priorité au chat; zéro dépense externe non autorisée.
- G08 : 100% des commandes visibles reliées à opération qualifiée ou état indisponible explicite; registre 30 familles, identifiant, UI, API, moteur, paramètres, undo, coût, compatibilité, preuve. Ne pas compter paramètres comme outils indépendants pour gonfler le résultat.
- G09 : tests e2e réels avec assertions sur projet et export MP4 H264/AAC (FFprobe + décodage), pas seulement snapshots ou compilation; tests i18n et accessibilité.
- G10 : non-régression des autres studios, navigation et anciennes versions projet. Aucun merge/deploy sans réception autorisée.
## Livrables des agents
Claude Design : frames haute fidélité 33 écrans + variantes, composants et tokens originaux, flow, redlines, cibles tactiles; revue propriétaire avant modification artistique. Claude Code : inventaire des outils existants, mapping écran→composant→commande→test, implémentation incrémentale, migrations additives si nécessaires, preuves CI par SHA, vidéo de manipulation sur appareils réels. QA : matrice PASS/FAIL/BLOCKED avec raison, captures réelles, métriques, export fixture, test isolation et rollback.
Ordre : P0 d'abord, P1 récupérer et raccorder ce qui existe, P2 uniquement si moteur qualifié et sans retarder la sortie. Aucun élargissement de produit; ne pas masquer les fonctions historiques fonctionnelles. Pas de nouveaux achats. 
