# Conditions générales d'utilisation — Sklubot (service hébergé)

> **Brouillon — à faire relire par un juriste avant publication.**
> Rédigé d'après le fonctionnement réel du code (`main`, commit `16db5a0`) et repris du modèle déjà servi à `/cgu`
> (`server/src/hostedpages.ts`). Les points `[À COMPLÉTER : …]` relèvent du propriétaire ou d'un conseil juridique.
> Les conditions de vente sont détaillées dans les [CGV](CGV.md).

Version du [À COMPLÉTER : date d'entrée en vigueur]. Service édité par [À COMPLÉTER : raison sociale]
(voir les [mentions légales](MENTIONS-LEGALES.md)).

## 1. Objet et acceptation

Les présentes conditions régissent l'accès et l'utilisation du service hébergé Sklubot (le « Service »). La création
d'un compte nécessite de cocher la case d'acceptation des conditions générales ; sans cette case, l'inscription est
refusée. [À COMPLÉTER / ÉCART : le code enregistre au journal que les conditions ont été acceptées, mais pas la
version acceptée — voir le fichier des écarts.]

## 2. Description du Service

Le Service met à disposition des équipes d'assistants d'intelligence artificielle (« bots ») qui peuvent notamment :
converser, garder des souvenirs propres à l'utilisateur, exécuter des routines et des missions programmées, utiliser
un ordinateur virtuel et un navigateur, produire des fichiers, images, sons ou vidéos, et agir dans les applications
et comptes que l'utilisateur connecte lui-même. Les capacités disponibles dépendent de l'offre choisie (page Tarifs)
et de la configuration du Service. Certaines fonctions peuvent être absentes, limitées ou désactivées ; seules celles
effectivement proposées dans l'interface sont fournies.

## 3. Compte

- L'utilisateur doit être majeur ou disposer de l'accord de son représentant légal, et fournir une adresse e-mail
  valide. Le Service n'est pas destiné aux enfants de moins de [À COMPLÉTER : âge minimal — l'appli mobile indique
  actuellement 13 ans ; le juriste vérifiera la cohérence avec l'âge du consentement numérique en France (15 ans)].
- L'adresse e-mail doit être confirmée par le lien reçu ; à défaut de confirmation dans le délai indiqué dans
  l'e-mail, le compte et ses données sont supprimés automatiquement.
- La connexion peut aussi se faire avec un compte Google lorsque cette option est proposée.
- L'utilisateur est responsable de la confidentialité de ses identifiants et de l'usage fait de son compte.
- [À COMPLÉTER : usage personnel et/ou professionnel autorisé.]

## 4. Actions des bots et accords préalables

- Les bots agissent pour le compte de l'utilisateur, dans les limites des permissions qu'il leur donne.
- Les actions sensibles (paiements, envois de messages vers l'extérieur, suppressions, publications…) sont soumises
  à l'accord explicite de l'utilisateur avant exécution. Un paiement avec une carte enregistrée demande un accord à
  chaque fois, lié au montant, à la devise, au marchand, à la carte et au site, et peut être limité par des plafonds
  journaliers et mensuels fixés par l'utilisateur.
- Un paiement saisi par un bot sur un site marchand ne vaut pas confirmation de la commande : l'utilisateur vérifie le
  résultat auprès du marchand. Les achats ainsi réalisés sont des contrats entre l'utilisateur et le marchand.
- L'utilisateur reste responsable des actions qu'il autorise et des comptes tiers qu'il connecte ; il respecte les
  conditions d'utilisation de ces services tiers.
- Le bouton Stop permet d'interrompre une session de contrôle d'appareil ou une action en cours lorsqu'il est proposé.

## 5. Coffre et données sensibles

Les mots de passe, clés d'API et cartes de paiement que l'utilisateur confie à ses bots sont conservés chiffrés dans
le coffre de son compte. Seuls le réseau de la carte et ses 4 derniers chiffres sont affichés, à l'utilisateur et aux
modèles d'IA. [À COMPLÉTER après correction de l'écart n° 1 : « le cryptogramme visuel (CVC) n'est pas conservé ».
**Sur le commit `16db5a0`, le code chiffre et conserve encore le CVC** ; ne pas publier de promesse contraire avant
le correctif.]

## 6. Ordinateur virtuel, appareils et contrôle du téléphone

- Les offres qui le prévoient donnent aux bots un ordinateur virtuel ; les abonnements personnels de l'utilisateur à
  des outils tiers (par exemple Claude Code, Codex) n'y sont utilisés que pour ses propres bots et restent soumis aux
  conditions de leurs fournisseurs.
- Le contrôle d'un ordinateur ou d'un téléphone de l'utilisateur n'est possible que s'il l'active, l'associe et
  l'autorise lui-même, pendant une session signalée et interruptible ; les applications qu'il bloque restent
  inaccessibles.

## 7. Budget IA

Les offres « Gratuit » et « Tout inclus » comprennent un budget mensuel d'IA, compté en euros par mois civil sur les
clés d'IA du Service. Une fois épuisé, les bots s'arrêtent sur ces clés jusqu'au mois suivant, sauf recharge de
crédits ou utilisation des propres clés de l'utilisateur ; rien n'est facturé au-delà sans son accord. Avec l'offre
« J'apporte ma clé », le fournisseur d'IA choisi par l'utilisateur le facture directement.

## 8. Contenus générés par l'intelligence artificielle

L'utilisateur interagit avec des systèmes d'IA : réponses, textes, images, sons, vidéos et actions des bots sont
produits automatiquement par des modèles d'IA (obligation de transparence de l'article 50 du règlement (UE) 2024/1689).
Ils peuvent être inexacts, incomplets, inadaptés ou porter atteinte aux droits de tiers. L'utilisateur les vérifie
avant de s'y fier, de les utiliser ou de les publier, et les signale comme générés par une IA lorsque la loi l'exige.
Le Service ne fournit pas de conseil juridique, médical, financier ou professionnel.

