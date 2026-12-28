// Shared by the conversation guards (conversation-settings-guard, conversation-surfaces-guard): reads the server's
// source to find what it appends to a conversation. Plain text reading, no TypeScript compiler.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export /** The text of each `rows.append(…)` call, read to its matching parenthesis; strings, templates and comments are skipped. */
function appendCalls(src) {
  const calls = [];
  for (let at = src.indexOf("rows.append("); at !== -1; at = src.indexOf("rows.append(", at + 1)) {
    let depth = 0, i = at + "rows.append".length, quote = null;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
      if (ch === "/" && src[i + 1] === "/") { i = src.indexOf("\n", i); if (i === -1) break; continue; }
      if (ch === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i + 2) + 1; if (i === 0) break; continue; }
      if (ch === "(") depth++;
      else if (ch === ")" && --depth === 0) break;
    }
    calls.push(src.slice(at, i + 1));
  }
  return calls;
}

/** Every server source file, with its text. */
export function serverSources(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      if (/\.ts$/.test(name) && !/\.d\.ts$/.test(name)) out.push({ path, src: readFileSync(path, "utf8") });
    }
  };
  walk(dir);
  return out;
}
