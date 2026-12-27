# PDF d'impression dans Canvix (écran Design existant)

- La sortie PDF reste une image JPEG RVB par page. Les sources et le document éditable restent intacts.
- Le réglage **96, 150 ou 300 dpi** fixe les dimensions physiques de chaque page exportée ; il ne crée pas de nouveaux pixels ni de détail artificiel. 96 dpi conserve les anciennes dimensions PDF.
- A4/A5 à 300 dpi et variantes avec **3 mm de fond perdu par côté** sont disponibles dans les formats de document. Les dimensions en pixels sont arrondies au pixel le plus proche. Exemple A4 avec fond perdu : 2551×3579 pixels, taille complète ≈216×303 mm ; taille de coupe ≈210×297 mm.
- La taille réelle en mm et la taille de coupe sont indiquées avant export, pour chaque page sélectionnée. L'export refuse un fond perdu impossible, une page invalide ou un raster dont les dimensions n'ont pas été conservées.
- Le fond perdu n'est pas généré : le créateur doit dessiner le contenu jusqu'aux bords de l'artboard complet. Le PDF renseigne MediaBox/BleedBox et TrimBox quand 3 mm sont choisis. Aucun trait de coupe, PDF/X, texte vectoriel, profil d’impression ou conversion CMJN n'est annoncé.
- Avant production, faire valider par l'imprimeur le BAT et ses exigences de couleurs, fond perdu, profil et découpe.

Recette : une image synthétique 2551×3579 a été exportée avec le véritable moteur PDF, puis relue par Poppler. PDF MediaBox 612,24×858,96 points, TrimBox inset 8,5039 points. Le flux JPEG source est intégré octet pour octet ; `pdfimages -list` indique RGB 2551×3579, 300×300 ppi ; rendu `pdftoppm -r 300` 2551×3579 et centres des aplats rouge/bleu vérifiés. Cela valide le writer sur cette image, pas la qualité de tous les exports d'un appareil physique. Le test navigateur du vrai écran est ajouté aux contrôles CI.
