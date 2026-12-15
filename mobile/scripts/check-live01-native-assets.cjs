// Release evidence only: verify every expected native PNG, no original file changes.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {makeAssetPlan,expressionPlan,validatePng}=require("./live-companion-assets.cjs");
const repo=path.resolve(__dirname,"../..");
const dir=process.argv[2],report=process.argv[3];
if(!dir||!report)throw Error("Usage: check-live01-native-assets.cjs generated-dir report.json");
const ids=JSON.parse(execFileSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",'import {pathToFileURL} from "node:url"; const m=await import(pathToFileURL(process.argv[1]).href); console.log(JSON.stringify(m.COMPANION_IDS));',path.join(repo,"server/src/companions.ts")],{encoding:"utf8"}));
assert.equal(ids.length,177);
const portraits=makeAssetPlan(ids,path.join(repo,"web/public/companions/96"),dir,dir);
const expressions=expressionPlan(ids,path.join(repo,"web/public/companions/anim/96"),dir,dir);
assert.equal(portraits.length,354);
assert.equal(expressions.length,708);
const rows=[...portraits,...expressions];
const actual=fs.readdirSync(dir).filter(n=>n.endsWith(".png")).sort();
assert.deepEqual(actual,rows.map(r=>path.basename(r.output)).sort());
const files=rows.map(r=>{
 const b=fs.readFileSync(r.output);validatePng(b,r.px);
 return {name:r.name,px:r.px,sha256:crypto.createHash("sha256").update(b).digest("hex")};
});
fs.writeFileSync(report,JSON.stringify({scope:"native build input PNGs, not visual or physical approval",portraits:354,expressions:708,files},null,2)+"\n",{flag:"wx"});
console.log("Verified",files.length,"native build input PNGs");
