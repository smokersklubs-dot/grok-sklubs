/** Small, offline glossary for two different fallbacks. Each line is a single
 * concept. Aliases do not learn from messages and never identify an account. */
const work = [
  "invoice invoices facture factures factura facturas fatura faturas fattura fatture rechnung rechnungen",
  "vat tva iva mwst",
  "estimate estimates devis presupuesto presupuestos preventivo preventivi orcamento kostenvoranschlag",
  "supplier suppliers fournisseur fournisseurs proveedor proveedores fornecedor fornecedores fornitore fornitori lieferant lieferanten",
  "carrier carriers transporteur transporteurs transportista transportistas transportadora corriere spediteur",
  "shipment shipments expedition expeditions envio envios spedizione versand",
  "delivery livraison livraisons entrega entregas consegna lieferung",
  "warehouse warehouses entrepot entrepots almacen armazem magazzino lagerhaus",
  "deadline deadlines echeance echeances plazo plazos prazo prazos scadenza frist",
  "meeting meetings reunion reunions reuniao riunione besprechung",
  "client clients customer customers cliente clientes clienti kunde kunden",
  "refund refunds remboursement remboursements reembolso reembolsos rimborso erstattung",
  "video videos filmati videoclip",
  "subtitles subtitle subtitulos sottotitoli legendas untertitel",
  "voiceover narration locucion narracao sprecherstimme",
  "animation animations animacion animacoes animazione",
  "thumbnail thumbnails miniature miniatures miniatura miniaturas vorschaubild",
  "soundtrack soundtracks tonspur",
  "repository repositories depot depots repositorio repositorios",
  "branch branches branche rama ramas zweig",
  "deployment deployments deploiement deploiements despliegue bereitstellung",
  "backup backups sauvegarde sauvegardes sicherung",
  "translation translations traduction traductions traduccion traducao traduzione ubersetzung",
];
const personal = [
  "coffee cafe kaffee caffe",
  "allergy allergies allergic allergie allergique allergiques alergia alergias allergia allergisch",
  "dentist dentists dental dentiste dentistes dentaire dentaires denti dents dentista zahnarzt",
  "doctor doctors medecin medecins docteur docteurs medico medici arzt",
  "appointment appointments cita citas termin termine appuntamento",
];
/** Takes already folded words. A caller that stems words builds its own index. */
export function conceptIndex(normalize: (word: string) => string, privateRecall = false) {
  const index = new Map<string, string>();
  for (const row of privateRecall ? [...work, ...personal] : work) {
    const aliases = row.split(" ");
    for (const alias of aliases) index.set(normalize(alias), aliases[0]);
  }
  return index;
}
