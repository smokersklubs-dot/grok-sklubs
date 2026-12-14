# Moteur vocal des compagnons — plan de réalisation et d’amélioration continue

> **Mise en œuvre GitHub du 14 décembre 2026.** Ce document conserve la conception complète et l’audit
> initial. Le [dossier de réalisation](INTERNAL-VOICE-ENGINE.md) et le [bilan de qualification](IMPLEMENTATION-VALIDATION.md)
> indiquent ce qui est codé, testé ou restant dans le candidat. Les sections d’audit ci-dessous sont datées de
> leur commit : elles ne décrivent pas une production déjà livrée. Pocket TTS est maintenant raccordé comme
> moteur interne ; OmniVoice est conservé uniquement en laboratoire désactivé, ses poids étant CC-BY-NC.


**État du plan : 14 décembre 2026 — Europe/Paris. Mise à jour : multivoix à partir de la voix originale de l’utilisateur, puis langues en phase 2.**

Ce document répond au besoin d’une conversation française naturelle, réactive, personnalisable et commercialisable. Il reprend la boucle du schéma fourni : Apprendre, Construire, Mesurer, Analyser, Optimiser. Il distingue les capacités vérifiées, les propositions de conception et les résultats encore à obtenir. Le nom commercial définitif de l’application reste à choisir ; les chemins techniques existants sont conservés.

## 1. Décision proposée

Conserver le moteur de conversation existant et lui ajouter une qualification vocale mesurée, des profils de voix versionnés et une optimisation réversible. Employer Higgsfield pour la création de contenus et de voix dans son environnement, selon ses droits. Sélectionner séparément le moteur qui prononcera les réponses en continu dans l’application.

**Décision de l’utilisateur désormais acquise : sa propre voix est la source choisie pour créer plusieurs variantes masculines et féminines, graves ou aiguës, avec différents tons. La première phase porte sur ces identités en français ; l’extension aux langues vient ensuite.** Le fichier vocal original n’a pas encore été fourni. Le protocole correspondant est détaillé en section 18.

La valeur du produit vient de l’ensemble : écouter, comprendre, répondre utilement, parler naturellement, s’interrompre, reprendre correctement, conserver les préférences autorisées et exécuter les actions du compagnon avec les contrôles existants. Un beau fichier audio ne démontre pas à lui seul ces capacités.

Premier choix à comparer : Pocket TTS pour une exécution CPU ; Qwen3-TTS pour la personnalisation ; Kokoro comme référence économique déjà raccordée ; ElevenLabs déjà présent comme point de comparaison avec une offre hébergée. Ces choix restent des candidats tant que les essais français sur le matériel cible ne sont pas exécutés.

## 2. Higgsfield : ce qui est confirmé

L’aide officielle décrit Audio → Create custom voice → Add Voice. L’utilisateur peut enregistrer ou importer un échantillon MP3/WAV, créer une voix réutilisable et la sélectionner pour de nouvelles générations. La voix doit être la sienne ou être utilisée avec autorisation. Les sorties peuvent être téléchargées. [H1, H2]

**Complément de vérification :** une aide plus précise confirme aussi la création par description dans Seed Audio, suivie de la sauvegarde du résultat sélectionné comme voix personnalisée. Ce parcours reste dans Higgsfield. Son exemple utilise aucune référence ; il ne démontre donc pas une transformation fidèle du même original en toutes les identités masculines et féminines demandées. [H8]

| Besoin | Conclusion vérifiée | Conséquence pour le produit |
| --- | --- | --- |
| Créer une voix depuis un enregistrement | Disponible dans l’interface | Utile pour essais créatifs, narrations et personnages |
| Concevoir une nouvelle identité par description | Parcours Seed Audio documenté, avec sauvegarde comme voix personnalisée | Utile pour la conception ; filiation avec la voix source non garantie |
| Réutiliser cette voix dans Higgsfield | Disponible | Catalogue de créations dans cet environnement |
| Exporter un fichier audio | Disponible | Le fichier peut être intégré selon les conditions applicables |
| Exporter les poids ou un profil vocal portable | Non documenté dans les sources consultées | Ne pas prévoir une importation automatique du clone dans un autre moteur |
| Générer via les outils audio du connecteur | Catalogue audio observé dans cette session | Générations par tâches, sans preuve de conversation duplex |
| API publique de conversation vocale en continu | Non identifiée dans les sources consultées | Choisir un moteur temps réel distinct pour l’application |

L’aide API distingue le catalogue du site et celui de l’API publique. Elle indique que cette dernière n’offre pas de modèles audio autonomes ; la documentation décrit des tâches asynchrones. Le catalogue audio observé dans le connecteur ne contredit pas cette séparation des produits. Il ne prouve pas une API de conversation avec interruptions. [H3, H4]

### Droits : le point déterminant pour l’entraînement

L’usage commercial des sorties est permis sous les conditions applicables. Les conditions générales, notamment le §5.2(iv), restreignent leur utilisation pour entraîner, affiner, distiller ou transférer des connaissances vers d’autres systèmes IA, sauf exception applicable ou autorisation écrite. Un audio exportable n’est donc pas automatiquement un corpus d’entraînement autorisé. L’utilisation comme référence de clonage externe sans modification des poids n’est pas assez clairement autorisée pour en faire une dépendance du projet. [H5, H6]

