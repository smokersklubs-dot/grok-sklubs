import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

// The offline export opens the timeline as a data URL in Chromium. Relative ESM imports
// need an absolute URL there. Read only these shipped modules, never a project path:
// studioStory.ts imports the effects (studioTechniques.ts) and the premium presets (studioPresets.ts),
// which import nothing at run time themselves.
const modules = ["studioTechniques.ts", "studioPresets.ts"];
export function studioCanvasSource() {
  const read = (name: string) =>
    stripTypeScriptTypes(
      readFileSync(
        new URL("../../web/src/lib/" + name, import.meta.url),
        "utf8",
      ),
    );
  let timeline = read("studioStory.ts");
  for (const name of modules) {
    const specifier = new RegExp("\\bfrom\\s*[\"']\\./" + name.replace(".", "\\.") + "[\"']");
    if (!specifier.test(timeline))
      throw Error("Studio canvas module unavailable");
    const inlined = Buffer.from(read(name), "utf8").toString("base64");
    timeline = timeline.replace(specifier, 'from "data:text/javascript;base64,' + inlined + '"');
  }
  return timeline;
}
