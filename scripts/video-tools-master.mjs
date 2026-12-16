// VIDEO TOOLS MASTER : valide le registre des outils du studio vidéo et génère la matrice.
//   node scripts/video-tools-master.mjs           écrit docs/video-tools/MATRICE-OUTILS-VIDEO.md
//   node scripts/video-tools-master.mjs --check   échoue si le registre est invalide ou la matrice périmée
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = p => readFileSync(join(root, p), "utf8");
export const registryPath = "docs/video-tools/VIDEO-TOOLS-MASTER.json";
export const matrixPath = "docs/video-tools/MATRICE-OUTILS-VIDEO.md";
const GAPS = new Set(["bot", "ui", "ui-mobile", "test", "import", "timeline", "export-réel", "audio-réel", "modèle-réel"]);
const PRIORITIES = new Set(["P0", "P1", "P2"]);

/** Tool names and timeline operations that really exist in the server code. */
export function knownCommands() {
  const names = new Set();
  for (const f of readdirSync(join(root, "server/src"), { recursive: true }).filter(f => String(f).endsWith(".ts")))
    for (const m of read("server/src/" + f).matchAll(/(?:name:\s*|tool\()"((?:video|image)_[a-z_]+)"/g)) names.add(m[1]);
  const ops = new Set([...read("server/src/studioops.ts").matchAll(/case "([a-z_]+)"/g)].map(m => m[1]));
  return { names, ops };
}

export function validate(doc) {
  const errors = [], { names, ops } = knownCommands(), ids = new Set();
  for (let i = 1; i <= 30; i++) if (!doc.families[i]) errors.push(`famille ${i} absente`);
  for (const t of doc.tools) {
    const at = t.id;
    if (ids.has(t.id)) errors.push(`${at}: identifiant en double`);
    ids.add(t.id);
    if (!doc.families[t.family]) errors.push(`${at}: famille inconnue`);
    if (!doc.states[t.state]) errors.push(`${at}: état inconnu`);
    if (!PRIORITIES.has(t.priority)) errors.push(`${at}: priorité inconnue`);
    for (const g of t.gaps) if (!GAPS.has(g)) errors.push(`${at}: lacune inconnue « ${g} »`);
    for (const f of [...t.engine, ...t.ui, ...t.tests]) if (!existsSync(join(root, f))) errors.push(`${at}: fichier absent ${f}`);
    for (const b of t.bot) {
      const [tool, op] = b.split(":");
      if (op ? tool !== "video_studio_edit" || !ops.has(op) : !names.has(tool)) errors.push(`${at}: commande bot inconnue « ${b} »`);
    }
    const exists = t.engine.length > 0;
    if (t.state === "Q") {
      if (!t.tests.length) errors.push(`${at}: « qualifié » sans test`);
      if (t.gaps.length) errors.push(`${at}: « qualifié » avec lacunes ${t.gaps}`);
      if (!t.bot.length && !t.ui.length) errors.push(`${at}: « qualifié » sans accès bot ni interface`);
    }
    if (t.state === "R" && (!exists || !t.gaps.length)) errors.push(`${at}: « à raccorder » exige du code et au moins une lacune`);
    if (t.state === "I" && !exists) errors.push(`${at}: « incomplet » sans code`);
    if (t.state === "M" && (exists || t.bot.length || t.tests.length)) errors.push(`${at}: « manquant » avec du code ou des tests`);
    if (t.state === "H" && t.compute === "cpu") errors.push(`${at}: « matériel incompatible » sans exigence de calcul`);
    if (t.ui.length && !t.bot.length && !t.gaps.includes("bot") && t.state !== "M") errors.push(`${at}: outil visible sans commande bot ni lacune « bot »`);
  }
  return errors;
}

export function matrix(doc) {
  const label = doc.states, count = f => Object.keys(label).map(s => doc.tools.filter(t => t.family == f && t.state === s).length);
  const lines = ["# Matrice des outils du Studio Vidéo (VIDEO TOOLS MASTER)", "",
    "Fichier généré par `node scripts/video-tools-master.mjs` à partir de [VIDEO-TOOLS-MASTER.json](VIDEO-TOOLS-MASTER.json). Ne pas l'éditer à la main.", "",
    "## Ce que cette matrice affirme et n'affirme pas", "",
    "- « Existant qualifié » signifie : code, accès par l'interface ou par un bot, et un test automatisé hors ligne qui passe. Cela ne couvre ni la fluidité sur téléphone, ni la fidélité d'un export réel, ni un modèle réel.",
    "- Aucun outil n'a été vérifié sur un appareil iOS ou Android. Seul l'export MP4 a été rejoué avec FFmpeg et Chromium réels (test `studio-pipeline-e2e`) ; HyperFrames et les techniques d'animation ne l'ont pas été.",
    "- Le catalogue cible n'a pas été gonflé : une capacité sans implémentation trouvée est « manquante », pas planifiée comme faite.", "",
    "## Synthèse", "", `| N° | Famille | ${Object.values(label).join(" | ")} | Total |`, `| --- | --- | ${Object.keys(label).map(() => "---:").join(" | ")} | ---: |`];
  const total = Object.keys(label).map(() => 0);
  for (const f of Object.keys(doc.families)) { const n = count(f); n.forEach((v, i) => total[i] += v); lines.push(`| ${f} | ${doc.families[f]} | ${n.join(" | ")} | ${n.reduce((a, b) => a + b, 0)} |`); }
  lines.push(`| | **Total** | ${total.map(v => `**${v}**`).join(" | ")} | **${total.reduce((a, b) => a + b, 0)}** |`, "",
    "## Correspondance avec les commandes illustratives", "", "| Illustratif | Contrat réel du dépôt |", "| --- | --- |", ...doc.mapping.map(m => `| \`${m.illustrative}\` | ${m.contract} |`), "");
  for (const f of Object.keys(doc.families)) {
    lines.push(`## ${f}. ${doc.families[f]}`, "", "| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |", "| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const t of doc.tools.filter(x => x.family == f)) {
      const base = p => `\`${p.split("/").pop()}\``;
      const note = [t.gaps.length ? "à faire : " + t.gaps.join(", ") : "", t.compute !== "cpu" ? "calcul : " + t.compute : "", t.note].filter(Boolean).join(". ");
      lines.push(`| ${t.name} (\`${t.id}\`) | ${label[t.state]} | ${t.priority} | ${t.bot.map(b => `\`${b}\``).join(", ") || "—"} | ${t.engine.map(base).join(", ") || "—"} | ${t.ui.map(base).join(", ") || "—"} | ${t.tests.map(base).join(", ") || "—"} | ${note || "—"} |`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const doc = JSON.parse(read(registryPath)), errors = validate(doc), out = matrix(doc);
  if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
  if (process.argv.includes("--check")) {
    if (!existsSync(join(root, matrixPath)) || read(matrixPath) !== out) { console.error("MATRICE-OUTILS-VIDEO.md périmée : relancer node scripts/video-tools-master.mjs"); process.exit(1); }
  } else writeFileSync(join(root, matrixPath), out);
  console.log(`${doc.tools.length} outils, registre valide.`);
}
