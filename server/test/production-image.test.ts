import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// What Dockerfile.production puts in the image the customers get, against what the server reads and runs there. Every
// other test runs in the whole repository, where a folder forgotten in the image is still found. The built image itself
// is checked by scripts/check-server-image.mjs (CI).
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const dockerfile = read("Dockerfile.production").replace(/\\\r?\n/g, " ").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const finalStage = dockerfile.slice(dockerfile.findLastIndex((l) => /^FROM\s/i.test(l)));
const copies = finalStage.filter((l) => /^COPY\s/i.test(l)).map((l) => l.split(/\s+/).slice(1).filter((w) => !w.startsWith("--")));

/** The paths of the image under /app, as the repository names them. */
const shipped = copies.flatMap((words) => {
  const to = words.at(-1)!, from = words.slice(0, -1);
  return to.endsWith("/") || to === "./" ? from.map((f) => path.posix.join(to, path.posix.basename(f))) : [path.posix.normalize(to)];
});
const inImage = (p: string) => shipped.some((s) => p === s || p.startsWith(`${s}/`));

function* sources(dir: string): Generator<string> {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (e.isDirectory()) yield* sources(`${dir}/${e.name}`);
    else if (e.name.endsWith(".ts")) yield `${dir}/${e.name}`;
  }
}

/** Read while the image is built (server/dist/studio-canvas.mjs is written there), never by the running server. */
const BUILD_ONLY = new Set(["server/src/studiocanvassource.ts"]);

test("every file the server reads next to its own code is copied into the production image", () => {
  const missing: string[] = [];
  let seen = 0;
  for (const file of sources("server/src")) {
    if (BUILD_ONLY.has(file)) continue;
    for (const m of read(file).matchAll(/new URL\(\s*[`"'](\.\.\/[^`"'$]*)/g)) {
      const target = path.posix.join(path.posix.dirname(file), m[1]).replace(/\/$/, "");
      seen++;
      if (!inImage(target)) missing.push(`${file}: ${target}`);
    }
  }
  assert.ok(seen > 10, "the source is really read");
  assert.deepEqual(missing, [], "add a COPY to Dockerfile.production");
});

test("docs_read: the image holds named help pages, none of the working notes", () => {
  const pages = copies.flat().filter((w) => /^docs\/[^/]*\.md$/.test(w));
  assert.ok(pages.length > 10, "the bots still have help pages to read");
  assert.deepEqual(pages.filter((p) => p.includes("*")), [], "each page is named: a new note never goes in by itself");
  assert.deepEqual(pages.filter((p) => !existsSync(path.join(root, p))), [], "every named page exists");
  const notes = pages.filter((p) => /\/(CM\d|FIN\d|LIVE\d|MA\d|PM\d|V\d|AUDIT|CAPACITE|CLEANROOM|COUVERTURE|DEPLOIEMENT|EVAL|FEUILLE|INSTALL|PRODUCT-MASTER|RECETTE|SAUVEGARDE)/.test(p));
  assert.deepEqual(notes, []);
});

test("the programs the server starts: git and its certificates are installed, no SSH client comes with them", () => {
  const apt = finalStage.filter((l) => /\bapt-get\b[^&|;]*\binstall\b/.test(l));
  assert.equal(apt.length, 1);
  assert.match(apt[0], /--no-install-recommends/, "git recommends an SSH client: without this option it would be installed");
  for (const p of ["git", "ca-certificates", "tesseract-ocr"]) assert.match(apt[0], new RegExp(`\\s${p}(\\s|$)`), p);
  assert.doesNotMatch(finalStage.join("\n"), /openssh/i, "SSH from the server stays off (sshcomputers.ts)");
});

test("the free model without a key is off unless the operator turns it on", () => {
  assert.ok(finalStage.includes("ENV FREELLMAPI_ENABLED=0"));
  for (const f of ["docker-compose.coolify.yml", "docker-compose.vps.yml"]) assert.match(read(f), /^ {6}FREELLMAPI_ENABLED: "\$\{SKLUBOT_FREELLMAPI_ENABLED:-0\}"$/m, f);
});
