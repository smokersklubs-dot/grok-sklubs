#!/usr/bin/env node
// What a built server image really holds: the ready-made bots, skills and team templates the server finds in it (against
// this repository's own lists), the programs it starts, and the help pages the bots read.
//   docker build -t sklubot-server -f Dockerfile.production . && node scripts/check-server-image.mjs sklubot-server
// No network, no host folder, a disposable empty data folder. server/test/production-image.test.ts reads the Dockerfile only.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

const image = process.argv[2];
if (!image) { console.error("usage: node scripts/check-server-image.mjs <image>"); process.exit(2); }
const server = new URL("../server/", import.meta.url);
const json = (p) => JSON.parse(readFileSync(new URL(p, server), "utf8"));
const expected = {
  bots: json("catalogue/catalogue.json").bots.length,
  skills: json("skills-library/catalog.json").skills.length,
  templates: readdirSync(new URL("templates/", server)).filter((f) => /^[a-z0-9-]+\.md$/.test(f)).length,
};

// Runs in the image, from /app: the server's own modules say what they find.
const inside = `
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
const { catalogueItems } = await import("./server/dist/botcatalogue.js");
const { libraryEntries } = await import("./server/dist/skillslibrary.js");
const { builtinTemplates } = await import("./server/dist/teamfile.js");
const { docFiles } = await import("./server/dist/agent/caretools.js");
const runs = (name, arg) => { const r = spawnSync(name, [arg], { encoding: "utf8" }); return !r.error && r.status === 0; };
console.log("RESULT " + JSON.stringify({ bots: catalogueItems().length, skills: libraryEntries().length, templates: builtinTemplates().length,
  docs: docFiles().length, git: runs("git", "--version"), ssh: runs("ssh", "-V"), docker: runs("docker", "--version"), tesseract: runs("tesseract", "--version"),
  certificates: existsSync("/etc/ssl/certs/ca-certificates.crt"), freeModel: process.env.FREELLMAPI_ENABLED ?? "" }));
process.exit(0);
`;
const out = execFileSync("docker", ["run", "--rm", "-i", "--network", "none", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
  "--tmpfs", "/tmp:rw,nosuid,nodev,size=64m", "--tmpfs", "/data:rw,nosuid,nodev,size=128m", "--memory", "1g",
  "-e", "SESSION_SECRET=image-check-only-image-check-only", "-e", "NO_SCHEDULER=1", "--entrypoint", "node", image, "--input-type=module", "-"],
{ input: inside, encoding: "utf8", timeout: 120_000, stdio: ["pipe", "pipe", "inherit"] });
const found = JSON.parse(out.split("\n").find((l) => l.startsWith("RESULT "))?.slice(7) ?? "null");
if (!found) { console.error("The image gave no answer."); process.exit(1); }

const wrong = [];
for (const [name, n] of Object.entries(expected)) if (!n || found[name] !== n) wrong.push(`${name}: ${found[name]} in the image, ${n} in the repository`);
if (!found.docs) wrong.push("docs: no help page for the bots");
for (const name of ["git", "docker", "tesseract", "certificates"]) if (!found[name]) wrong.push(`${name}: missing`);
if (found.ssh) wrong.push("ssh: an SSH client is installed (server/src/sshcomputers.ts keeps SSH off)");
if (found.freeModel !== "0") wrong.push(`FREELLMAPI_ENABLED: "${found.freeModel}" by default instead of 0`);
console.log(JSON.stringify(found));
if (wrong.length) { console.error(`${image}:\n- ${wrong.join("\n- ")}`); process.exit(1); }
console.log(`${image}: complete`);
