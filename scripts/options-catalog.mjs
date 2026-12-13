#!/usr/bin/env node
/**
 * Generates server/src/clientshared/optionscatalog.ts from docs/experience/OPTIONS-INTERFACE.csv.
 * Run `node scripts/options-catalog.mjs` after changing the CSV (or the DEPS / DELIVERY_OVERRIDES /
 * ADMIN_IDS / DESTINATIONS maps below); web/scripts/capability-client.test.mjs fails when they differ.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DESTINATIONS = {
  "Conversations": "conversations",
  "Réglages": "settings",
  "Agents": "agents",
  "Missions": "missions",
  "Créations": "creations",
  "Accueil": "home",
  "Connaissances": "knowledge",
  "Applications": "apps"
};
const DELIVERY_OVERRIDES = {
  "INT05": "built",
  "MEM07": "built",
  "MEM08": "built",
  "MEM09": "built",
  "MEM10": "built",
  "MEM13": "built",
  "MEM14": "built",
  "ART05": "built",
  "ART06": "built",
  "ART07": "built",
  "ART08": "built",
  "MED03": "built",
  "MED08": "built",
  "MED09": "built",
  "CLI05": "partial",
  "EQU07": "built",
  "SEC08": "built"
};
const DEPS = {
  "INT01": "models",
  "INT02": "models",
  "INT03": "models",
  "INT06": "models",
  "INT07": "models",
  "INT08": "models",
  "INT10": "models",
  "INT11": "models",
  "INT13": "models",
  "REC01": "models",
  "REC02": "models",
  "REC03": "models",
  "REC04": "models",
  "REC05": "models",
  "REC06": "models",
  "REC07": "models",
  "REC08": "models",
  "REC09": "models",
  "AGT01": "models",
  "AGT02": "models",
  "AGT03": "models",
  "AGT04": "models",
  "MED01": "images",
  "MED03": "images",
  "MED04": "video",
  "MED07": "images",
  "MED08": "video",
  "MED09": "video",
  "VOI01": "voice",
  "VOI02": "voice",
  "VOI03": "voice",
  "VOI04": "voice",
  "VOI06": "voice",
  "CON02": "mail",
  "CON03": "calendar",
  "CON04": "drive",
  "CON05": "slack",
  "CON06": "github",
  "ORD01": "computer",
  "ORD02": "computer",
  "ORD03": "computer",
  "ORD04": "computer",
  "ORD05": "devices",
  "ORD06": "computer",
  "ORD07": "devices",
  "CLI03": "push",
  "EQU05": "models",
  "EQU06": "models"
};
const ADMIN_IDS = new Set(["SEC04", "SEC06", "SEC09", "OPS01", "OPS02", "OPS03", "OPS06", "OPS07", "ENT01", "ENT02", "ENT03", "ENT04", "ENT05", "ENT06", "ENT07"]);
const HEADER = "/**\n * WRITTEN BY scripts/options-catalog.mjs FROM docs/experience/OPTIONS-INTERFACE.csv — do not edit by hand: change the CSV\n * (or the script's DEPS) and run `node scripts/options-catalog.mjs`; web/scripts/options-catalog.test.mjs fails when they differ.\n *\n * The 142 options of the catalogue as the capability projection reads them (clientshared/capabilities.ts\n * optionCapability): destination, what is delivered, what a built option needs, server administration.\n */\nimport type { OptionRow } from \"./capabilities.js\";\n\n";

function parseCsv(text) {
  const rows = []; let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const baseDelivery = (statut) => ({ BASE: "built", EXTERNE: "external", PARTIEL: "partial" })[statut] ?? "todo";

export function catalogRows(csvPath = join(ROOT, "docs/experience/OPTIONS-INTERFACE.csv")) {
  return parseCsv(readFileSync(csvPath, "utf8")).map((r) => ({
    id: r.id,
    destination: DESTINATIONS[r.destination_cible],
    delivery: DELIVERY_OVERRIDES[r.id] ?? baseDelivery(r.statut),
    dep: DEPS[r.id] ?? null,
    admin: ADMIN_IDS.has(r.id),
  }));
}

export function render(rows) {
  const body = rows.map((r) => `  { id: ${JSON.stringify(r.id)}, destination: ${JSON.stringify(r.destination)}, delivery: ${JSON.stringify(r.delivery)}, dep: ${r.dep === null ? "null" : JSON.stringify(r.dep)}, admin: ${r.admin} },`).join("\n");
  return `${HEADER}export const OPTION_ROWS: OptionRow[] = [\n${body}\n];\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(join(ROOT, "server/src/clientshared/optionscatalog.ts"), render(catalogRows()));
}
