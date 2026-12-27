# Import de calques indépendants dans Canvix

Le parcours **Design → ouvrir un fichier JSON** accepte un document natif historique ou un manifeste de composition portable `ollobu.canvix.layers.v1`. Le second ouvre un **nouveau design** si le projet courant est enregistré ou vierge ; un brouillon non enregistré n'est jamais écrasé.

## Contrat fournisseur neutre

Le générateur ou l’outil de préparation fournit **un fichier PNG/WebP par élément raster indépendant**, puis un manifeste JSON dont l’ordre des calques va de l'arrière vers l'avant. Les textes sont déclarés comme des calques texte natifs. Exemple structurel (les chaînes base64 doivent être remplacées par de vraies images) :

```json
{
  "schema": "ollobu.canvix.layers.v1",
  "title": "Visuel client",
  "width": 1080,
  "height": 1080,
  "background": "#ffffff",
  "layers": [
    {"id":"product","name":"Produit","type":"image","x":100,"y":100,"width":880,"height":700,"src":"data:image/png;base64,BASE64_PNG"},
    {"id":"title","name":"Titre","type":"text","x":100,"y":850,"width":880,"height":100,"fontSize":64,"fontFamily":"Inter","fill":"#111111","text":"Titre modifiable"}
  ]
}
```

- PNG et WebP statiques uniquement, sources encodées réellement dans le fichier, aucune exécution SVG ni récupération d'URL.
- `id` unique, `name`, `type`, `x/y/width/height`. Optionnels : `rotation`, `opacity`, `visible`, `locked`. Pour les images, `sha256` facultatif permet de vérifier les octets. Pour les textes : contenu, taille, couleur et police système admise.
- `mask` facultatif : autre PNG/WebP avec alpha, dimensions d’origine identiques au raster. L'alpha du masque multiplie celui de la source ; tout-opaque et tout-transparent refusés. `maskSha256` facultatif.
- Limites : 100 calques importés, JSON 8 Mo, source intégrée <6 Mo de caractères, côté 8000, 16 MP par image, 64 MP cumulés. En-têtes et dimensions réelles vérifiés avant adoption du nouveau design.
- Une fois importé, chaque image peut être déplacée, recadrée, remplacée, recevoir un masque alpha indépendant et être restaurée. L'original de chaque calque et son identité restent dans les versions existantes. L'export est rendu depuis le même canvas que l'éditeur, sans poignées de sélection.

Ce format ne dépend ni de ChatGPT, ni de Codex, ni de Nano Banana, ni de ComfyUI. Les fichiers peuvent être fournis manuellement par le propriétaire ou par un connecteur autorisé. Une image aplatie unique ne comporte pas intrinsèquement les objets et le texte d'origine : ce contrat ne prétend pas les retrouver automatiquement. Les « Magic Layers » actuels séparent des couleurs ; ce n'est pas une segmentation sémantique. Le masque alpha local est un vrai détourage à partir d'une matte fournie, pas un modèle de détourage automatique.

Les abonnements aux produits tiers et leurs possibilités d'export sont distincts des API. Aucun accès automatique ou génération payante n'est activé par ce parcours.
