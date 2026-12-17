# ART-15 — Essais sur les vrais appareils (à faire par le propriétaire)

Les tests automatiques passent, mais ils tournent dans des navigateurs simulés. Cette fiche sert à vérifier les applications (Artifacts) sur de vrais appareils. Compte de test et données fictives uniquement, jamais de vrais clients.

Pour chaque essai : noter **OK** ou **pas OK**, avec une capture d'écran si ça ne va pas.

## 0. Préparer une application de test (une fois)

1. Dans le chat, demander : « Crée une petite application de devis avec une liste de clients et de devis. »
2. Ajouter 2 clients et 2 devis fictifs dans l'application, en acceptant chaque demande.
3. Attendu : les devis s'affichent ; après un rechargement de la page, ils sont toujours là.

## 1. Ordinateur Windows (appli bureau Sklubot)

1. Ouvrir l'application depuis le chat. Dans son panneau, cliquer **Installer comme application**, puis répondre « Installer ».
2. Attendu : une icône apparaît sur le bureau.
3. Fermer Sklubot. Double-cliquer sur l'icône.
4. Attendu : **seule** la fenêtre de l'application s'ouvre, avec ses devis. La fenêtre principale de Sklubot ne s'ouvre pas.
5. Dans le chat, demander une modification (« ajoute le total en haut »). Rouvrir l'icône.
6. Attendu : la nouvelle version s'affiche, et les devis sont toujours là.
7. **Créations › Créations en application** : cliquer **Désinstaller**, puis confirmer.
8. Attendu : l'icône disparaît ; l'application et ses devis restent dans Sklubot.

## 2. Mac (appli bureau Sklubot)

Mêmes étapes que Windows, avec une différence : il n'y a pas d'icône séparée. L'application s'ouvre depuis le menu **Sklubot › Applications**.

## 3. iPhone et Android (navigateur)

1. Ouvrir Sklubot dans Safari (iPhone) ou Chrome (Android), puis ouvrir l'application depuis le chat.
2. Cliquer **Ouvrir comme application**.
3. Attendu : l'application s'ouvre seule, lisible à la taille du téléphone. Les boutons se touchent facilement.
4. Ajouter un devis, en acceptant la demande. Attendu : il s'affiche.
5. **Partage et données › Sauvegarder les données**. Attendu : un fichier `.json` est téléchargé.
6. Couper le réseau (mode avion), l'application restant ouverte. Ajouter un devis.
7. Attendu : la mention « Hors connexion : modifications en attente » apparaît.
8. Remettre le réseau. Attendu : la mention disparaît, et le devis est bien enregistré (recharger pour vérifier).

## 4. Copie autonome (sans Sklubot)

1. Dans le panneau de la page, cliquer **Copie autonome (.html)**, puis ouvrir le fichier téléchargé, sans réseau.
2. Attendu : l'application marche. Les données ajoutées restent dans ce navigateur, sans aucune donnée de Sklubot.

## 5. Partage avec un second compte

1. **Partage et données** : inviter le second compte comme lecteur. Ce compte doit d'abord être membre de l'espace de travail.
2. Sur l'appareil du second compte : ouvrir l'application. Attendu : il voit les données partagées, pas les devis personnels.
3. Retirer l'accès. Attendu : le second compte ne peut plus ouvrir l'application.

## Retour

Envoyer la liste des essais **pas OK**, avec l'appareil, l'étape et la capture d'écran.
