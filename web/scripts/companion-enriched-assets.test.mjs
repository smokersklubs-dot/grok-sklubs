import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
const base=new URL("../public/companions/anim/",import.meta.url);
const counts={"coeur-menthe":34,"boule-violet":16,"etoile-jaune":16,"flamme-orange":16};
test("local enriched companion catalogue has matching WebP loops at both sizes",()=>{
 const files=px=>readdirSync(new URL(px+"/",base)).filter(x=>x.endsWith(".webp")).sort();
 const a=files("96"),b=files("256");
 assert.deepEqual(a,b);assert.equal(a.length,82);
 for(const [id,count] of Object.entries(counts))assert.equal(a.filter(x=>x.startsWith(id+"-")).length,count);
 for(const px of ["96","256"])for(const name of a){
  const buf=readFileSync(new URL(px+"/"+name,base));
  assert.equal(buf.toString("ascii",0,4),"RIFF",name);
  assert.equal(buf.toString("ascii",8,12),"WEBP",name);
  assert.ok(buf.includes(Buffer.from("ANIM")),name);
 }
});
