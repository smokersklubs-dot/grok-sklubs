import { botComputerWorld, escapeRegexLiteral, shellQuote, type ExecutionWorld } from "../capabilities.js";
import type { ToolSpec } from "../llm/types.js";
import { clip } from "../store.js";
import type { BuiltinTool } from "./tools.js";

/**
 * Code lookup inside the bot's own computer workspace: declaration matches (definition),
 * every use of a symbol (references), and project diagnostics (tsc when the project has a
 * tsconfig, py_compile over the tracked Python files when it is a Python project). This is
 * structured grep over the workspace, honestly labelled as such — not a language server:
 * results are declaration-looking lines, so they can include false positives that a real LSP
 * would filter out. Read-only; runs through the ExecutionWorld seam (capabilities.ts).
 */
const SYMBOL = /^[A-Za-z_$][\w$]*$/;
const EXCLUDES = "--exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude-dir=build --exclude-dir=.next --exclude-dir=vendor";
const INCLUDES = "--include=*.ts --include=*.tsx --include=*.js --include=*.jsx --include=*.mjs --include=*.cjs --include=*.py --include=*.go --include=*.rs --include=*.java --include=*.c --include=*.h --include=*.cpp --include=*.hpp --include=*.rb --include=*.php";
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });

export type LookupKind = "definition" | "references" | "diagnostics";

/** A workspace-relative subpath, or "" for the whole workspace. Anything escaping the workspace is refused. */
export function safeSubpath(raw: unknown): string | null {
  const p = String(raw ?? "").trim().replace(/\\/g, "/");
  if (!p) return "";
  if (p.startsWith("/") || p.split("/").some((seg) => seg === "..")) return null;
  return p;
}

export function buildLookupCommand(kind: LookupKind, query: string, subpath = ""): string {
  const target = subpath ? ` -- ${shellQuote(subpath)}` : "";
  if (kind === "diagnostics") {
    return `if [ -f tsconfig.json ]; then npx --no-install tsc --noEmit --pretty false 2>&1 | head -120; elif [ -f pyproject.toml ]; then python3 -m py_compile $(git ls-files '*.py' 2>/dev/null | head -50) 2>&1 | head -120; else echo 'diagnostics: no tsconfig.json or pyproject.toml in this workspace'; fi`;
  }
  const esc = escapeRegexLiteral(query);
  const pattern = kind === "definition"
    ? `(function|class|interface|type|enum|const|let|var|def|fn|struct|trait|record)[[:space:]]+${esc}\\b|\\b${esc}[[:space:]]*[:=]`
    : `\\b${esc}\\b`;
  return `grep -rnE ${EXCLUDES} ${INCLUDES} -e ${shellQuote(pattern)}${target} 2>/dev/null | head -200`;
}

export function parseLookupOutput(output: string, maxChars = 8000): { text: string; lines: number; truncated: boolean } {
  const clean = output.replace(/\r/g, "").trim();
  const lines = clean ? clean.split("\n").length : 0;
  if (clean.length <= maxChars) return { text: clean, lines, truncated: false };
  return { text: clean.slice(0, maxChars), lines, truncated: true };
}

export function makeCodeLookupTools(world: ExecutionWorld = botComputerWorld): BuiltinTool[] {
  return [{
    spec: {
      name: "code_lookup",
      description: "Look code up by symbol in your computer's workspace (source files only, dependencies and build folders excluded): kind=definition finds declaration-looking lines, kind=references finds every use of the symbol, kind=diagnostics runs the project's type/syntax check (tsc for a tsconfig project, py_compile for a Python one) and reports its errors. Give a path (a folder or file, relative to the workspace) to search only there. This is structured text search, not a language server: a declaration match can occasionally be a look-alike.",
      inputSchema: obj({
        query: str("The symbol to look up (a name like myFunction or MyClass); ignored for diagnostics"),
        kind: { type: "string", enum: ["definition", "references", "diagnostics"], description: "definition (default), references, or diagnostics" },
        path: str("Optional folder or file, relative to the workspace, to search only there"),
      }, ["query"]),
    },
    activity: "reading", label: "Looking code up", parallel: true,
    detail: (a) => clip(String(a.query ?? ""), 60),
    run: async (a, c) => {
      const kind = (a.kind === "references" || a.kind === "diagnostics" ? a.kind : "definition") as LookupKind;
      const query = String(a.query ?? "").trim();
      if (kind !== "diagnostics" && !SYMBOL.test(query)) {
        return { content: "Give a symbol name (letters, digits, _ or $) to look up.", isError: true, summary: "no symbol" };
      }
      const subpath = safeSubpath(a.path);
      if (subpath === null) return { content: "The path must stay inside your workspace (relative, no \"..\").", isError: true, summary: "bad path" };
      const command = buildLookupCommand(kind, query, subpath);
      let r: Awaited<ReturnType<ExecutionWorld["exec"]>>;
      try { r = await world.exec(c.bot, command, kind === "diagnostics" ? 180 : 45, c.signal); }
      catch (err) { return { content: clip((err as Error).message, 300), isError: true, summary: "lookup failed" }; }
      const { text, lines, truncated } = parseLookupOutput(r.output);
      const where = subpath ? ` under ${subpath}` : "";
      if (r.timedOut) return { content: `The ${kind} lookup timed out${where}. Partial output:\n${text || "(nothing yet)"}`, isError: true, summary: "timeout" };
      if (!text) {
        if (kind === "diagnostics") return { content: "Diagnostics ran and reported nothing.", summary: "clean" };
        return { content: `No ${kind === "definition" ? "declaration" : "use"} of "${query}" found${where} in this workspace.`, summary: "no match" };
      }
      const head = kind === "diagnostics" ? `Diagnostics (${lines} line(s)):` : `${lines} ${kind === "definition" ? "declaration" : "use"} line(s) for "${query}"${where}:`;
      return { content: `${head}\n${text}${truncated ? "\n… (truncated; narrow with path or a rarer symbol)" : ""}`, summary: `${lines}` };
    },
  }];
}

export const codeLookupTools: BuiltinTool[] = makeCodeLookupTools();