Cette réserve sur les usages externes ne doit pas interdire le parcours interne que Higgsfield documente lui-même : génération Seed Audio, sauvegarde comme custom voice et réutilisation dans ElevenLabs au sein de Higgsfield. [H8]

**Source recommandée pour une voix propre : un enregistrement humain original autorisé, conservé indépendamment des générations des fournisseurs.** Ce master pourra être utilisé dans les moteurs compatibles et selon les droits accordés. Une licence de modèle, une licence de code et les droits sur la voix sont des éléments différents.

Pour une activité d’agrégateur, les conditions API demandent aussi une application apportant une fonctionnalité substantielle et encadrent la revente de l’accès aux services. Il faut vérifier le contrat réellement utilisé avant de vendre un simple accès sous une autre marque. [H7]

## 3. Moteurs et références à comparer

| Candidat | Rôle proposé | Capacités et licences vérifiées | Point restant |
| --- | --- | --- | --- |
| Pocket TTS | Voix locale principale sur CPU | Français, clonage, fragments audio ; code MIT et poids CC-BY-4.0 ; état vocal exportable propre au moteur | Mesurer qualité française, charge et concurrence réelles |
| Qwen3-TTS | Voix personnalisées et studio interne | Base pour clonage ; VoiceDesign pour description ; checkpoints cités sous Apache-2.0 | Choisir checkpoint, serveur et matériel après essai |
| Kokoro-82M | Référence économique et solution de repli | Poids Apache-2.0 ; voix française ff_siwis ; génération par segments | Audition française ; catalogue limité ; pas de clonage direct officiel établi |
| ElevenLabs existant | Comparaison hébergée | Adaptateur présent dans le candidat de l’application | Mesure réelle, droits et coûts du compte utilisé |

Sources et liens exacts : [M1–M8]. Le streaming Qwen est documenté par vLLM-Omni ; le mode WebSocket « commitment » est limité au chinois et à l’anglais. Pour le français, qualifier la segmentation et le mode appropriés, ainsi que l’annulation de la requête active. [M6]

Le dépôt Chatterbox annonce l’arrêt de sa maintenance depuis août 2026. Il peut rester un essai secondaire, mais n’est pas le socle prioritaire recommandé pour un nouveau service suivi. [M9]

### Voix sans achat de licence à auditionner

- **Kokoro ff_siwis** : voix française documentée, avec renvoi de provenance SIWIS. Vérifier les mentions d’attribution à conserver. [M7, M8]
- **Voix françaises CML de Kyutai** : références annoncées sous CC-BY-4.0. [M3]
- **Enregistrements Kyutai explicitement CC0** : sélectionner les fichiers concernés dans les dons et enregistrements propres ; conserver la provenance exacte. Le fichier developpeuse-3.wav appartient au dossier de voix du site Unmute. [M3]
- **Enregistrements réalisés pour les compagnons** : option privilégiée pour une identité distinctive et des droits définis dès le départ.

Le catalogue Kyutai contient aussi des sources Expresso et EARS non commerciales. Il faut autoriser les fichiers individuellement, jamais tout un dossier de modèles par défaut. Une voix librement disponible n’est pas nécessairement exclusive ni adaptée au rendu recherché. Le calcul et l’exploitation restent payants même sans redevance de licence par minute.

## 4. Architecture à raccorder au produit existant

### Parcours de conversation

1. Le client ouvre une session vocale authentifiée du compagnon existant.
2. La capture applique le traitement audio disponible, transmet la voix et expose un état clair du microphone.
3. La détection de parole et de fin de tour distingue une pause, une hésitation et une interruption.
4. La reconnaissance produit le texte nécessaire au moteur conversationnel.
5. Le compagnon utilise ses instructions, sa mémoire autorisée et ses outils actuels.
6. La synthèse prononce progressivement des segments linguistiques cohérents.
7. Le client lit dans l’ordre ; l’animation réagit au son réellement en lecture.
8. Une interruption invalide les segments restants, arrête la lecture et annule les traitements devenus inutiles.

Le texte demeure la trace d’échange dans les conditions de confidentialité du produit. Les autorisations d’action restent celles du compagnon ; la voix ne donne pas une permission supplémentaire pour acheter, publier ou envoyer.

### Services nécessaires

| Fonction | Raccordement à privilégier | Nouvelle dépense ou outil systématique ? |
| --- | --- | --- |
| Identité, sessions, compte, droits | Serveur actuel | Réutilisation |
| Mémoire et préférences | Structures actuelles, avec contrôles cohérents | Réutilisation |
| STT et TTS | Adaptateurs existants, puis un candidat local | Selon le moteur choisi |
| Transport audio applicatif | Parcours natif actuel ; évaluer WebRTC seulement si une limite concrète l’exige | Aucun achat automatique |
| Réglages et choix de voix | Écran du compagnon existant | Extension ciblée |
| Mesures et comparaison | Centre d’évaluation existant | Calcul local possible |
| Facturation et plafond | Compteurs actuels complétés pour la voix | Développement nécessaire |
| Masters et preuves consenties | Stockage privé avec durée de conservation | Volume limité et budgété |
| Appels à des numéros | Passerelle téléphonique distincte, pays et contrat à qualifier | Coût télécom séparé |
| Vidéo et musique préparées | Studio créatif / Higgsfield selon droits | Génération séparée de la conversation |

