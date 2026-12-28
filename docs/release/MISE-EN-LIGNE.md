# Mise en ligne : ce qui reste, dans l'ordre

Écrit le 28/12/2026, après les intégrations du jour (PR #475, #476, puis la passe
« vers 80–90 % » : compte durci, logs structurés, chinois complet). État détaillé :
[ETAT_2026-12-28.md](ETAT_2026-12-28.md). Exploitation : [EXPLOITATION.md](EXPLOITATION.md).
Recette : [RECETTE.md](RECETTE.md). Déploiement : [../DEPLOIEMENT.md](../DEPLOIEMENT.md).

Tout ce qui pouvait être fait sans les données privées, les clés, le serveur ni les
décisions du propriétaire est fait : PR #475 et #476 fusionnées dans `main`
(`8740557`), passe « vers 80–90 % » sur la branche `vers-90-pourcent`, raccordée à ce
`main`, en attente de push et de fusion. **La production n'a pas
été déployée** : elle tourne toujours sur son commit du 22/12/2026. Voici la liste
exacte de ce qui reste, et à qui.

## 1. Production au vert (propriétaire, avant tout déploiement)

- [ ] Sauvegarde fraîche : Réglages → Compte → « Sauvegarder maintenant »
      (ou `deploy/backup.sh`), puis vérifier `/api/health` = `ok` (plus de `backup_old`).
- [ ] Noter la cause de la panne HTTP 530 du 28/12 au matin et fermer l'issue #382
      quand le moniteur la referme de lui-même.
- [ ] Sauvegarde planifiée avec copie hors serveur, et un exercice de restauration
      sur serveur isolé (RPO/RTO mesurés). Sans ça, `backup_old` reviendra.
- [ ] Moniteur externe sur `/api/health` (lire `status`, pas seulement le code HTTP)
      vers téléphone ou boîte mail : un arrêt d'une minute doit être signalé.
- [ ] Admin Coolify non publique et redirection HTTPS forcée (réglages Cloudflare).

## 2. Déploiement du nouveau `main` (propriétaire)

- [ ] Déployer `main` dans Coolify, puis vérifier que `/api/health` annonce le commit
      déployé et `ok`. Garder le commit précédent noté pour un retour arrière.
- [ ] Trancher l'écart main/production sur les pages publiques : `/tarifs`, `/cgu` et
      `/mentions-legales` renvoient 404 sur `main` alors qu'elles existent en
      production (hard test 3). Ne pas déployer avant d'avoir décidé lesquelles vivent.
- [ ] Protection de branche `main` sur GitHub : PR obligatoire, contrôles requis
      (`server`, `mobile`, `web-browser`). Aujourd'hui non vérifiée.

## 3. CI rouge à diagnostiquer (accès aux logs GitHub Actions)

Au 28/12, sur les PR #475/#476 : `server` et `web-browser` en échec, `security-audit`
en échec, `mobile` en échec sur #476 (vert sur #475). Les vérifications locales
équivalentes passent (typecheck, builds, suite web hors navigateur, checks i18n/taille/
docs/contraste), mais les logs des jobs n'étaient pas accessibles depuis l'environnement
de travail, et le registre npm y répond 403 : `npm audit` n'a pas pu être rejoué.
- [ ] Ouvrir les logs des jobs en échec, corriger la cause réelle (pas le symptôme).
- [ ] `security-audit` : lire l'artefact `dependency-security-audit`, corriger les
      vulnérabilités des 5 lockfiles ou documenter pourquoi chacune est acceptée.
- [ ] Ne déclarer la CI verte qu'après un run complet vert sur `main`.

## 4. Clés, comptes et services réels (propriétaire)

Rien de tout ça n'a encore été validé en réel ; c'est le plus gros reste.
- [ ] Un modèle réel de bout en bout (clé dans Coolify ou Réglages, jamais dans le
      dépôt ni une conversation), campagne de recette [RECETTE.md](RECETTE.md) § 3 datée.
