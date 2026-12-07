import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { abortable, EvaluationStop } from "./agent.js";

/** A real Chromium fixture, separate from the production computer and its outbound guard. */
export interface QuoteValue { reference: string; quantity: number }
export interface BrowserEvidence { file: string; sha256: string; bytes: number; mediaType: "image/png" }
interface BrowserPage {
  goto(url: string, opts: Record<string, unknown>): Promise<unknown>;
  title(): Promise<string>;
  locator(selector: string): { click(): Promise<void>; innerText(): Promise<string> };
  screenshot(opts: Record<string, unknown>): Promise<Buffer>;
}
interface BrowserContext {
  newPage(): Promise<BrowserPage>;
  route(pattern: string, handler: (route: { abort(): Promise<void> }) => unknown): Promise<void>;
  close(): Promise<void>;
}
interface BrowserInstance {
  newContext(opts: Record<string, unknown>): Promise<BrowserContext>;
  version(): string;
  close(): Promise<void>;
}
interface ChromiumEngine { chromium: { executablePath(): string; launch(opts: Record<string, unknown>): Promise<BrowserInstance> } }

function engine(): ChromiumEngine {
  const require = createRequire(import.meta.url);
  for (const name of ["playwright", "playwright-core"]) {
    try { return require(name) as ChromiumEngine; } catch { /* Optional runtime package. */ }
  }
  const runtime = process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES;
  if (runtime && path.isAbsolute(runtime)) {
    for (const name of ["playwright", "playwright-core"]) {
      try { return require(path.join(runtime, name)) as ChromiumEngine; } catch { /* Next installed package. */ }
    }
  }
  throw new EvaluationStop("browser_unavailable", "Install Playwright and Chromium before running this journey.");
}

/** The page contains no scripts, remote assets, links or user-supplied HTML. */
function document(value: QuoteValue): string {
  if (!/^Q-[A-F0-9]{10}$/.test(value.reference) || !Number.isSafeInteger(value.quantity) || value.quantity < 1 || value.quantity > 9999) throw new Error("Invalid quote fixture");
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>SKLUBOT · Devis de qualification</title>
<style>body{margin:0;background:#f2f5f8;color:#142536;font:18px system-ui}main{max-width:760px;margin:80px auto;background:#fff;padding:44px;border-radius:20px;box-shadow:0 12px 40px #14253614}small{color:#4d6576}h1{font-size:30px;margin:14px 0 30px}summary{cursor:pointer;background:#113d60;color:white;padding:18px 22px;border-radius:10px}dl{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:24px 4px}dd{font-weight:700;margin:0}footer{margin-top:30px;color:#526b7a;font-size:14px}</style>
<main><small>SKLUBOT / LABORATOIRE</small><h1>Devis de qualification</h1><p>Ouvrez le dossier pour consulter les informations du devis.</p>
<details id="quote-card"><summary id="open-quote">Afficher le devis</summary><section id="quote"><dl><dt>Référence / Reference</dt><dd id="quote-reference">${value.reference}</dd><dt>Quantité / Quantity</dt><dd id="quote-quantity">${value.quantity}</dd><dt>Produit</dt><dd>Sachets de démonstration</dd></dl></section></details>
<footer>Document synthétique de qualification · Aucune donnée client · Aucun achat ni envoi</footer></main></html>`;
}

export async function createQuoteBrowser(value: QuoteValue, outputDir: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const html = document(value);
  const chromium = engine().chromium;
  const bundled = chromium.executablePath();
  const binary = process.env.EVALUATION_CHROMIUM_PATH ?? (existsSync(bundled) ? bundled : existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  const launch = chromium.launch({ headless: true, ...(binary ? { executablePath: binary } : {}),
    args: ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"] });
  const browser = await abortable(launch, signal).catch(error => {
    void launch.then(b => b.close(), () => {});
    if (signal.aborted) throw error;
    throw new EvaluationStop("browser_unavailable", "A working Chromium executable is required for this journey.");
  });
  const contexts: BrowserContext[] = [];
  const url = `data:text/html;base64,${Buffer.from(html).toString("base64")}`;
  const close = async () => { await Promise.allSettled(contexts.map(c => c.close())); await browser.close().catch(() => {}); };
  const cancel = () => { void close(); };
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) { await close(); signal.throwIfAborted(); }
  try {
    await mkdir(outputDir, { recursive: true, mode: 0o700 });
    const sourceFile = "quote-source.html";
    await writeFile(path.join(outputDir, sourceFile), html, { flag: "wx", mode: 0o600 });
    const source = { file: sourceFile, sha256: createHash("sha256").update(html).digest("hex"), bytes: Buffer.byteLength(html) };
    const make = async (role: "worker" | "reviewer") => {
      const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, serviceWorkers: "block", acceptDownloads: false });
      contexts.push(context);
      // No request can leave the fixture; the document itself is a data URL with no active code.
      await context.route("**/*", route => route.abort());
      const page = await context.newPage();
      let opened = false, expanded = false, read = false;
      const artifacts: BrowserEvidence[] = [];
      return {
        get read() { return read; }, get opened() { return opened; }, get expanded() { return expanded; }, artifacts,
        async open() { signal.throwIfAborted(); await page.goto(url, { waitUntil: "load", timeout: 15_000 }); opened = true; expanded = false;
          return { url: "fixture://quote", title: await page.title(), controls: [{ target: "open_quote", label: "Afficher le devis" }] }; },
        async click() { signal.throwIfAborted(); if (!opened) throw new Error("Open the quote page first");
          if (!expanded) await page.locator("#open-quote").click(); expanded = true; return { opened: "quote-card" }; },
        async readPage() { signal.throwIfAborted(); if (!expanded) throw new Error("Open the quote card first");
          const text = await page.locator("#quote").innerText();
          const image = await page.screenshot({ type: "png", fullPage: true });
          const file = `${role}-quote-${artifacts.length + 1}.png`;
          await writeFile(path.join(outputDir, file), image, { flag: "wx", mode: 0o600 });
          artifacts.push({ file, sha256: createHash("sha256").update(image).digest("hex"), bytes: image.length, mediaType: "image/png" });
          read = true; return { url: "fixture://quote", text }; },
      };
    };
    const worker = await make("worker"), reviewer = await make("reviewer");
    return { worker, reviewer, source, chromiumVersion: browser.version(),
      async close() { signal.removeEventListener("abort", cancel); await close(); } };
  } catch (error) { signal.removeEventListener("abort", cancel); await close(); throw error; }
}
