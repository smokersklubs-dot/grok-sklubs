# Politique de confidentialité — Sklubot (service hébergé)

> **Brouillon — à faire relire par un juriste avant publication.**
> Rédigé d'après le code réel (`main`, commit `16db5a0`) ; chaque affirmation technique renvoie à un fichier
> dans la [note de sources](ECARTS-PRODUIT-TEXTES.md#sources). Les champs `[À COMPLÉTER : …]` relèvent du propriétaire.
> **Ce texte vise le service hébergé vendu par abonnement.** La page servie aujourd'hui à `/confidentialite`
> (`server/src/privacy.ts`) décrit une installation personnelle auto-hébergée et ne convient pas au service vendu
> (voir l'écart n° 2).

Dernière mise à jour : [À COMPLÉTER : date].

## 1. Responsable du traitement

[À COMPLÉTER : raison sociale, adresse, SIRET] (l'« Éditeur »), éditeur du service Sklubot (le « Service »).
Contact pour toute question sur tes données : [À COMPLÉTER : adresse e-mail dédiée].
Délégué à la protection des données : [À COMPLÉTER : nom et contact, ou mention qu'aucun DPO n'est désigné].

Lorsque tu utilises un espace de travail partagé créé par un autre client (une équipe), ce client peut être
responsable du traitement des données de cet espace ; [À VÉRIFIER PAR LE JURISTE : qualification responsable /
sous-traitant pour les espaces de travail d'équipe].

## 2. Données traitées, finalités et bases légales

| Données | Pourquoi | Base légale (art. 6 RGPD) |
|---|---|---|
| Compte : e-mail, nom, mot de passe (stocké uniquement sous forme d'empreinte scrypt), langue, offre | Créer et gérer ton compte, te connecter | Exécution du contrat |
| Connexion Google (si tu la choisis) : identifiant, e-mail, nom (portées `openid email profile` uniquement) | Te connecter avec Google | Exécution du contrat |
| Sécurité : jeton de session (seule son empreinte est stockée), appareils connus, alertes de nouvelle connexion, double authentification, journal d'activité du compte | Protéger ton compte, détecter les connexions inhabituelles | Intérêt légitime (sécurité) |
| Contenus : conversations, fichiers envoyés ou produits, souvenirs des bots, routines, missions, documents de création | Fournir le Service demandé | Exécution du contrat |
| Coffre : mots de passe, clés d'API, jetons des applis connectées, cartes de paiement que tu confies à tes bots (chiffrés) | Permettre à tes bots d'agir pour toi | Exécution du contrat |
| Voix : enregistrement envoyé pendant une dictée ou un appel vocal | Transcrire ta voix en texte, générer la voix des bots | Exécution du contrat |
| Usage : consommation d'IA (en euros), budget, crédits | Appliquer les limites de ton offre et ton budget | Exécution du contrat |
| Abonnement et paiements : offre, statut, échéances, références des transactions Paddle | Gérer l'abonnement et les crédits | Exécution du contrat ; obligations légales comptables (pour les données conservées par Paddle) |
| Journal d'administration : actions des opérateurs sur ton compte, ligne d'inscription contenant ton e-mail | Tracer les actions sur les comptes clients | Intérêt légitime (preuve, sécurité) — [À VÉRIFIER : durée, voir écart n° 4] |
| Anti-robot à l'inscription (si activé) : vérification Cloudflare Turnstile | Empêcher les inscriptions automatisées | Intérêt légitime |

Le Service ne vend aucune donnée, n'affiche pas de publicité et n'utilise aucun outil de mesure d'audience ni
traceur publicitaire. L'Éditeur n'entraîne aucun modèle d'IA avec tes données. Les données propres à un compte ne
sont pas versées dans une mémoire commune à d'autres clients.

## 3. Destinataires et sous-traitants

Tes données sont accessibles à l'Éditeur et aux personnes habilitées à administrer le Service, dans la limite de
leurs fonctions. Elles sont transmises, pour ce qui est nécessaire, aux prestataires suivants :

| Prestataire | Rôle | Données | Localisation / garanties |
|---|---|---|---|
| [À COMPLÉTER : hébergeur — ex. Contabo GmbH, à confirmer] | Hébergement du serveur et de la base de données | Toutes les données du Service | [À COMPLÉTER : pays du centre de données] |
| [À COMPLÉTER : stockage des sauvegardes — OVH, Hetzner, Scaleway ou autre, selon la configuration réelle] | Sauvegardes chiffrées (age) | Copie chiffrée de la base | [À COMPLÉTER] |
| Paddle ([À COMPLÉTER : entité]) | Revendeur et vendeur officiel : paiement, facture, TVA | E-mail, pays, données de paiement saisies chez Paddle | Responsable de traitement distinct ; [À COMPLÉTER : transferts hors UE] |
| Fournisseurs de modèles d'IA réellement activés : [À COMPLÉTER : liste — le logiciel peut utiliser OpenAI, Anthropic, Google, Mistral, xAI, DeepSeek, Groq, OpenRouter, Cloudflare Workers AI, NVIDIA, etc.] | Produire les réponses des bots, les résumés et les recherches sémantiques | Texte des conversations et contexte nécessaire à la réponse | [À COMPLÉTER : pays, clauses contractuelles types, politique de conservation et d'entraînement de chaque fournisseur] |
| OpenRouter et ses fournisseurs (si les modèles gratuits sont activés) | Modèles d'IA gratuits | Texte des conversations | [À COMPLÉTER : certains fournisseurs gratuits peuvent conserver ou utiliser les données pour l'entraînement sauf réglage `FREE_DATA_COLLECTION=deny` / `FREE_ZDR=1` — à confirmer dans la configuration de production] |
| Services vocaux réellement activés : [À COMPLÉTER : OpenAI, Fish Audio, ElevenLabs… ou moteurs locaux uniquement] | Transcription et synthèse vocale | Enregistrement vocal, texte à lire | [À COMPLÉTER] |
| Services de recherche et de génération réellement activés : [À COMPLÉTER : Brave Search, Jina, Exa, kie.ai, etc.] | Recherche web, génération d'images ou de vidéos à ta demande | Requête, consignes de création | [À COMPLÉTER] |
| [À COMPLÉTER : fournisseur d'envoi d'e-mails (SMTP)] | E-mails de confirmation, de connexion et de réinitialisation | Adresse e-mail, contenu de l'e-mail | [À COMPLÉTER] |
| Cloudflare (si Turnstile ou Workers AI sont activés) | Anti-robot à l'inscription ; modèle d'IA | Adresse IP et signaux du navigateur ; texte envoyé au modèle | [À COMPLÉTER] |
| Google (si tu te connectes avec Google) | Authentification | Identifiant, e-mail, nom | Responsable de traitement distinct |
| Services de notification push d'Apple, Google ou de ton navigateur (si tu actives les notifications) | Acheminer les notifications | Contenu chiffré de bout en bout pour le web ; jeton de l'appareil | [À COMPLÉTER] |
| Applications que tu connectes toi-même (messagerie, réseaux sociaux, Telegram, etc.) | Actions demandées à tes bots | Ce que tes bots y lisent ou y envoient | Conditions de chaque service |

Avec l'offre « J'apporte ma clé », tes requêtes d'IA partent avec ta propre clé vers le fournisseur que tu as choisi,
qui traite ces données selon son contrat avec toi.

**Espaces de travail partagés** : les administrateurs d'un espace de travail peuvent consulter et exporter les
messages écrits par les membres dans les bots partagés de cet espace. La mémoire d'équipe n'est partagée qu'au sein
de l'espace ou du projet ; ta mémoire personnelle n'y est pas copiée.

## 4. Transferts hors de l'Union européenne

[À COMPLÉTER : liste des prestataires situés hors UE ou y transférant des données (plusieurs fournisseurs de modèles
d'IA sont établis aux États-Unis), et garanties utilisées : décision d'adéquation (EU-US Data Privacy Framework),
clauses contractuelles types…]

## 5. Durées de conservation

| Données | Durée |
|---|---|
| Compte et contenus | Tant que le compte existe ; supprimés immédiatement à la suppression du compte |
| Compte non confirmé | Supprimé automatiquement après [À COMPLÉTER : délai — défaut du logiciel : 5 heures] sans confirmation de l'e-mail |
| Conversations | Tant que le compte existe ; tu peux choisir une suppression automatique après 30, 90 ou 365 jours (les conversations épinglées ou ouvertes sont gardées) |
| Corbeille des souvenirs | 30 jours, puis suppression définitive |
| Journal d'utilisation du coffre | 90 jours (200 dernières lignes au plus) |
| Liens de réinitialisation ou de changement d'e-mail | 30 minutes |
| Session de connexion | 30 jours |
| Journal d'activité du compte | Tant que le compte existe [À COMPLÉTER : durée maximale souhaitée — aucune purge automatique dans le code] |
| Journal d'administration | [À COMPLÉTER : durée — **aucune purge dans le code ; la ligne d'inscription garde l'e-mail même après suppression du compte**, voir écart n° 4] |
| Sauvegardes chiffrées | 7 sauvegardes quotidiennes et 4 hebdomadaires par défaut (environ 1 mois) ; les données d'un compte supprimé disparaissent des sauvegardes à leur rotation [À COMPLÉTER : réglage réel] |
| Données de paiement et factures | Conservées par Paddle selon ses obligations légales |

## 6. Sécurité

- Échanges chiffrés (HTTPS).
- Mots de passe stockés sous forme d'empreinte scrypt salée ; seule l'empreinte des jetons de session et des liens
  envoyés par e-mail est conservée.
- Secrets du coffre, jetons des applications connectées, clés d'API et seeds de double authentification chiffrés
  avec AES-256-GCM.
- Cartes : seuls le réseau et les 4 derniers chiffres sont affichés ; chaque paiement exige ton accord.
  [À COMPLÉTER après correctif : « le cryptogramme (CVC) n'est pas conservé » — **non vrai sur le commit `16db5a0`**,
  voir écart n° 1.]
- Sauvegardes chiffrées avec `age` avant leur envoi hors du serveur.
- Double authentification disponible ; alerte lors d'une connexion depuis un nouvel appareil.
- Les conversations, souvenirs et fichiers ne sont pas chiffrés champ par champ dans la base ; ils sont protégés par
  les contrôles d'accès du serveur. [À COMPLÉTER : chiffrement du disque chez l'hébergeur, si en place.]

Aucune certification (ISO 27001, SOC 2, HDS…) n'est revendiquée.

## 7. Cookies et stockage local

Le Service n'utilise que des cookies nécessaires à son fonctionnement, exemptés de consentement :

| Cookie | Finalité | Durée |
|---|---|---|
| `sklubot_session` | Maintenir ta connexion | 30 jours |
| `sklubot_device` | Reconnaître un appareil déjà utilisé (alerte de nouvelle connexion) | 400 jours |
| `sklubot_2fa` | Étape de double authentification | 5 minutes |
| `sklubot_google_flow` | Connexion avec Google | 10 minutes |

Le navigateur garde aussi localement tes préférences d'affichage, les brouillons de messages non envoyés (30 jours au
plus) et, si tu les utilises, les enregistrements de réunion. La page de paiement charge le script de Paddle, et la
page d'inscription peut charger Cloudflare Turnstile ; ces services peuvent déposer leurs propres traceurs techniques
[À VÉRIFIER : liste et nécessité au sens des lignes directrices de la CNIL].

## 8. Tes droits

Tu disposes des droits d'accès, de rectification, d'effacement, de limitation, de portabilité et d'opposition
(articles 15 à 21 du RGPD), ainsi que du droit de définir des directives sur le sort de tes données après ton décès.

- **Export (portabilité)** : Réglages → Compte → Exporter télécharge un fichier JSON avec ton profil, tes bots, toutes
  les conversations, souvenirs, compétences, routines, réglages, les métadonnées de ton coffre (sans les secrets), un
  résumé d'usage et ton journal d'activité récent. [Écart n° 3 : les fichiers envoyés et produits, et les données
  d'abonnement ne sont pas dans cet export.]
- **Effacement** : Réglages → Compte → Supprimer mon compte (mot de passe demandé) supprime immédiatement le compte,
  les bots, conversations, souvenirs, fichiers et secrets. Un abonnement en ligne actif doit d'abord être résilié.
- **Rectification** : depuis les réglages du compte, ou en écrivant à [À COMPLÉTER : contact].
- Pour les autres droits : [À COMPLÉTER : adresse e-mail]. Réponse dans un délai d'un mois.

Tu peux introduire une réclamation auprès de la CNIL (www.cnil.fr).

## 9. Mineurs

Le Service n'est pas destiné aux personnes de moins de [À COMPLÉTER : âge minimal, cohérent avec les CGU].

## 10. Modifications

[À COMPLÉTER : modalités d'information des utilisateurs en cas de modification.]