- [ ] SMTP du serveur (e-mails de compte, alertes nouvel appareil, mot de passe oublié).
- [ ] Clé de données dédiée `DATA_KEYS` en production (sinon tout dépend de
      `SESSION_SECRET`).
- [ ] Paddle : compte sandbox, produit, webhook, variables `PADDLE_*` ; achat sandbox
      crédité une fois, remboursement retiré ; puis seulement le passage en réel.
- [ ] Un canal réel (Telegram, e-mail ou autre), la voix réelle, Google, les images.
- [ ] Le scénario packaging France-Chine de bout en bout, chiffres exacts, avec la
      collaboratrice en Chine (le chinois de l'interface est complet depuis le 28/12).
- [ ] Endurance 12 h sur machine de test (`npm run load -- --scenario soak --minutes 720`).

## 5. Distribution (propriétaire, comptes payants)

- [ ] Apple Developer (99 $/an, pas encore ouvert) : build iOS signé, TestFlight,
      clé APNs, `appleTeamId`. Sans ça, pas d'appli iPhone installable.
- [ ] Google Play (25 $) : AAB signé, test interne.
- [ ] Certificats de signature bureau (Windows Authenticode, macOS Developer ID +
      notarisation), sinon les avertissements SmartScreen/Gatekeeper restent.
- [ ] Comptes Expo et Cloudflare R2 si les compagnons/applis les exigent.

## 6. Décisions commerciales (propriétaire)

- [ ] Vendre ou non ; grille tarifaire, plans et abonnements de la V1 ; paiement à la
      main ou vrai abonnement Paddle récurrent.
- [ ] Inscriptions : aujourd'hui fermées après le premier compte (invitation du
      propriétaire). Assumer ce choix ou ouvrir, avec les protections qui vont avec.
- [ ] CGU, mentions légales, confidentialité, tarifs : textes définitifs et pages
      correspondantes (voir § 2, écart main/production).
- [ ] Nom commercial et domaine définitifs.
- [ ] Bloc Agent du Workflow Studio : oui ou non, plafond de coût par exécution.
- [ ] Qwen sur Contabo et matériel CM07 : dans la V1 ou reportés.

## 7. Travail de code en attente d'approbation

- [ ] Corrections du hard test 3 (isolation Connaissances entre comptes à confirmer en
      priorité, Mode simple qui cache 14 rubriques, `crypto.randomUUID` hors contexte
      sécurisé, invitation d'espace expirée d'emblée, fuseaux horaires des routines,
      cibles tactiles mobiles…) : préparées, **bloquées en attente de l'approbation
      explicite du propriétaire** après contrôle de risque. Ne pas les fusionner sans.
- [ ] PR #473 (consolidation, 540 fichiers) : qualification complète avant toute fusion.
- [ ] Médias du dépôt (~841 Mo) : les films promo de `web/public/promo` (~25 Mo) et
      `web/public/media` (~7 Mo) ne sont référencés par aucun code (seul le script de
      rendu les produit), mais ils peuvent être liés depuis l'extérieur. Décider :
      suppression, déplacement hors dépôt, ou Git LFS. Rien n'a été supprimé sans preuve.
- [ ] Espagnol, allemand, italien, portugais : ~95,5 % traduits (le chinois, le
      japonais, l'arabe et l'hindi sont à 100 %). Même méthode que le chinois.

## Ce qui est déjà fait (28/12/2026, dans `main`)

Conversation épurée, alertes et statut discrets, chargement léger, erreurs dans la
langue de l'écran, limite de message, réglages tokens/vitesse, prix des modèles,
Qwen privé avec outils, packaging France-Chine (devis PDF prix de vente seulement),
CLI, mot de passe 12 caractères minimum et refus des mots de passe courants, rotation
quotidienne des sessions, double authentification déjà présente (à activer par compte
dans Réglages → Compte), logs structurés JSON avec request-id, erreurs d'affichage
client rapportées au serveur, chinois complet sur les 5 surfaces (plancher CI à 100 %),
service worker qui ne met plus les vidéos en cache, scan de secrets sur tout
l'historique Git : aucun secret réel trouvé, seulement des exemples de test.
