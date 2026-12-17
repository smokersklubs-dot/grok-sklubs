import { createRequire } from "node:module";
import { posix } from "node:path";
import { context, type BuildContext, type Loader, type Message, type Plugin } from "esbuild";

/** Our portable source format, not a Claude/Grok/OpenAI export format. */
export const REACT_PROJECT_FILE = "artifact-project.json";
export const REACT_PROJECT_FORMAT = "sklubot-react-project";
export interface ReactSource { path: string; content: string }
export interface ReactProject { format: typeof REACT_PROJECT_FORMAT; version: 1; entry: string; files: ReactSource[] }
export interface ReactDiagnostic { file?: string; line?: number; column?: number; message: string }
export class ReactArtifactError extends Error {
  constructor(message: string, readonly status: 400 | 409 | 413 | 422 | 429 = 400, readonly diagnostics: ReactDiagnostic[] = []) {
    super(message); this.name = "ReactArtifactError";
  }
}

export const REACT_LIMITS = { files: 20, fileBytes: 100_000, totalBytes: 500_000, builds: 2, timeoutMs: 8_000 } as const;
const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".css", ".json"];
const require = createRequire(import.meta.url);
// Only these installed, pinned dependencies can cross the virtual filesystem boundary.
// No package download, configuration file, user plugin, shell command or user module is executed during compilation.
const TRUSTED = new Map(["react", "react/jsx-runtime", "react/jsx-dev-runtime", "react-dom", "react-dom/client"].map((id) => [id, require.resolve(id)]));
let compiling = 0;

export function reactSourcePath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 120 || value.includes("\\")) return null;
  const parts = value.split("/");
  if (parts.length > 4 || parts.some((p) => !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}$/.test(p) || p.includes(".."))) return null;
  return EXTENSIONS.includes(posix.extname(value)) ? value : null;
}

export function parseReactProject(value: unknown): ReactProject {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ReactArtifactError("Provide a React source project.");
  const p = value as Record<string, unknown>;
  if (p.format !== REACT_PROJECT_FORMAT || p.version !== 1) throw new ReactArtifactError("Unsupported React project format or version.");
  const entry = reactSourcePath(p.entry);
  if (!entry || !/\.[jt]sx?$/.test(entry)) throw new ReactArtifactError("The entry must be a relative JavaScript or TypeScript file exporting a default React component.");
  if (!Array.isArray(p.files) || !p.files.length || p.files.length > REACT_LIMITS.files) throw new ReactArtifactError(`Provide between 1 and ${REACT_LIMITS.files} source files.`);
  const files: ReactSource[] = [];
  const seen = new Set<string>();
  let bytes = 0;
  for (const f of p.files) {
    const path = reactSourcePath(f?.path);
    if (!path || typeof f.content !== "string") throw new ReactArtifactError("Each source needs a relative .tsx, .ts, .jsx, .js, .css or .json path and text content.");
    if (seen.has(path)) throw new ReactArtifactError(`Duplicate source file: ${path}.`);
    seen.add(path);
    const size = Buffer.byteLength(f.content);
    bytes += size;
    if (size > REACT_LIMITS.fileBytes || bytes > REACT_LIMITS.totalBytes) throw new ReactArtifactError("The React source exceeds its size limit (100 kB per file, 500 kB total).", 413);
    files.push({ path, content: f.content });
  }
  if (!seen.has(entry)) throw new ReactArtifactError("The entry file is missing from this project.");
  return { format: REACT_PROJECT_FORMAT, version: 1, entry, files };
}