La conversion de voix en direct est une capacité distincte : elle transforme une voix entrante. Pour un compagnon qui répond à une demande, la synthèse vocale suffit. Ajouter un convertisseur après chaque réponse n’est utile que si un besoin esthétique démontré justifie sa charge et son délai.

## 5. Les fonctions qui font une expérience haut de gamme

### Écoute et tour de parole

- Reconnaître le français parlé, les nombres, dates, montants et noms propres.
- Attendre lors d’une hésitation raisonnable et accepter une correction.
- Permettre l’interruption pendant que le compagnon parle.
- Éviter qu’un haut-parleur soit pris pour la voix de l’utilisateur.
- Signaler clairement une coupure, un micro indisponible ou une sortie audio changée.

### Réponse et identité vocale

- Commencer par une réponse utile et courte quand la demande s’y prête.
- Garder une identité vocale stable entre les segments et les sessions.
- Respecter débit, pauses, prononciation et intensité choisis.
- Synchroniser les états du compagnon avec l’écoute et la lecture réelle.
- Continuer une tâche longue en arrière-plan avec un compte rendu honnête de son état.

Un son d’attente peut indiquer que la demande a été reçue. Il ne compte pas comme première réponse utile et ne doit pas servir à embellir les mesures de latence.

### Fiabilité et reprise

- Ne pas rejouer une réponse ancienne après interruption ou reconnexion.
- Borner les files et la mémoire quand un client ou fournisseur ralentit.
- Annuler les requêtes devenues inutiles ; distinguer arrêt audible et arrêt effectif du calcul facturé.
- Définir le comportement en cas de réseau faible, Bluetooth reconnecté ou application en arrière-plan.
- Tester la compatibilité des modes de repli avec la voix et le budget du compte.

## 6. Traduction du schéma d’évolution continue

| Étape | Travail concret | Résultat conservé | Contrôle de passage |
| --- | --- | --- | --- |
| Apprendre | Recueillir une préférence explicite ou un défaut reproductible | Préférence personnelle ou ticket d’amélioration | Origine et droit de conservation connus |
| Construire | Préparer une configuration candidate | Version de modèle, voix, lexique, segmentation et réglages | Réglage reproductible ; budget borné |
| Mesurer | Exécuter le même protocole | Essais individuels, erreurs, délais et coûts | Données manquantes visibles |
| Analyser | Comparer au profil actif dans les mêmes conditions | Gains, régressions et limites | Mesures compatibles et assez d’essais |
| Optimiser | Promouvoir un changement validé, progressivement | Version active et version de retour | Arrêt ou retour arrière si régression |

Cette boucle doit réutiliser l’évaluation, les préférences et la mémoire existantes. Elle n’exige pas un second cerveau ni une réécriture du produit.

## 7. Trois niveaux d’amélioration à distinguer

### Niveau 1 — Personnalisation

Exemples : « parle plus lentement », « laisse-moi finir », « prononce ce nom ainsi », « réponds plus brièvement ». Stocker ces informations au bon niveau : session, personne ou compagnon. Une préférence d’une personne ne modifie pas les autres clients.

La modification de débit ou de lexique n’entraîne pas les poids du modèle. La préférence doit pouvoir être corrigée ou oubliée avec les mécanismes du produit.

### Niveau 2 — Optimisation mesurée

Un défaut fréquent produit une hypothèse : trop d’interruptions prématurées, silence trop long, mots coupés ou prononciation incorrecte. Un candidat modifie une variable identifiable, puis passe le banc français, les essais d’interruption et la vérification des coûts.

Un meilleur délai ne suffit pas si l’intelligibilité ou l’identité vocale recule. Prévoir des critères distincts et un retour au profil précédent. Les mises à jour d’un fournisseur externe doivent repasser une qualification, même si son nom commercial n’a pas changé.

### Niveau 3 — Entraînement ou affinage

Il devient pertinent si un modèle compatible reste insuffisant malgré des références propres et des réglages corrects. Le mener hors des conversations en cours, sur un corpus admissible, avec un budget, une version et un jeu d’évaluation séparés.

Maintenir les exclusions du projet : pas de corpus issu des sorties OpenAI, Claude ou Anthropic ; pas de données privées SKLUBS dans une mémoire ou un entraînement collectif ; pas d’utilisation des générations Higgsfield pour un entraînement externe sans droit applicable. Le corpus de recette préparé par l’assistant reste réservé à l’évaluation.

L’amélioration du code suit également une branche, des tests et une réception. La boucle ne doit pas déployer silencieusement une réécriture de production ni lancer un entraînement payant non autorisé.

