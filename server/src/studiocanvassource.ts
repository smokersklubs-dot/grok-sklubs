import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

// The offline export opens the timeline as a data URL in Chromium. Relative ESM imports
// need an absolute URL there. Read only shipped modules, never a project path: studioStory.ts
// and the modules it imports at run time (the effects, the presets, the motion maths, the word captions,
// and a few shared tables of server/src), each inlined as a data URL. Type-only imports are stripped.
// Every inlined module must stay inside web/src/lib or server/src.
const webLib = new URL("../../web/src/lib/", import.meta.url);
const serverSrc = new URL("../src/", import.meta.url);
const runtimeImport = /\bfrom\s*["'](\.{1,2}\/[^"']+)["']/g;

function inline(file: URL, seen: string[]): string {
  if (seen.includes(file.href)) throw Error("Studio canvas module cycle");
  if (!file.href.startsWith(webLib.href) && !file.href.startsWith(serverSrc.href)) throw Error("Studio canvas module unavailable");
  const source = stripTypeScriptTypes(readFileSync(file, "utf8"));
  return source.replace(runtimeImport, (_all, specifier: string) => {
    const target = new URL(specifier.replace(/\.js$/, ".ts").replace(/^(?!.*\.ts$)(.*)$/, "$1.ts"), file);
    const inlined = Buffer.from(inline(target, [...seen, file.href]), "utf8").toString("base64");
    return 'from "data:text/javascript;base64,' + inlined + '"';
  });
}

export function studioGraphicsSource() { return inline(new URL("studioLayers.ts", webLib), []); }

export function studioCanvasSource() {
  const timeline = inline(new URL("studioStory.ts", webLib), []);
  for (const name of ["studioTechniques", "studioPresets"])
    if (!timeline.includes("data:text/javascript;base64,") || !readFileSync(new URL("studioStory.ts", webLib), "utf8").includes("./" + name + ".ts"))
      throw Error("Studio canvas module unavailable");
  return timeline;
}
