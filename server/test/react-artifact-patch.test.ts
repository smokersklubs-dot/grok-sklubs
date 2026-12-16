import { test } from "node:test";
import assert from "node:assert/strict";
import { patchReactProject } from "../src/reactartifact-patch.js";
import { compileReactArtifact, type ReactProject } from "../src/reactartifact-compiler.js";
const project: ReactProject = {format:"sklubot-react-project",version:1,entry:"App.tsx",files:[{path:"App.tsx",content:"import './style.css'; export default () => <h1>Original</h1>"},{path:"style.css",content:"h1 {color:red}"}]};
test("patch preserves unchanged files and does not mutate original",()=>{
 const r=patchReactProject(project,[{kind:"replace",path:"App.tsx",content:"import './style.css'; export default () => <h1>New</h1>"}]);
 assert.equal(r.project.files[1].content,project.files[1].content);
 assert.match(project.files[0].content,/Original/);
 assert.deepEqual(r.changes,[{path:"App.tsx",status:"modified"}]);
});
test("reject invalid paths, ambiguous updates and missing entry",()=>{
 for(const operations of [[{kind:"add",path:"../server.ts",content:""}],[{kind:"remove",path:"App.tsx"}],[{kind:"replace",path:"missing.tsx",content:""}],[{kind:"replace",path:"App.tsx",content:""},{kind:"remove",path:"App.tsx"}],[{kind:"add",path:"file.ts",content:"é".repeat(50001)}],[{kind:"remove",path:"style.css",content:"unexpected"}]])assert.throws(()=>patchReactProject(project,operations));
});
test("entry replacement is atomic and still compiles using existing compiler",async()=>{
 const r=patchReactProject(project,[{kind:"add",path:"New.tsx",content:"export default () => <p>New entry</p>"},{kind:"entry",path:"New.tsx"},{kind:"remove",path:"App.tsx"}]);
 assert.equal(r.project.entry,"New.tsx");
 assert.equal(r.entryChanged,true);
 const compiled=await compileReactArtifact(r.project,"Patch fixture");
 assert.ok(compiled.html.includes("New entry"));
});
test("patch cannot bypass import policy",async()=>{
 const r=patchReactProject(project,[{kind:"replace",path:"App.tsx",content:"import fs from 'node:fs'; export default () => <p>{String(fs)}</p>"}]);
 await assert.rejects(()=>compileReactArtifact(r.project,"Invalid patch"));
});