function virtualProject(project: ReactProject): Plugin {
  const files = new Map(project.files.map((f) => [f.path, f.content]));
  const entry = `import React from "react"; import { createRoot } from "react-dom/client"; import App from ${JSON.stringify("./" + project.entry)}; class PreviewBoundary extends React.Component { constructor(props){super(props);this.state={failed:false};} static getDerivedStateFromError(){return {failed:true};} render(){return this.state.failed?React.createElement("section",{role:"alert"},React.createElement("h2",null,"Application preview failed"),React.createElement("p",null,"The application could not render. Review the source and compile a corrected version.")):this.props.children;} } createRoot(document.getElementById("root")).render(React.createElement(PreviewBoundary,null,React.createElement(App)));`;
  return {
    name: "sklubot-react-source",
    setup(build) {
      build.onResolve({ filter: /^sklubot-entry$/ }, (args) => args.kind === "entry-point" ? { path: "sklubot-entry", namespace: "artifact" } : undefined);
      build.onResolve({ filter: /.*/, namespace: "artifact" }, (args) => {
        const trusted = TRUSTED.get(args.path);
        if (trusted) return { path: trusted, namespace: "file" };
        if (args.kind === "url-token" && args.path.startsWith("data:")) return { path: args.path, external: true };
        if (!args.path.startsWith("./") && !args.path.startsWith("../")) return { errors: [{ text: "Only relative project imports and the installed React/ReactDOM packages are supported." }] };
        if (args.path.includes("\\") || /[\u0000-\u001f?#]/.test(args.path)) return { errors: [{ text: "Invalid project import path." }] };
        const from = args.importer === "sklubot-entry" ? "" : posix.dirname(args.importer);
        const path = posix.normalize(posix.join(from, args.path));
        if (path.startsWith("../") || path.startsWith("/")) return { errors: [{ text: "An import cannot leave the project." }] };
        const found = [path, ...EXTENSIONS.map((ext) => path + ext), ...EXTENSIONS.map((ext) => path + "/index" + ext)].find((p) => files.has(p));
        return found ? { path: found, namespace: "artifact" } : { errors: [{ text: `Project file not found: ${path.slice(0, 120)}.` }] };
      });
      build.onLoad({ filter: /.*/, namespace: "artifact" }, (args) => {
        if (args.path === "sklubot-entry") return { contents: entry, loader: "js" };
        const contents = files.get(args.path);
        return contents === undefined ? { errors: [{ text: "Source file not found." }] } : { contents, loader: posix.extname(args.path).slice(1) as Loader };
      });
    },
  };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
function diagnosticsOf(value: unknown, project: ReactProject): ReactDiagnostic[] {
  const errors = (value as { errors?: Message[] })?.errors;
  return Array.isArray(errors) ? errors.slice(0, 12).map((e) => {
    const file = e.location?.file?.replace(/^artifact:/, "");
    return { message: String(e.text).slice(0, 400), ...(file && project.files.some((f) => f.path === file) ? { file, line: e.location!.line, column: e.location!.column + 1 } : {}) };
  }) : [];
}

/** Compile source to browser assets. Generated code is never evaluated on this server. */
export async function compileReactArtifact(value: unknown, title: string, signal?: AbortSignal): Promise<{ project: ReactProject; html: string; files: ReactSource[] }> {
  const project = parseReactProject(value);
  if (signal?.aborted) throw new ReactArtifactError("Compilation was cancelled.", 422);
  if (compiling >= REACT_LIMITS.builds) throw new ReactArtifactError("Two artifacts are compiling. Try again shortly.", 429);
  compiling++;
  let build: BuildContext | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;
  const cancel = () => { cancelled = true; void build?.cancel(); };
  try {
    build = await context({
      entryPoints: ["sklubot-entry"], plugins: [virtualProject(project)], bundle: true, write: false,
      outfile: "artifact-app.js", format: "iife", platform: "browser", target: "es2020", jsx: "automatic",
      minify: true, sourcemap: false, legalComments: "inline", logLevel: "silent", metafile: false,
      supported: { "inline-script": true },
      tsconfigRaw: { compilerOptions: { jsx: "react-jsx", experimentalDecorators: false } },
      define: { "process.env.NODE_ENV": '"production"' },
    });
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
    timer = setTimeout(cancel, REACT_LIMITS.timeoutMs);
    const result = await build.rebuild();
    if (cancelled) throw new ReactArtifactError("Compilation was cancelled or exceeded its time limit.", 422);
    // Both separators: on Windows esbuild gives C:\…\artifact-app.js, where posix.basename would keep the whole path.
    const assets = (result.outputFiles ?? []).map((f) => ({ path: f.path.split(/[\\/]/).pop() ?? "", content: f.text }));
    const script = assets.find((f) => f.path === "artifact-app.js")?.content;
    if (!script || /<\/script/i.test(script) || assets.some((f) => !["artifact-app.js", "artifact-app.css"].includes(f.path))) throw new ReactArtifactError("The compiler did not produce safe browser files.", 422);
    // The pinned React runtime alone exceeds the free plan's 200 kB asset limit. Embedding the compiled script
    // uses the existing HTML quota (1 MB on free), without relaxing any file, total-size or CSP boundary.
    const files = assets.filter((f) => f.path !== "artifact-app.js");
    files.push({ path: REACT_PROJECT_FILE, content: JSON.stringify(project, null, 2) });
    const css = files.some((f) => f.path === "artifact-app.css") ? '<link rel="stylesheet" href="artifact-app.css">' : "";
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title.slice(0, 120))}</title>${css}</head><body><div id="root"></div><script>${script}</script></body></html>`;
    return { project, html, files };
  } catch (error) {
    if (error instanceof ReactArtifactError) throw error;
    throw new ReactArtifactError(cancelled ? "Compilation was cancelled or exceeded its time limit." : "React compilation failed. The previous version is unchanged.", 422, diagnosticsOf(error, project));
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    try { await build?.dispose(); } finally { compiling--; }
  }
}