## 8. Création des voix des quatre compagnons

Les propositions ci-dessous sont une direction à auditionner, pas des voix déjà créées.

| Compagnon | Direction proposée | Points d’attention |
| --- | --- | --- |
| Cœur menthe | Chaleureux, posé, rassurant | Rester naturel, éviter la lenteur excessive |
| Boule violette | Curieux, vivant, légèrement espiègle | Garder les explications très intelligibles |
| Étoile jaune | Lumineux, clair, dynamique | Énergie régulière sans parler trop vite |
| Flamme orange | Assuré, expressif, énergique | Éviter un ton crié ou fatigant |

Préparer les variantes françaises de la voix source selon la section 18, puis attribuer les identités retenues aux compagnons. Pour chaque identité, conserver un master autorisé, la provenance, la licence ou l’autorisation, un lexique, les paramètres, des extraits de recette et la version du moteur. Une exclusivité nécessite des droits adaptés ; elle ne découle pas de l’utilisation d’un modèle gratuit.

Pour la capture, viser une pièce calme, une distance stable et un enregistrement propre sans musique ni réverbération ajoutée. La durée utile dépend du modèle et du type d’adaptation. Commencer par un échantillon de qualification ; commander un corpus plus long seulement si le pilote établit le besoin.

Pour un affinage, séparer les enregistrements de préparation, de validation et de test. Conserver un jeu indépendant avec nombres, dates, noms, questions, phrases courtes et longues, ainsi que les styles nécessaires. Ne pas mesurer la progression uniquement sur les phrases déjà utilisées pour l’entraînement.

## 9. Mesures et critères de réception

Les valeurs ci-dessous sont des **objectifs proposés**, déjà cohérents avec le protocole de recette du candidat. Elles ne décrivent pas une performance obtenue et ne prouvent pas une équivalence avec Grok.

| Critère | Objectif pilote proposé | Méthode |
| --- | --- | --- |
| Première réponse utile, médiane | Au plus 1,2 seconde | Fin réelle de parole → premier contenu pertinent entendu |
| Première réponse utile, p95 | Au plus 2,5 secondes | Même mesure ; afficher le nombre d’essais |
| Arrêt audible après interruption, p95 | Au plus 300 ms | Enregistrement acoustique avec une horloge commune |
| Audio ancien qui reprend | Zéro dans la recette | Interruptions et reconnexions |
| Erreurs nominales non résolues | Zéro dans la recette | Afficher tous les échecs et exclusions |
| Intelligibilité et confort | Moyenne au moins 4/5 | Au moins trois évaluateurs francophones |
| Entités critiques | Toutes les valeurs attendues correctement restituées | Noms, nombres, montants, dates ; score distinct du texte global |
| Coût | Toutes les unités facturables connues | Réconciliation après chaque appel |

Le protocole prévoit au moins 30 tours nominaux, 10 interruptions supplémentaires, des démarrages à froid et les reprises pertinentes, par configuration. Une petite recette permet une première décision ; une promesse commerciale exige aussi des essais prolongés et en charge.

Séparer les cohortes : moteur, voix, version, client, matériel, route audio, réseau, charge concurrente et démarrage à froid/chaud. Calculer les percentiles avec la convention documentée ; ne pas convertir un échec ou une donnée manquante en zéro milliseconde.

Les événements de réception et de programmation du son sont utiles au diagnostic. Ils ne prouvent pas le son effectivement entendu. Une compilation, un simulateur ou un événement AudioContext ne valide pas à lui seul un appel sur iPhone physique.

Mesurer séparément la reconnaissance et la synthèse. Une mauvaise transcription d’un montant peut venir du STT ; une lecture incorrecte d’un texte exact peut venir du TTS. La qualité conversationnelle exige en plus de vérifier la pertinence, la mémoire et le comportement lors d’une correction.

## 10. Premier outil interne à construire

**Étendre le centre d’évaluation existant avec un rapport vocal local.**

Le rapport doit accepter un fichier de résultats borné, vérifier son schéma et recalculer les statistiques depuis les essais individuels. Un fichier importé constitue une déclaration à contrôler, pas une attestation indépendante de performance.

Fonctions attendues :

- Afficher tentatives, réussites, échecs et mesures manquantes.
- Calculer p50/p95 et faire apparaître la taille de l’échantillon.
- Séparer les diagnostics logiciels des mesures acoustiques.
- Comparer les configurations compatibles ; expliquer les différences de conditions.
- Afficher le commit, les versions de moteurs, la provenance de voix et la couverture des coûts.
- Exporter une synthèse lisible sans téléverser les fichiers ni appeler un modèle.

Le premier lot ne doit pas contenir un bouton qui active automatiquement un fournisseur, entraîne un modèle ou change la voix de production. La promotion réversible vient lorsque la mesure est fiable.

Tests ciblés : valeurs incohérentes, import trop volumineux, essais dupliqués, percentiles, données manquantes, cohortes différentes, coût partiel, prétendue preuve physique sans mesure acoustique et absence d’appel réseau lors de l’import.

## 11. Profil vocal versionné à ajouter aux structures actuelles

