// The catalogue of options (docs/experience/OPTIONS-INTERFACE.csv, 142 rows) as the server's capability projection
// reads it: server/src/clientshared/optionscatalog.ts is WRITTEN by this script from the CSV, so the two never drift.
//
//   node scripts/options-catalog.mjs           # rewrite optionscatalog.ts from the CSV
//   node scripts/options-catalog.mjs --check   # exit 1 when optionscatalog.ts is not what the CSV gives (web/scripts/options-catalog.test.mjs does the same)
//
// Per row: its destination (the CSV's `destination_cible`), what is delivered (`statut`: BASE and LIVRE are built,
// PARTIEL partial, A_FAIRE not built yet, EXTERNE a provider's or the deployment's limit), whether it is server
// administration (`visibilite_cible` ADMINISTRATION_DROITS_REQUIS: the server's owner only), and what a built row needs
// from the account to work (DEPS below: a model, a computer, an app account…; read from the row's
// `condition_disponibilite`, kept here as code because it decides a state).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CSV = join(ROOT, "docs/experience/OPTIONS-INTERFACE.csv");
const OUT = join(ROOT, "server/src/clientshared/optionscatalog.ts");

/** What a built option needs before it works, by row. Rows not listed need nothing more than a signed-in account. */
export const DEPS = {
  models: ["INT01", "INT02", "INT03", "INT06", "INT07", "INT08", "INT10", "INT11", "INT13", "REC01", "REC02", "REC03", "REC04", "REC05", "REC06", "REC07", "REC08", "REC09", "AGT01", "AGT02", "AGT03", "AGT04", "EQU05", "EQU06"],
  computer: ["ORD01", "ORD02", "ORD03", "ORD04", "ORD06"],
  devices: ["ORD05", "ORD07"],
  voice: ["VOI01", "VOI02", "VOI03", "VOI04", "VOI06"],
  images: ["MED01", "MED03", "MED07"],
  video: ["MED04", "MED08", "MED09"],
  push: ["CLI03"],
  mail: ["CON02"],
  calendar: ["CON03"],
  drive: ["CON04"],
  slack: ["CON05"],
  github: ["CON06"],
};
const DESTINATION = { Accueil: "home", Conversations: "conversations", Missions: "missions", "Créations": "creations", Connaissances: "knowledge", Agents: "agents", Applications: "apps", "Réglages": "settings" };
const DELIVERY = { BASE: "built", LIVRE: "built", PARTIEL: "partial", A_FAIRE: "todo", AJOUT: "todo", EXTERNE: "external" };

/** RFC 4180 rows (quoted fields, doubled quotes, commas and newlines inside quotes). */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

export function catalogRows(text = readFileSync(CSV, "utf8")) {
  const depOf = new Map(Object.entries(DEPS).flatMap(([dep, ids]) => ids.map((id) => [id, dep])));
  return parseCsv(text).map((r) => {
    const destination = DESTINATION[r.destination_cible];
    const delivery = DELIVERY[r.statut];
    if (!destination) throw new Error(`${r.id}: unknown destination « ${r.destination_cible} »`);
    if (!delivery) throw new Error(`${r.id}: unknown status « ${r.statut} »`);
    return { id: r.id, destination, delivery, dep: delivery === "built" || delivery === "partial" ? depOf.get(r.id) ?? null : null, admin: r.visibilite_cible.includes("ADMINISTRATION_DROITS_REQUIS") };
  });
}

export function render(rows) {
  const line = (r) => `  { id: ${JSON.stringify(r.id)}, destination: ${JSON.stringify(r.destination)}, delivery: ${JSON.stringify(r.delivery)}, dep: ${JSON.stringify(r.dep)}, admin: ${r.admin} },`;
  return `/**
 * WRITTEN BY scripts/options-catalog.mjs FROM docs/experience/OPTIONS-INTERFACE.csv — do not edit by hand: change the CSV
 * (or the script's DEPS) and run \`node scripts/options-catalog.mjs\`; web/scripts/options-catalog.test.mjs fails when they differ.
 *
 * The ${rows.length} options of the catalogue as the capability projection reads them (clientshared/capabilities.ts
 * optionCapability): destination, what is delivered, what a built option needs, server administration.
 */
import type { OptionRow } from "./capabilities.js";

export const OPTION_ROWS: OptionRow[] = [
${rows.map(line).join("\n")}
];
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const want = render(catalogRows());
  if (process.argv.includes("--check")) {
    let have = "";
    try { have = readFileSync(OUT, "utf8"); } catch { /* missing */ }
    if (have !== want) { console.error("server/src/clientshared/optionscatalog.ts differs from docs/experience/OPTIONS-INTERFACE.csv: run node scripts/options-catalog.mjs"); process.exit(1); }
    console.log(`optionscatalog.ts matches the CSV (${catalogRows().length} rows)`);
  } else {
    writeFileSync(OUT, want);
    console.log(`wrote ${OUT}`);
  }
}
