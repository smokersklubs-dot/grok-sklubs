# Artefacts React et TypeScript

Cette extension produit des interfaces React interactives dans le panneau d’artefact de Sklubot. Elle compile des sources originales et conserve leur historique. Elle ne dépend pas du moteur privé d’Artifacts de Claude.

## Utilisation

Demander au bot, par exemple : « Crée un artefact React pour comparer mes dépenses mensuelles, avec des catégories modifiables et un total. » Le bot utilise `artifact_react_create`, puis la carte ouvre le panneau.

Le panneau propose **Aperçu** et **Code**. Dans Code, sélectionner un fichier, modifier le texte puis choisir **Enregistrer et compiler**. Une erreur de compilation conserve le brouillon et l’aperçu enregistré. Les diagnostics indiquent le fichier et la position quand le compilateur les fournit. Le téléchargement du projet source permet de conserver le brouillon indépendamment d’une compilation réussie.

Une ancienne version est consultable en lecture seule. Sa restauration crée une nouvelle version. Une sauvegarde concurrente produit un conflit explicite ; elle n’efface pas silencieusement le travail de l’autre éditeur. Changer d’onglet, de version ou de bot, fermer le panneau ou quitter avec un brouillon déclenche une protection contre sa perte. Les sources ne sont pas copiées dans `localStorage`.

## Format portable

```json
{
  "format": "sklubot-react-project",
  "version": 1,
  "entry": "App.tsx",
  "files": [
    {
      "path": "App.tsx",
      "content": "import {useState} from 'react'; export default function App(){ const [n,setN]=useState(0); return <button onClick={()=>setN(n+1)}>Compteur {n}</button>; }"
    }
  ]
}
```

`App.tsx` exporte un composant par défaut ; la plateforme le monte dans `#root`. Les imports relatifs et les fichiers `.tsx`, `.ts`, `.jsx`, `.js`, `.css`, `.json` sont acceptés. Les seules dépendances externes autorisées sont les versions installées de React et ReactDOM, y compris leurs points d’entrée JSX et `react-dom/client`.

Le format appartient à Sklubot. Un export Claude ou un projet npm arbitraire ne devient pas compatible simplement en changeant son extension.

## Contrat des outils

| Outil | Entrée principale | Résultat |
|---|---|---|
| `artifact_react_create` | `title`, `entry` facultatif, `files` complets | Nom stable, version et carte privée dans la discussion |
| `artifact_react_source` | `name`, puis `versionId`, `file` et `offset` facultatifs | Liste des fichiers ou fragment de 20 000 caractères d’une version précise |
| `artifact_react_update` | `name`, `expectedVersionId`, `entry`, `files` complets | Nouvelle version à la même adresse si la version attendue est encore courante |

Pour une modification multifichier, lire d’abord la liste ; reprendre son `versionId` pour chaque lecture suivante. Envoyer ensuite tous les fichiers, y compris ceux qui n’ont pas changé. Un fragment de fichier ne remplace pas un projet complet.

`page_edit` et `page_publish` refusent d’écraser directement un artefact possédant `artifact-project.json`. Modifier seulement le JavaScript compilé ferait diverger les sources et l’aperçu. Les opérations de restauration existantes restaurent l’ensemble de la version.

## API propriétaire

Toutes les routes ci-dessous sont sous `/api`, après authentification.

| Méthode et route | Contrat |
|---|---|
| `GET /pages/:token/react-project` | `{project, versionId}` de la version courante |
| `GET /pages/:token/react-project?version=123` | Sources de cette version sauvegardée |
| `PUT /pages/:token/react-project` | Corps `{expectedVersionId, project}`, résultat `{versionId}` |

Erreurs : `400` pour format invalide, `404` pour ressource absente ou non possédée, `409` pour conflit, `413` pour quota, `422` pour compilation, `429` pour concurrence ou cadence. Les diagnostics sont bornés. Les réponses ne doivent pas être mises en cache.

## Compilation, quotas et isolation

La compilation emploie esbuild et un système de fichiers virtuel. Aucun module du projet, script npm, plugin utilisateur ou commande shell n’est exécuté sur le serveur. Seuls les paquets React de l’installation peuvent sortir du système de fichiers virtuel. Les imports de fichiers du serveur, de modules Node, de paquets inconnus et d’adresses distantes sont rejetés.

