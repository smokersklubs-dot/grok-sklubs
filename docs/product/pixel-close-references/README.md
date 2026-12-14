# Maquettes Pixel Close du propriétaire

Ces six PNG sont la référence normative des écrans (docs/product/FINAL-PIXEL-CLOSE-OWNER-ACCEPTANCE.md).

- **Source** : les captures du propriétaire IMG_5426, IMG_5427, IMG_5428, IMG_5430, IMG_5431 et IMG_5432, importées dans son espace Higgsfield le 12 décembre 2026. Leurs SHA-256 d'origine sont identiques à ceux du registre (docs/recovery/PIXEL-CLOSE-REFERENCE-COVERAGE.md).
- **Recadrage** : zone utile [0,1021,1320,1847), sans redimensionnement. Résultat : 1320 × 826 px.
- **Empreintes** : celles de `SHA256SUMS` sont égales à celles que `scripts/pixel_close.py` impose.

Ne jamais modifier ces fichiers. Ne jamais s'en servir comme interface ni comme capture candidate. Comparaison :
`python3 scripts/pixel_close.py --reference-dir docs/product/pixel-close-references --candidate-dir <captures réelles> --output-dir <rapport>`.
