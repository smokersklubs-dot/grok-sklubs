export type CrmIntent =
  | { kind: "read"; reference?: string; name?: string }
  | { kind: "write"; reference?: string; name?: string; summary: string }
  | { kind: "approvals" }
  | { kind: "usage"; mode: "read" | "write"; slash: boolean };

const slash = /^\/crm(?:\s|$)/i;
const slashWrite = /^\/crm\s+demande(?:\s|$)/i;
const id = String.raw`([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})`;
const slashReadPattern = new RegExp(String.raw`^/crm\s+${id}$`, "i");
const slashWritePattern = new RegExp(String.raw`^/crm\s+demande\s+${id}\s+([\s\S]+)$`, "i");

const opening = String.raw`^(?:jiren(?:\s*[,:\u2014-]|\s)\s*)?(?:(?:peux-tu|tu peux|pourrais-tu|merci de)\s+)?`;
const find = String.raw`(?:retrouve(?:r)?|trouve(?:r)?|cherche(?:r)?|recherche(?:r)?|ouvre|ouvrir|affiche(?:r)?)`;
const client = String.raw`(?:(?:la fiche (?:du client |de |client )|le client |la marque |le dossier (?:du client |de ))\s*)?`;
const requiredClient = String.raw`(?:la fiche (?:du client |de |client )|le client |la marque |le dossier (?:du client |de ))`;
const create = String.raw`(?:cr[ée](?:e|er)|pr[ée]pare(?:r)?|ajoute(?:r)?|propose(?:r)?|enregistre(?:r)?)\s+une\s+(?:nouvelle\s+)?(?:demande|proposition)(?:\s+client)?(?:\s+crm)?(?:\s+à\s+(?:faire\s+)?valid(?:er|ation))?`;
const inCrm = String.raw`\s+(?:dans|sur)\s+(?:le\s+)?crm`;
const details = String.raw`(?:\s*[:：–—]\s*|\s+(?:pour|avec (?:comme )?(?:objet|texte))\s+)([\s\S]+)`;
const directDetails = String.raw`(?:\s*[:：–—]\s*|\s+(?:qui demande|avec (?:comme )?(?:objet|texte))\s+)([\s\S]+)`;
const combined = new RegExp(String.raw`${opening}${find}\s+${client}(.{1,160}?)(?:${inCrm})?\s+et\s+${create}(?:${inCrm})?${details}$`, "iu");
const direct = new RegExp(String.raw`${opening}${create}(?:${inCrm})?\s+pour\s+${client}(.{1,160}?)(?:${inCrm})?${directDetails}$`, "iu");
const findPattern = new RegExp(String.raw`${opening}${find}\s+${client}(.{1,160}?)${inCrm}[.!?]?$|${opening}${find}\s+(?:dans|sur)\s+(?:le\s+)?crm\s+${client}(.{1,160}?)[.!?]?$`, "iu");
const findClientPattern = new RegExp(String.raw`${opening}${find}\s+${requiredClient}(.{1,160}?)[.!?]?$`, "iu");
const startsWrite = new RegExp(String.raw`${opening}${create}`, "iu");
const startsFind = new RegExp(String.raw`${opening}${find}\s+`, "iu");
const approvals = /^(?:jiren[,:]?\s+)?(?:(?:peux-tu|tu peux)\s+)?(?:montre(?:r|-moi)?|affiche(?:r|-moi)?|liste(?:r|-moi)?|ouvre|quelles sont)\s+(?:les\s+)?(?:demandes|propositions)(?:\s+clients?)?(?:\s+crm)?\s+(?:en attente(?: de validation)?|à valider)(?:\s+(?:dans|sur)\s+(?:le\s+)?crm)?\s*[.!?]?$/iu;

function cleanName(value: string) {
  return value.trim().replace(/^(?:[«“"]\s*)|(?:\s*[»”"])$/gu, "").trim();
}

function writeIntent(target: { reference?: string; name?: string }, summary: string, fromSlash: boolean): CrmIntent {
  const clean = summary.trim();
  return clean.length >= 3 && clean.length <= 2000
    ? { kind: "write", ...target, summary: clean }
    : { kind: "usage", mode: "write", slash: fromSlash };
}

/** Recognize explicit requests without passing client names or proposal contents to the bot's model. */
export function crmIntent(input: string): CrmIntent | null {
  const text = input.trim();
  if ((/\bcrm\b/iu.test(text) && approvals.test(text)) || /^\/crm\s+(?:validations|demandes)$/i.test(text)) return { kind: "approvals" };
  if (slash.test(text)) {
    const write = slashWrite.test(text);
    const match = (write ? slashWritePattern : slashReadPattern).exec(text);
    if (!match) return { kind: "usage", mode: write ? "write" : "read", slash: true };
    const reference = match[1].toLowerCase();
    return write ? writeIntent({ reference }, match[2], true) : { kind: "read", reference };
  }

  if (text.length <= 2400) {
    // Twenty blanks in a row and more say nothing: each of them would be tried in every place a sentence may have one.
    const said = text.replace(/(?<!\s)\s{20,}/gu, (run) => (run.includes("\n") ? "\n\n" : " "));
    const write = combined.exec(said) ?? direct.exec(said);
    if (write && /\bcrm\b|à\s+(?:faire\s+)?valider/iu.test(said.slice(0, -write[2].length))) {
      return writeIntent({ name: cleanName(write[1]) }, write[2], false);
    }
    const match = findPattern.exec(said) ?? findClientPattern.exec(said);
    const candidate = match?.[1] ?? match?.[2];
    // Other instructions in the same sentence need clarification instead of becoming part of the name.
    if (candidate && !/\s+et\s+(?:cr[ée]|ajoute|pr[ée]pare|enregistre|propose|fais|envoie|modifie|supprime)\p{L}*/iu.test(candidate)) {
      return { kind: "read", name: cleanName(candidate) };
    }
  }

  const firstLine = text.slice(0, 360).split(/\r?\n/)[0];
  if (/\bcrm\b/iu.test(firstLine) && (startsWrite.test(firstLine) || startsFind.test(firstLine))) {
    return { kind: "usage", mode: startsWrite.test(firstLine) || /\bet\s+(?:cr[ée]|ajoute|pr[ée]pare|enregistre|propose)/iu.test(firstLine) ? "write" : "read", slash: false };
  }
  return null;
}