Un profil relie les réglages existants à une identité technique stable. Champs proposés :

- Identifiant du profil et version ; portée utilisateur/compagnon.
- Fournisseur, checkpoint, révision, empreinte et version du serveur.
- Voix ou référence autorisée ; empreinte du master ; périmètre des droits.
- Langue, débit, paramètres d’expression et lexique de prononciation.
- Format natif, format transporté, segmentation et réglages de tour de parole.
- Résultat du banc, conditions, coût connu et limites.
- Statut candidat, validé, actif ou retiré ; version de retour.

Un identifiant de voix Higgsfield n’est pas un profil portable dans Pocket ou Qwen. Un état vocal Pocket reste propre à ce moteur. Conserver le master original et des dérivés distincts par moteur.

## 12. Audit initial du code : état avant ce lot

Copie contrôlée : branche fix/voice-streaming-fr, commit 4cfd86a3b833230472a5a17a1bbfc580ed748fb8, PR 227 en brouillon. Les constats ci-dessous portent sur ce candidat, pas sur un service déployé. [P1]

| Élément | État observé |
| --- | --- |
| Session vocale, adaptateurs STT/TTS et file de lecture | Présents dans server/src/voice |
| Envoi audio progressif et gestion de l’interruption | Correctifs présents dans le candidat |
| Débit et langue du compagnon | Préférences existantes à réutiliser |
| Mémoire et propositions de compétences | Mécanismes existants ; pas un entraînement des poids |
| Centre d’évaluation | Existant pour les missions ; schéma vocal restant |
| Diagnostics vocaux locaux | Présents, optionnels ; ne prouvent pas une mesure acoustique |
| Corpus français et protocole | Préparés ; résultats encore non exécutés |
| Compilation iOS simulateur | Étape réussie sur GitHub ; workflow encore en cours à la lecture |
| Workflow Android émulateur | Réussi ; aucune publication de release déduite |
| Réception vocale sur iPhone physique | Restante |
| Création d’une voix Higgsfield dans cette intervention | Non exécutée |
| Entraînement ou sélection finale d’une voix | Non exécuté |

### Deux correctifs nécessaires avant l’adaptation automatique

**Conservation des données.** La proposition de compétences contrôle autoCapture, mais ne reprend pas tous les contrôles noLearn et les exclusions de messages utilisés par l’apprentissage mémoire. Harmoniser ces contrôles avant d’utiliser cette passe sur des appels privés. Cela constate une lacune de contrôle, pas une fuite démontrée.

**Coût des appels.** Certains coûts Fish et Realtime sont enregistrés, mais un plafond dur couvrant l’ensemble du parcours vocal n’est pas démontré. Les mêmes points de journalisation ne couvrent pas ElevenLabs. Il faut compléter l’enregistrement, la réservation du budget et l’arrêt avant dépassement ; une écriture du coût après l’appel ne suffit pas à le plafonner.

Points d’entrée pour les agents : server/src/voice/session.ts, providers.ts, botvoice.ts, realtimecall.ts ; server/src/agent/memory.ts et skillpass.ts ; web/src/components/EvaluationCenter.tsx ; web/src/lib/evaluationReport.ts et voiceDiagnostics.ts ; docs/voice/FR-VOICE-QUALIFICATION.md et fr-benchmark.json.

## 13. Budget, ressources et rentabilité

Le serveur principal conserve les comptes, l’orchestration et les données isolées. Un moteur vocal CPU doit être essayé avec les autres charges réellement présentes. La RTX 4060 8 Go peut servir de machine d’essai, mais sa capacité à accueillir les composants simultanément reste à mesurer. Le nombre de paramètres seul ne donne ni la consommation totale de mémoire ni le nombre d’appels simultanés.

Pour chaque appel, enregistrer : minutes d’écoute, tokens du modèle conversationnel, unités TTS, durée de calcul, transport, éventuelle téléphonie, reprises et annulations facturées. Afficher la part inconnue. Les tâches d’affinage doivent disposer d’un budget séparé et ne pas concurrencer les appels clients.

Mécanisme de protection proposé : réservation atomique d’un budget par compte et session avant l’appel, limite de durée, consommation au fil de l’eau, arrêt suffisamment tôt pour tenir compte des coûts en cours et réconciliation finale. Une reconnexion ne doit pas doubler une facturation ni contourner le plafond. Les appels simultanés doivent partager le même budget disponible.

### Offres possibles après mesure

| Offre | Valeur vendue | Unité à expliciter |
| --- | --- | --- |
| Conversation standard | Accès au compagnon et quota de voix | Minutes de conversation avec règles de comptage claires |
| Voix personnalisée | Mise en place de l’identité et exploitation | Frais de création + abonnement/consommation |
| Voix hébergée premium | Fournisseur sélectionné et service de l’application | Crédits ou consommation avec plafond |
| Calcul local du client | Application, mises à jour, profils et synchronisation | Abonnement logiciel ; calcul chez le client |
| Téléphonie | Numéro et appels si disponibles | Abonnement et minutes télécom séparés |
| Narrations et avatars | Créations exportées | Crédit de production distinct du temps de conversation |

