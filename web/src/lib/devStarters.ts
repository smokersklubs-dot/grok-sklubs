/**
 * Developer Studio starter projects (docs/cleanroom/16-bolt-developer-studio.md DV05): three small one-file pages drawn
 * by Sklubot — showcase site, shop, dashboard — written into the agent's library and pinned as version 1 of a new
 * création, so the existing Atelier gives them their preview, code editor, versions, ZIP and publication. Our own
 * markup and styles; every figure and product is fictitious. Pure functions: no network, no store.
 */
export const DEV_STARTERS = ["showcase", "shop", "dashboard"] as const;
export type DevStarter = (typeof DEV_STARTERS)[number];

/** The words a starter shows, in the person's language (devStudio.tpl.* keys; lists are separated by "|"). */
export interface StarterTexts { tagline: string; strengths: string; contact: string; add: string; cart: string; total: string; metrics: string; sample: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const parts = (s: string, n: number) => { const p = s.split("|").map((x) => x.trim()).filter(Boolean); return Array.from({ length: n }, (_, i) => p[i] ?? String(i + 1)); };

const BASE_CSS = `:root{color-scheme:light dark;--ink:#1d1b26;--muted:#5d5a6b;--line:#dedbe7;--card:#ffffff;--bg:#f6f5fa;--accent:#5b4bd6}
@media (prefers-color-scheme:dark){:root{--ink:#f1f0f6;--muted:#b4b1c2;--line:#34313f;--card:#1f1d28;--bg:#15141b;--accent:#9d91ff}}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:var(--ink);background:var(--bg)}
main{max-inline-size:960px;margin-inline:auto;padding:32px 16px}h1{margin-block:0 8px}p{color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
button{font:inherit;border:0;border-radius:8px;padding:8px 14px;background:var(--accent);color:#fff;cursor:pointer}`;

function page(lang: string, title: string, css: string, body: string, script = ""): string {
  return `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${BASE_CSS}
${css}
</style>
</head>
<body>
<main>
${body}
</main>${script ? `\n<script>\n${script}\n</script>` : ""}
</body>
</html>
`;
}

/** The HTML of a starter, for a project title. Deterministic for the same inputs. */
export function starterHtml(kind: DevStarter, title: string, texts: StarterTexts, lang = "en"): string {
  const name = title.trim() || "Sklubot";
  const head = `<header><h1>${esc(name)}</h1><p>${esc(texts.tagline)}</p></header>`;
  if (kind === "showcase") {
    const cards = parts(texts.strengths, 3).map((s) => `  <article class="card"><h2>${esc(s)}</h2><p>…</p></article>`).join("\n");
    return page(lang, name, ".hero{padding-block:48px 24px}section{margin-block-start:24px}",
      `<div class="hero">${head}</div>\n<section class="grid">\n${cards}\n</section>\n<section class="card" id="contact"><h2>${esc(texts.contact)}</h2><p>contact@example.com</p></section>`);
  }
  if (kind === "shop") {
    const items = [["A", 12], ["B", 24], ["C", 39]] as const;
    const cards = items.map(([id, price]) => `  <article class="card"><h2>${esc(name)} ${id}</h2><p>${price} €</p><button type="button" data-price="${price}">${esc(texts.add)}</button></article>`).join("\n");
    return page(lang, name, ".cart{margin-block-start:24px;display:flex;justify-content:space-between;align-items:center}",
      `${head}\n<section class="grid">\n${cards}\n</section>\n<section class="card cart" aria-live="polite"><strong>${esc(texts.cart)}</strong><span>${esc(texts.total)} : <output id="total">0</output> €</span></section>`,
      `let total=0;for(const b of document.querySelectorAll("button[data-price]"))b.addEventListener("click",()=>{total+=Number(b.dataset.price);document.getElementById("total").textContent=String(total);});`);
  }
  const labels = parts(texts.metrics, 3);
  const values = [1280, 96, 94];
  const tiles = labels.map((l, i) => `  <article class="card"><p>${esc(l)}</p><strong class="big">${values[i]}${i === 2 ? " %" : ""}</strong></article>`).join("\n");
  const bars = [40, 65, 52, 80, 71, 90, 60].map((h) => `<span style="block-size:${h}%"></span>`).join("");
  return page(lang, name, ".big{font-size:32px}.bars{display:flex;align-items:flex-end;gap:8px;block-size:180px;margin-block-start:24px}.bars span{flex:1;background:var(--accent);border-radius:6px 6px 0 0}",
    `${head}\n<section class="grid">\n${tiles}\n</section>\n<section class="card"><div class="bars" role="img" aria-label="${esc(texts.sample)}">${bars}</div><p>${esc(texts.sample)}</p></section>`);
}

/** The library file name of a starter project: the title as a slug, `.html`, a suffix when the name is taken (try 1, 2…). */
export function starterPath(title: string, attempt = 1): string {
  const slug = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "projet";
  return attempt > 1 ? `${slug}-${attempt}.html` : `${slug}.html`;
}
