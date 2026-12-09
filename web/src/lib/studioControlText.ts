/** Small component-local texts for CS04.11; use the existing app locale, never raw translation keys. */
const labels={
  "fr": {
    "lutImport": "Importer ou remplacer une LUT (.cube)",
    "lutStale": "Le projet a changé. Réessaie l’import.",
    "lutInvalid": "LUT invalide : format .cube 3D normalisé, taille 2–17.",
    "maskSelect": "Masque",
    "maskNone": "Aucun masque",
    "maskCreate": "Créer un masque elliptique",
    "maskInvert": "Inverser le masque",
    "maskFeather": "Contour progressif",
    "maskWidth": "Largeur",
    "maskHeight": "Hauteur",
    "maskRotation": "Rotation (°)"
  },
  "en": {
    "lutImport": "Import or replace LUT (.cube)",
    "lutStale": "Project changed. Retry the import.",
    "lutInvalid": "Invalid LUT: normalized 3D .cube, size 2–17.",
    "maskSelect": "Mask",
    "maskNone": "No mask",
    "maskCreate": "Create ellipse mask",
    "maskInvert": "Invert mask",
    "maskFeather": "Feather",
    "maskWidth": "Width",
    "maskHeight": "Height",
    "maskRotation": "Rotation (°)"
  },
  "de": {
    "lutImport": "LUT importieren oder ersetzen (.cube)",
    "lutStale": "Projekt geändert. Import erneut versuchen.",
    "lutInvalid": "Ungültige LUT: normalisierte 3D-.cube, Größe 2–17.",
    "maskSelect": "Maske",
    "maskNone": "Keine Maske",
    "maskCreate": "Ellipsenmaske erstellen",
    "maskInvert": "Maske umkehren",
    "maskFeather": "Weiche Kante",
    "maskWidth": "Breite",
    "maskHeight": "Höhe",
    "maskRotation": "Drehung (°)"
  },
  "es": {
    "lutImport": "Importar o reemplazar LUT (.cube)",
    "lutStale": "El proyecto cambió. Repite la importación.",
    "lutInvalid": "LUT no válida: .cube 3D normalizada, tamaño 2–17.",
    "maskSelect": "Máscara",
    "maskNone": "Sin máscara",
    "maskCreate": "Crear máscara elíptica",
    "maskInvert": "Invertir máscara",
    "maskFeather": "Borde suave",
    "maskWidth": "Anchura",
    "maskHeight": "Altura",
    "maskRotation": "Rotación (°)"
  },
  "it": {
    "lutImport": "Importa o sostituisci LUT (.cube)",
    "lutStale": "Il progetto è cambiato. Riprova.",
    "lutInvalid": "LUT non valida: .cube 3D normalizzata, dimensione 2–17.",
    "maskSelect": "Maschera",
    "maskNone": "Nessuna maschera",
    "maskCreate": "Crea maschera ellittica",
    "maskInvert": "Inverti maschera",
    "maskFeather": "Bordo sfumato",
    "maskWidth": "Larghezza",
    "maskHeight": "Altezza",
    "maskRotation": "Rotazione (°)"
  },
  "pt": {
    "lutImport": "Importar ou substituir LUT (.cube)",
    "lutStale": "O projeto mudou. Tente importar novamente.",
    "lutInvalid": "LUT inválida: .cube 3D normalizada, tamanho 2–17.",
    "maskSelect": "Máscara",
    "maskNone": "Sem máscara",
    "maskCreate": "Criar máscara elíptica",
    "maskInvert": "Inverter máscara",
    "maskFeather": "Borda suave",
    "maskWidth": "Largura",
    "maskHeight": "Altura",
    "maskRotation": "Rotação (°)"
  },
  "zh": {
    "lutImport": "导入或替换 LUT（.cube）",
    "lutStale": "项目已更改，请重新导入。",
    "lutInvalid": "无效 LUT：仅支持归一化 3D .cube，大小 2–17。",
    "maskSelect": "遮罩",
    "maskNone": "无遮罩",
    "maskCreate": "创建椭圆遮罩",
    "maskInvert": "反转遮罩",
    "maskFeather": "羽化",
    "maskWidth": "宽度",
    "maskHeight": "高度",
    "maskRotation": "旋转（°）"
  }
} as const;
export type StudioControlKey=keyof typeof labels.en;
export function studioControlText(locale:string,key:StudioControlKey):string {
 return (labels[locale as keyof typeof labels]??labels.en)[key];
}