Exemple purement arithmétique, sans tarif fournisseur : pour 0,04 € de coûts variables complets par minute et 0,12 € de revenu HT par minute, la contribution est de 0,08 €, soit 66,7 % du revenu. Elle ne constitue pas un bénéfice net ; les charges fixes restent à couvrir. Le prix définitif nécessite des mesures et les contrats effectivement retenus.

## 14. iPhone, appels et avatars

La première réception porte sur une conversation dans l’application ouverte : autorisation micro, haut-parleur, écouteurs, Bluetooth, interruption, reconnexion et changements de route audio. Le candidat iOS reste un parcours de qualification ; les appels continus écran verrouillé ne sont pas établis par la compilation obtenue.

Les appels sortants vers un numéro constituent un chantier distinct : pays, numéro, coûts, prise d’appel, refus, fin d’appel, renvoi et notification. Ils doivent passer par le même compagnon et les mêmes contrôles de budget. Ne pas déduire leur disponibilité de la réussite d’une conversation dans l’application.

Pour les compagnons animés, réutiliser les états visuels existants et les synchroniser à la lecture. Les vidéos parlantes Higgsfield et la musique restent adaptées aux créations préparées. Générer une nouvelle vidéo pour chaque phrase n’est pas une dépendance nécessaire du parcours vocal continu.

## 15. Ordre de réalisation et preuves attendues

| Priorité | Livraison | Preuve de sortie |
| --- | --- | --- |
| P0 | Harmoniser les exclusions de mémoire et plafonner les appels | Tests de refus, oubli, concurrence et arrêt budgétaire |
| P1 | Ajouter le rapport vocal dans l’évaluation existante | Import local, statistiques vérifiées, échecs visibles |
| P2 | Qualifier le streaming sur téléphone réel | Essais français, interruptions, audio entendu, rapports complets |
| P3 | Comparer Pocket, Qwen et les références existantes | Même corpus et mêmes conditions ; coûts réels |
| P4 | Créer une identité vocale pilote | Master autorisé, version, auditions et droits conservés |
| P5 | Activer une optimisation de paramètres limitée | Comparaison avant/après, déploiement progressif, retour arrière |
| P6 | Affiner un modèle si le besoin est démontré | Corpus admissible, budget, test indépendant et gain réel |
| P7 | Étendre aux appels téléphoniques et offres commerciales | Recette spécifique, coûts et distribution qualifiés |

La réception met à jour les statuts à partir de preuves. Aucun pourcentage global de finition n’est déduit d’une liste de composants ou d’une compilation.

## 16. Informations encore nécessaires

**Décisions déjà précisées :** l’utilisateur choisit sa voix originale ; il veut plusieurs variantes masculines et féminines, graves et aiguës ; les langues supplémentaires arrivent dans une seconde phase.

**Décisions de produit encore ouvertes :** variantes retenues après audition, volonté d’exclusivité, ordre des langues au-delà du premier lot proposé et périmètre initial des appels téléphoniques. L’enregistrement source reste à fournir.

**Preuves techniques :** conversation française enregistrée avec autorisation, iPhone physique, matériel exact d’hébergement, charge concurrente, coûts fournisseurs et comportement réel après interruption.

**Droits :** autorisation du master vocal et périmètre de réutilisation ; licence de chaque voix et checkpoint ; contrat d’accès fournisseur pour les usages vendus. Une autorisation spécifique Higgsfield ne devient nécessaire que si le projet veut un usage que ses conditions actuelles ne permettent pas par défaut.

Ces éléments n’empêchent pas de préparer l’outil de mesure et les correctifs du socle. Ils empêchent en revanche de promettre une voix propriétaire transférable, un tarif rentable définitif ou une qualité équivalente à une référence sans essai.

## 17. Mandat opérationnel pour l’agent de développement

1. Repartir du dépôt et du dernier commit vérifiés ; contrôler les changements concurrents.
2. Conserver l’autorité du compagnon, l’interface et les préférences existantes.
3. Corriger les deux lacunes P0 sans détourner les règles de conservation ou de budget.
4. Définir le schéma des résultats vocaux à partir du protocole existant, avec états inconnus explicites.
5. Ajouter le parseur, les calculs et la lecture du rapport au centre d’évaluation ; aucun upload implicite.
6. Tester seulement les risques concrets : données invalides, mélange de cohortes, faux succès, limites et absence de réseau.
7. Publier les changements dans la branche de travail avec les tests réellement exécutés et les limites.
8. Exécuter la recette française réelle avant de sélectionner la voix et les tarifs.
9. Ajouter les profils versionnés et une promotion réversible après obtention des mesures.
10. Présenter tout entraînement comme un travail distinct : données autorisées, budget défini, résultats indépendants et approbations déjà applicables au projet.

**État de cette livraison :** recherche, audit et plan. Le présent document n’installe pas un nouveau moteur, ne crée pas une voix, ne publie pas une version et ne réalise pas les mesures acoustiques restantes.

## 18. Mise à jour — une source personnelle, plusieurs voix, puis plusieurs langues

