/** Export only the shipped vocabulary. No database or credentials are required. */
import { writeFileSync } from "node:fs";
import { briefs } from "../../server/src/agent/methodbriefs.ts";
import { individualMethods } from "../../server/src/agent/workmethods.ts";

const output = process.argv[2];
if (!output) throw new Error("Specify a private output file for the method catalogue.");
const terms = [
  ...Object.entries(briefs).map(([id, entry]) => ({ id: "sklubot/" + id, keywords: entry.keywords, check: entry.fr })),
  ...individualMethods.map(({ id, name, body }) => ({ id: "guide/" + id, keywords: name, check: body.split("\n")[0] })),
];
writeFileSync(output, JSON.stringify(terms, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
console.log(terms.length + " procédures communes exportées.");
