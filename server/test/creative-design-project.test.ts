import {test} from "node:test";
import assert from "node:assert/strict";
import {designSystemProject} from "../src/creative-design-project.js";
import {compileReactArtifact} from "../src/reactartifact-compiler.js";
const spec={version:1,title:"Synthetic editorial system",intent:"Clear hierarchy and restrained visual language",typography:{heading:"serif",body:"sans",baseSize:16,ratio:1.25},spacing:[4,8,12,24,40,64],radius:8,light:{canvas:"#ffffff",surface:"#f5f5f5",text:"#111111",muted:"#444444",accent:"#173c72",onAccent:"#ffffff",border:"#767676",focus:"#173c72",danger:"#9b1234",onDanger:"#ffffff"},dark:{canvas:"#101010",surface:"#202020",text:"#ffffff",muted:"#cccccc",accent:"#b0c9ee",onAccent:"#101010",border:"#909090",focus:"#b0c9ee",danger:"#ffb0bd",onDanger:"#101010"}};
test("design specimen keeps editable token source and compiles locally",async()=>{
 const r=designSystemProject(spec);
 assert.deepEqual(r.project.files.map(f=>f.path),["App.tsx","style.css","design.json"]);
 assert.deepEqual(JSON.parse(r.project.files[2].content),spec);
 const compiled=await compileReactArtifact(r.project,r.title);
 assert.ok(compiled.html.includes("Components and states"));
 assert.ok(compiled.html.length>1000);
 assert.equal(r.audit.checks.length,18);
});