### Objectif et périmètre

Créer une famille de voix dérivées des enregistrements originaux de l’utilisateur. Conserver un lien de provenance entre chaque fichier source, sa transformation et le profil utilisé par le synthétiseur. La fabrication du catalogue se fait avant les appels ; une conversation doit ensuite sélectionner un profil déjà prêt.

La faisabilité technique ne garantit pas que toute transformation importante restera naturelle. L’audition décide quels profils sont retenus. Aucun fichier vocal source n’a été reçu et aucune variante n’a été produite à cette étape.

### Phase 1 — catalogue français

Proposition de six identités pour les auditions, à réduire ensuite aux meilleures si nécessaire :

| Profil de travail | Registre recherché | Direction |
| --- | --- | --- |
| M1 | Masculin grave | Chaleureux et posé |
| M2 | Masculin médium | Naturel et polyvalent |
| M3 | Masculin clair | Plus léger et dynamique |
| F1 | Féminin grave | Calme et assuré |
| F2 | Féminin médium | Chaleureux et expressif |
| F3 | Féminin clair | Lumineux et énergique |

Ces étiquettes décrivent le rendu recherché et ne sont pas des résultats acquis. Les tons sont des réglages d’interprétation distincts de l’identité : neutre, posé, chaleureux, énergique ou narratif. Une même identité peut avoir plusieurs styles si le moteur les restitue correctement ; il n’est pas nécessaire de créer un modèle complet pour chaque combinaison.

### Enregistrements à demander

Pour lancer le pilote, une prise originale de 90 à 120 secondes en français naturel constitue un point de départ pratique. Ce n’est pas un seuil technique universel ni une garantie de qualité. Pour comparer davantage de styles, viser ensuite trois à cinq minutes au total, réparties en prises séparées : naturelle, posée, dynamique et explicative.

Parler avec ses propres phrases. Décrire une activité ordinaire, raconter un événement simple ou expliquer un sujet non confidentiel. Ne pas enregistrer les contenus privés SKLUBS. Conserver les pauses naturelles ; éviter musique, télévision, autre personne, réverbération ajoutée et effet de voix. Garder une distance et un niveau de microphone réguliers. Une prise doit conserver une interprétation cohérente ; les changements de style se font dans des fichiers séparés.

L’original du téléphone peut servir au pilote. Conserver la meilleure qualité disponible, sans multiplier les conversions ou le débruitage. Un fichier M4A peut être conservé comme original et converti au format accepté par le moteur au moment de la préparation ; cela ne recrée pas une qualité perdue. Higgsfield documente MP3/WAV pour l’import de clone. [H1]

### Fabrication des variantes à qualifier

1. Conserver l’original intact, avec une empreinte et une transcription corrigée.
2. Créer une référence témoin proche de la voix naturelle.
3. Préparer des transformations contrôlées : hauteur, résonances du timbre, étendue de l’intonation et débit.
4. Écouter les prises, éliminer celles qui déforment les mots ou produisent un son artificiel.
5. Tester chaque référence retenue dans le moteur de synthèse.
6. Vérifier la stabilité sur de nouvelles phrases et conserver le profil validé.

Praat documente des transformations séparées de hauteur, formants, étendue mélodique et durée. C’est une brique possible de préparation hors ligne ; son existence ne garantit pas la qualité d’une voix transformée ou de sa reprise par un synthétiseur. Aucun réglage numérique universel n’est fixé avant analyse de la source. [M10]

**Limite Qwen à respecter :** l’interface Base reçoit une référence vocale pour le clonage, tandis que VoiceDesign reçoit une description pour créer une voix. Les fonctions documentées ne combinent pas automatiquement audio source et instruction de transformation de genre. Pour des voix effectivement dérivées de l’utilisateur, la transformation préalable et la réutilisation de la référence restent une chaîne à essayer. Une nouvelle voix créée par description doit être présentée comme une identité conçue, et non comme une transformation vérifiée de sa voix. [M11]

La réutilisation d’une référence ou d’un état vocal n’équivaut pas à un entraînement des poids. Commencer par ce mécanisme ; n’engager un affinage que si une faiblesse persistante et un corpus admissible justifient ce travail.

### Temps réel

Préparer les références et leurs états avant les appels. Pendant la conversation, sélectionner le profil, synthétiser progressivement la réponse et maintenir la gestion des interruptions. Éviter de refaire la création d’identité à chaque phrase. Une transformation audio appliquée à chaque sortie peut rester un mode expérimental ; la mesurer séparément si elle est réellement nécessaire.

Conserver trois réglages distincts dans le produit : identité vocale, style et langue. Leur combinaison doit pointer vers une configuration qualifiée. Une configuration non testée ne doit pas hériter automatiquement du statut validé d’une autre langue ou d’une autre voix.

### Phase 2 — extension aux langues

Qwen3-TTS annonce dix langues : français, anglais, allemand, espagnol, italien, portugais, chinois, japonais, coréen et russe. Cette liste décrit le périmètre documenté du moteur, pas une validation des nouvelles voix personnelles. [M12]

