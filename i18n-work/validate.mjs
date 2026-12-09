// node validate.mjs <dir> <lang> <file-prefix...>   e.g. node validate.mjs i18n-work/ar ar web-001 web-002
import { readFileSync, existsSync } from "node:fs";
const [dir, lang, ...names] = process.argv.slice(2);
const unesc = (s) => s.replace(/\\(\\|t|n)/g, (_m, c) => (c === "n" ? "\n" : c === "t" ? "\t" : "\\"));
const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
const slots = (s) => [...s.matchAll(/\{(\w+)\|[^{}]*\}/g)].map((m) => m[0]);
const links = (s) => [...new Set([...s.matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi)].map((m) => m[1].toLowerCase()))].sort().join(" ");
const ticks = (s) => (s.match(/`/g) ?? []).length;
const bold = (s) => (s.match(/\*\*/g) ?? []).length;
const nl = (s) => (s.match(/\n/g) ?? []).length;
let bad = 0, warn = 0, total = 0;
for (const name of names) {
  const src = new Map();
  for (const line of readFileSync(`${dir}/${name}.src.tsv`, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const [id, , ...rest] = line.split("\t");
    src.set(id, unesc(rest.join("\t")));
  }
  const tf = `${dir}/${name}.${lang}.tsv`;
  if (!existsSync(tf)) { console.log(`${name}: MISSING FILE ${tf}`); bad++; continue; }
  const tr = new Map();
  for (const line of readFileSync(tf, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const m = /^(\d+)[=\t](.*)$/.exec(line);
    if (!m) { console.log(`${name}: unreadable line: ${line.slice(0, 80)}`); bad++; continue; }
    if (tr.has(m[1])) { console.log(`${name} #${m[1]}: duplicate id`); bad++; }
    tr.set(m[1], unesc(m[2]));
  }
  for (const [id, en] of src) {
    total++;
    const v = tr.get(id);
    const where = `${name} #${id}`;
    if (v === undefined) { console.log(`${where}: missing`); bad++; continue; }
    if (!v.trim()) { console.log(`${where}: empty`); bad++; continue; }
    if (ph(v) !== ph(en)) { console.log(`${where}: placeholders {${ph(v)}} instead of {${ph(en)}}`); bad++; }
    for (const s of slots(v)) if (!/^\{\w+\|[^{}|]*\|[^{}|]*\}$/.test(s)) { console.log(`${where}: bad plural slot ${s}`); bad++; }
    if (slots(v).length !== slots(en).length) { console.log(`${where}: ${slots(v).length} {n|..|..} slots instead of ${slots(en).length}`); bad++; }
    if (links(v) !== links(en)) { console.log(`${where}: link hosts changed`); bad++; }
    if (ticks(v) !== ticks(en)) { console.log(`${where}: ${ticks(v)} backticks instead of ${ticks(en)}`); bad++; }
    if (bold(v) !== bold(en)) { console.log(`${where}: warn ** count ${bold(v)} vs ${bold(en)}`); warn++; }
    if (nl(v) !== nl(en)) { console.log(`${where}: warn line breaks ${nl(v)} vs ${nl(en)}`); warn++; }
    if (en.endsWith(" ") && !v.endsWith(" ")) { console.log(`${where}: warn English ends with a space, keep a trailing space`); warn++; }
    if (v === en && /[a-z]{3,}\s+[a-z]{3,}/i.test(en)) { console.log(`${where}: warn identical to English`); warn++; }
  }
  for (const id of tr.keys()) if (!src.has(id)) { console.log(`${name} #${id}: id not in source`); bad++; }
}
console.log(`${total} texts checked: ${bad} errors, ${warn} warnings`);
process.exit(bad ? 1 : 0);
