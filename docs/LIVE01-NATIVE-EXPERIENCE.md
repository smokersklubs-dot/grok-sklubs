# LIVE01 — Notifications, activités en direct et widgets

## Lot 1 — raccordement du compagnon à l'activité L177 existante
- Le catalogue reste server/src/companions.ts. Le mobile et le serveur transmettent uniquement l'identifiant officiel produit par companionFor, via le ContentState ActivityKit existant. Les anciennes activités sans cet attribut restent décodables.
- Le serveur résout le bot par propriétaire avant de choisir son portrait. Pas de nouvelle base, de nouveau canal push ou de permission.
- L'extension utilise uniquement les portraits statiques officiels 96px du dépôt, convertis localement en PNG 54/96 lors du prébuild iOS (sips natif macOS). Le build échoue si un portrait déclaré manque. Les sources et animations ne sont pas modifiées. L'absence d'une image au runtime donne un symbole d'état, jamais un autre compagnon.
- L'état en attente porte un petit indicateur système. Les textes sensibles sont marqués privacySensitive. L'extension ne charge ni réseau, ni GIF, ni audio; le texte correspond à l'état réellement reçu. La limite iOS reste applicable.
- Le plan L177 conserve jusqu'à trois activités distinctes, pas un agrégat multi-agents. La visibilité simultanée reste contrôlée par iOS.

## Qualification
- Node 22 : node --test mobile/scripts/live-companion-assets.test.cjs
- Mobile : cd mobile && npm ci && npm run typecheck && npm test -- --runInBand
- Serveur : tests existants server/test/liveactivity.test.ts, dont transport APNs simulé, et typecheck.
- macOS/Xcode : installer le plugin déjà documenté par L177 @bacons/apple-targets@5.0.0, SKLUBOT_LIVE_ACTIVITY=1 npx expo prebuild -p ios --clean, compiler l'app et l'extension. Contrôler le bundle, la transparence et les tailles, les portraits des 177 identifiants, les états d'attente et le redémarrage. Vérifier APNs en sandbox et sur iPhone physique avant activation. La CI historique avec le flag désactivé ne vaut pas preuve de cette compilation.
- L'ensemble de ces validations doit être rapporté avec des preuves. Cette note n'est pas une certification.

## Lots suivants
1. Réconcilier la restauration officielle FIN03 et vérifier la branche d'intégration exacte.
2. Étendre le moteur de notifications existant (server/src/push.ts, notifyrules.ts; mobile/src/notify, web/src/components/NotificationsSection.tsx) : inscriptions APNs alert/FCM distinctes des jetons ActivityKit, délivrance en arrière-plan, préférences par compte/appareil, déduplication et suppression au logout, confidentialité par défaut et historique. Ne pas traiter les notifications locales comme du push distant.
3. Raccorder widgets WidgetKit/App Intents au même moteur et aux parcours natifs réels, App Groups à portée minimale, tailles et raccourcis personnalisables, écran verrouillé. Aucune action sensible sans contrôle des droits et confirmation lorsqu'elle est nécessaire.
4. Qualification d'une vue multi-agents agrégée, expressions statiques dérivées des boucles d'origine si elles sont réellement nécessaires, état final fiable, Android et autres appareils compatibles. Pas d'animation permanente dans les surfaces système.
5. Tests physiques, retour arrière, intégration avec FIN03, sans nouveau design ni génération payante.

Apple : https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities ; https://developer.apple.com/documentation/widgetkit/animating-data-updates-in-widgets-and-live-activities .

## Lot 2 — centre mobile et widget configurable (candidat)
Le centre natif lit GET /bell et POST /bell/read, les mêmes routes authentifiées que le web. Il affiche la décision d’envoi, pas un accusé de réception du téléphone, et ne crée aucun stockage historique supplémentaire. Accessible depuis la cloche des bots et les réglages. 7 langues.
Le widget iOS 17+ (petit/moyen/grand) utilise la même extension L177 et deux raccourcis configurables App Intents (un visible en petit format). Les compteurs sont les voies de conversation en cours/en attente et les messages non lus des agents visibles, pas un décompte de missions terminées. Les trois portraits proviennent du catalogue canonique. Le groupe local ne reçoit ni nom, ni identifiant de compte/bot, ni texte de conversation ni jeton; effacement à la déconnexion et affichage sans compteur après expiration de 15 minutes. Pas de connexion réseau depuis l’extension. Les liens ne déclenchent aucune action sensible. L’actualisation de WidgetKit reste soumise à iOS; ce lot ne fournit pas de push WidgetKit distant.
La CI iOS existante compile désormais le flag L177 et doit contrôler l’extension embarquée, pas uniquement l’application. Les tests Node du modèle de widget et du préparateur sont ajoutés à npm run qa. La qualification native et physique et la réconciliation des ressources FIN03 restent indispensables. Les alertes distantes APNs/FCM, la notification vocale, les widgets Android, les expressions et l’agrégat Dynamic Island ne sont pas livrés par ce lot.