## 9. Usage acceptable

L'utilisateur s'interdit d'utiliser le Service pour des activités illégales ; la création ou diffusion de contenus
illicites, haineux, pédopornographiques ou portant atteinte à la vie privée ou aux droits de propriété
intellectuelle de tiers ; l'usurpation d'identité ; l'envoi de messages non sollicités ; l'accès non autorisé à des
systèmes ou comptes ; le contournement des limites techniques, des accords préalables ou des protections du Service ;
la revente du Service sans autorisation. [À COMPLÉTER : liste complémentaire, procédure de signalement de contenus
illicites et de traitement des signalements.]

## 10. Disponibilité et sauvegardes

Le Service est fourni avec une obligation de moyens. L'Éditeur s'efforce d'assurer sa disponibilité mais ne garantit
pas un fonctionnement ininterrompu ; des maintenances peuvent l'interrompre. [À COMPLÉTER : fréquence et durée de
conservation des sauvegardes réellement en place, engagement de niveau de service éventuel.] L'utilisateur est invité
à exporter régulièrement les données qu'il souhaite conserver.

## 11. Suspension et résiliation

- L'utilisateur peut supprimer son compte et ses données à tout moment depuis Réglages → Compte (site) ou
  Réglages → Supprimer mon compte (application mobile). Si un abonnement en ligne est encore actif ou un paiement en
  attente, il doit d'abord être résilié ou régularisé ; le Service refuse la suppression jusque-là pour ne pas laisser
  un prélèvement sans compte.
- L'Éditeur peut suspendre ou fermer un compte en cas de manquement grave aux présentes conditions, après
  notification sauf urgence ou obligation légale. En cas de défaut de paiement, voir les CGV (article 8).

## 12. Responsabilité

[À COMPLÉTER par le juriste : limites de responsabilité de l'Éditeur, notamment pour les actions autorisées par
l'utilisateur, les contenus générés, les services tiers connectés et les pertes de données.] Rien dans les présentes
ne limite les droits que la loi garantit aux consommateurs.

## 13. Propriété intellectuelle

L'utilisateur reste titulaire des contenus qu'il fournit et, dans la mesure permise par la loi, de ceux produits
pour lui par ses bots ; il concède à l'Éditeur le seul droit de les héberger et de les traiter pour fournir le
Service. Le logiciel Sklubot est publié sous licence MIT. [À COMPLÉTER : marques, personnages et éléments graphiques.]

## 14. Données personnelles

Voir la [politique de confidentialité](POLITIQUE-CONFIDENTIALITE.md). Les données d'un utilisateur ne sont pas
versées dans une mémoire commune aux autres clients. Dans un espace de travail partagé, les administrateurs de
l'espace peuvent consulter et exporter les messages écrits par les membres dans les bots partagés.

## 15. Modification des conditions

L'Éditeur peut modifier les présentes conditions ; l'utilisateur en est informé [À COMPLÉTER : nombre] jours avant
leur entrée en vigueur et peut résilier s'il les refuse.

## 16. Droit applicable et litiges

Droit français. Médiation de la consommation : [À COMPLÉTER : médiateur]. [À COMPLÉTER : juridiction compétente ;
pour les consommateurs, les règles légales de compétence s'appliquent.]