Ordre de travail proposé : anglais après le français ; puis espagnol, allemand, italien et portugais ; puis chinois et les autres langues selon la demande. Cet ordre est une proposition produit. Le chinois peut être pertinent pour les usages internationaux, sans utiliser les données privées de l’activité comme corpus.

Il est possible de démarrer les essais multilingues avec une référence française et un moteur compatible ; aucun engagement n’est pris sur l’accent ou la fidélité avant écoute. L’utilisateur n’a pas à fournir immédiatement un enregistrement dans chacune des langues. Des prises supplémentaires ne deviennent nécessaires que si les essais montrent leur utilité.

Pour chaque couple voix/langue, vérifier la reconnaissance des demandes, la qualité du texte produit ou traduit, la prononciation, le naturel, les nombres, les noms, l’identité et les interruptions. Faire relire et écouter par des locuteurs de la langue concernée. Le choix d’une langue dans le TTS n’effectue pas à lui seul la traduction du contenu.

Toutes les langues restent un objectif d’extension, pas une promesse de couverture universelle avec le moteur retenu. Une langue absente nécessite un moteur compatible, des droits vérifiés et une qualification distincte. Prévoir un registre d’état par couple : à tester, validé, dégradé ou indisponible.

### Critères pour publier le catalogue

- Chaque profil retenu est distinguable et naturel à l’écoute.
- Les nouvelles phrases conservent une identité stable.
- Les styles autorisés n’introduisent pas de défaut gênant.
- Le parcours vocal et les coûts respectent la recette existante.
- Les droits, les versions et la source sont renseignés.
- Chaque langue annoncée a été réellement testée avec la voix proposée.
- La préférence du client reste stable pendant les optimisations ; une amélioration ne remplace pas silencieusement l’identité choisie.

**Prochaine donnée nécessaire : le fichier original de la voix de l’utilisateur.** La préparation du catalogue et les propositions ci-dessus sont prêtes ; la création et la validation sonore commencent après réception de cet enregistrement.

## Sources primaires et preuves

H1 — [Higgsfield : aide voix personnalisées](https://higgsfield.ai/creator-hub/help-center/ai-models/how-do-i-use-lipsync-voiceover-and-aspect-ratios)

H2 — [Higgsfield : AI Voice Cloning](https://higgsfield.ai/voice-cloning)

H3 — [Higgsfield : périmètre de l’API](https://higgsfield.ai/creator-hub/help-center/integrations/what-is-the-higgsfield-api)

H4 — [Documentation API Higgsfield](https://docs.higgsfield.ai/docs)

H5 — [Higgsfield : propriété et usage commercial](https://higgsfield.ai/creator-hub/help-center/account/who-owns-my-generations-and-can-i-use-them-commercially)

H6 — [Conditions générales Higgsfield](https://higgsfield.ai/terms-of-use-agreement)

H7 — [Conditions API Higgsfield](https://open.higgsfield.ai/terms-of-service)

H8 — [Higgsfield : création, sélection et conservation d’une voix](https://higgsfield.ai/enterprise-help-center/platform/ugc-consistent-voice)

M1 — [Pocket TTS : code et documentation](https://github.com/kyutai-labs/pocket-tts)

M2 — [Pocket TTS : modèle et conditions](https://huggingface.co/kyutai/pocket-tts)

M3 — [Kyutai : références vocales et licences par source](https://huggingface.co/kyutai/tts-voices)

M4 — [Pocket TTS : API Python et état vocal](https://kyutai-labs.github.io/pocket-tts/API%20Reference/python-api/)

M5 — [Qwen3-TTS : dépôt officiel](https://github.com/QwenLM/Qwen3-TTS) ; [0.6B Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base) ; [1.7B VoiceDesign](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign)

M6 — [vLLM-Omni : Speech API](https://docs.vllm.ai/projects/vllm-omni/en/stable/serving/speech_api/)

M7 — [Kokoro-82M : modèle officiel](https://huggingface.co/hexgrad/Kokoro-82M)

M8 — [Kokoro : voix documentées](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)

M9 — [Chatterbox : dépôt et statut de maintenance](https://github.com/resemble-ai/chatterbox)

M10 — [Praat : transformation de la hauteur, des formants et de la durée](https://www.fon.hum.uva.nl/praat/manual/Sound__Change_gender___.html)

M11 — [Qwen : interfaces officielles de clonage, conception et voix prédéfinies](https://github.com/QwenLM/Qwen3-TTS/blob/main/qwen_tts/inference/qwen3_tts_model.py)

M12 — [Qwen3-TTS Base : capacités et langues](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base)

P1 — [Candidat vocal : PR 227](https://github.com/smokersklubs-dot/grok-sklubs/pull/227)

P2 — [Compilation iOS du candidat](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/49404348645)

P3 — [Workflow Android du candidat](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/49404348549)

P4 — [Protocole français du candidat](https://github.com/smokersklubs-dot/grok-sklubs/blob/4cfd86a3b833230472a5a17a1bbfc580ed748fb8/docs/voice/FR-VOICE-QUALIFICATION.md)