Limites de compilation : 20 fichiers, 100 000 octets par source, 500 000 octets de sources au total, 2 compilations simultanées, délai de compilation de 8 secondes et 30 tentatives par minute et par compte. Les quotas du plan s’appliquent ensuite au résultat complet.

Le JavaScript compilé est intégré au HTML. Le moteur React dépasse à lui seul le plafond gratuit de 200 kB par fichier ; utiliser le quota HTML existant de 1 MB rend les petits artefacts utilisables sans augmenter les quotas. esbuild échappe les séquences sensibles aux scripts HTML ; une vérification supplémentaire refuse un résultat contenant une fermeture brute `</script`. Le CSS et `artifact-project.json` sont enregistrés comme fichiers de la page. Un gros manifeste peut toujours dépasser le quota du plan gratuit.

L’aperçu conserve la CSP stricte des artefacts natifs : origine opaque, sans `allow-same-origin`, sans `unsafe-eval`, sans CDN. Les ressources autorisées appartiennent à cette version de l’artefact. Les clés API, cookies de l’application et stockage de l’interface ne sont pas confiés au composant. Une URL signée d’aperçu reste une capacité d’accès temporaire ; ne pas la traiter comme une URL publique dépourvue de données.

## Limites fonctionnelles

- La compilation TypeScript transforme la syntaxe ; elle ne remplace pas `tsc` et ne prouve pas le comportement de l’interface.
- Il n’y a pas encore de gestionnaire npm par projet, d’exécution Node/Python, de base de données propre à l’artefact ou de backend d’application générée.
- Les appels API externes et l’accès au compte sont bloqués par l’environnement d’aperçu. Un futur accès à des services doit passer par une passerelle autorisée, jamais par une clé incluse dans le code.
- L’historique suit les quotas existants : 20 versions en auto-hébergement ou sur les plans complets, 5 sur le plan hébergé gratuit. Le téléchargement reste nécessaire pour une archive durable indépendante.
- La compilation ne prouve pas l’absence de boucle infinie dans le navigateur ni une accessibilité correcte. La recette doit exercer les vrais contrôles et afficher clairement les erreurs d’exécution.

## Vérification ciblée

```bash
node --import tsx --test server/test/react-artifact-compiler.test.ts server/test/react-artifacts.test.ts
npm run test -w web
npm run typecheck
npm run build
```

Les tests ciblés couvrent la compilation multifichier, les imports interdits, les chaînes contenant des balises script, l’absence d’exécution serveur, les diagnostics, les propriétaires, les versions, les conflits, la restauration, l’export et un petit artefact sur le plan gratuit. Les helpers de l’éditeur sont testés séparément. Une recette dans un véritable navigateur est un contrôle distinct.

## Références techniques

- [esbuild : plugins et systèmes de fichiers virtuels](https://esbuild.github.io/plugins/)
- [esbuild : compilation pour navigateur et scripts HTML](https://esbuild.github.io/api/#platform)
- [MDN : directive CSP sandbox](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox)


## C11 — Atelier de projet enrichi (candidat)

Dans l'éditeur React, **Project tools / Outils du projet** affiche les fichiers et octets utilisés, le résumé des changements par rapport à la version chargée, et permet d'ajouter un fichier vide, de retirer un fichier non utilisé comme entrée ou de changer le point d'entrée. Les imports ne sont pas réécrits automatiquement. Toute opération prépare un aperçu de la modification ; l'application à la source reste un brouillon jusqu'à **Enregistrer et compiler**.

Quatre modèles locaux sont proposés : compteur, multiplication, liste de tâches et liste de contacts fictifs. Ils remplacent le brouillon uniquement après validation explicite. Le format portable JSON peut également être importé dans le brouillon existant. Ce n'est pas une création d'un nouvel artefact indépendant ni une galerie persistante. L'état interactif des modèles est limité à la session de l'aperçu.

Deux outils conversationnels complètent les outils existants :
- `artifact_react_patch_preview` : nom de l'artefact, version courante attendue, 1–20 opérations `add`, `replace`, `remove`, `entry`. Prévisualisation structurelle des fichiers ajoutés/modifiés/retirés ; aucune compilation, sauvegarde ou mutation.
- `artifact_react_patch` : mêmes paramètres, modifie uniquement les fichiers désignés. Les opérations add/replace fournissent le contenu intégral du fichier. Le contrôle propriétaire, la version attendue, les limites et le compilateur existants restent applicables. Prévisualiser et relire d'abord ; la prévisualisation n'est pas un jeton d'autorisation serveur. Les imports relatifs non corrigés peuvent faire échouer la compilation, sans remplacer la version précédente.

Le bootstrap React comporte une limite d'erreur de rendu locale : un échec capturé affiche un message générique dans l'aperçu, sans exposer la pile ou le texte de l'exception et sans nouveau canal vers le parent. Cela ne capture pas toutes les erreurs asynchrones, erreurs au chargement du module ou boucles infinies.

Recette supplémentaire (non exécutée lors de cette intervention) :
```bash
node --import tsx --test server/test/react-artifact-patch.test.ts server/test/react-artifact-compiler.test.ts server/test/react-artifacts.test.ts
npm run test -w web
npm run typecheck
npm run build
```
Exécuter aussi le test navigateur natif avec Chromium disponible. Vérifier les conflits de versions, l'absence de fuite de données, l'isolation, les quotas, la conservation de brouillon, les changements multifichiers et les modèles sur mobile. Les libellés du nouveau panneau restent à intégrer au système de traduction.

## C12 — Vérification temporaire et contrôle de l'aperçu (candidat)

**Vérifier sans enregistrer** compile le brouillon de l'éditeur et vérifie les quotas, sans publier de page ni créer de version. Les résultats sont des diagnostics de compilation et des mesures de taille/durée, jamais du HTML exécutable. Les erreurs ne modifient pas le projet enregistré. Une vérification peut être annulée côté client ; le signal est transmis au compilateur par la requête, sous réserve de la propagation effective de l'annulation par le serveur HTTP.

`POST /api/pages/:token/react-project/check` accepte exactement `{expectedVersionId, project}`. Route authentifiée et contrôlée par propriétaire/bot/version, corps JSON borné à 3 200 000 octets avant parsing, réponse privée no-store. Même quota de cadence par compte et même compilateur que la sauvegarde. Réponse : `{versionId, compiled:true, saved:false, durationMs, sourceFiles, sourceBytes, htmlBytes, assetBytes}`. Le moteur ne retourne pas les sources ou les ressources exécutables. Une version modifiée durant la compilation rend le résultat caduc.

L'outil `artifact_react_check` permet au bot de faire la même vérification sur un projet complet : nom d'artefact, version attendue, point d'entrée et fichiers. Le résultat ne signifie pas que l'interface fonctionne dans le navigateur.

Dans l'onglet Aperçu d'un artefact React enregistré, le panneau propose Arrêter, Redémarrer, écran adaptatif / mobile 390 px / tablette 768 px et plein écran si le navigateur l'autorise. L'arrêt ou le redémarrage détruit l'iframe et l'état local. Le changement d'onglet conserve cet état par défaut ; l'utilisateur peut choisir de détacher l'iframe lorsqu'elle est masquée. Les commandes de cycle de vie ne garantissent pas l'arrêt d'une boucle hostile bloquant le navigateur. Le délai de 10 s est uniquement un indicateur d'absence d'événement load, pas un watchdog d'exécution. La mesure de chargement ne prouve ni le rendu correct ni l'utilisation CPU/mémoire.

### Frontières de sécurité

Aucun assouplissement de la CSP, de la liste des modules autorisés ou des attributs de sandbox. Pas de nouveau canal postMessage, de clé API, de stockage partagé, de réseau libre ni d'exécution serveur de code généré. La vérification sans sauvegarde est une compilation seule ; une prévisualisation interactive de brouillon doit passer par un environnement isolé et qualifié, pas par du HTML injecté dans l'application hôte.

Avant d'activer une API ou un stockage applicatif : définir une identité d'application et de version côté serveur, une portée propriétaire, des capacités explicites et révocables, une validation stricte des messages et des schémas de données, des quotas, une politique d'effacement/export et des contrôles contre l'exfiltration. Aucun de ces accès n'est activé par C12. Les données privées restent exclues de la mémoire collective et de la collecte par défaut.

Recette supplémentaire non exécutée ici : tests `server/test/react-artifact-check-body.test.ts`, `server/test/react-artifacts.test.ts`, `server/test/react-artifact-patch.test.ts`, tests navigateur natifs, web tests, typecheck et build. Vérifier notamment les annulations, les courses entre vérification/sauvegarde, les changements de compte, la fermeture d'onglet, le plein écran iOS et les protections du bac à sable.
