import assert from "node:assert/strict";
import {test} from "node:test";
import {applyEffectRecipe,studioEffectRecipes} from "../src/studio-effect-recipes.js";
import {validEffects,newEffect} from "../src/studioeffects.js";
import {applyOps} from "../src/studioops.js";
import type {StudioStory} from "../src/videostudio.js";
const story={title:"test",aspect:"wide",audio:"",offset:0,muted:true,scenes:[{seconds:2,text:"",media:"",style:"type"}]} as StudioStory;
test("all recipes produce deterministic editable effects",()=>{
 for(const id of Object.keys(studioEffectRecipes)){
  const a=applyEffectRecipe(undefined,id,.6,3,"append");
  assert.ok(validEffects(a),id);
  assert.deepEqual(a,applyEffectRecipe(undefined,id,.6,3,"append"));
  assert.ok(a.every(e=>e.amount<=.6));
 }
});
test("recipes respect quotas, explicit replacement and reject unknown or duplicate effects",()=>{
 const old=[newEffect("grain",1)], before=structuredClone(old);
 assert.throws(()=>applyEffectRecipe(old,"cinema-warm",1,2,"append"));
 assert.deepEqual(old,before);
 assert.ok(applyEffectRecipe(old,"cinema-warm",1,2,"replace").length===4);
 assert.throws(()=>applyEffectRecipe(undefined,"__proto__",1,0,"append"));
 assert.throws(()=>applyEffectRecipe(undefined,"product-clean",2,0,"append"));
});
test("recipes are native atomic operations; original timeline unchanged on failure",()=>{
 const result=applyOps(story,[{op:"effect_recipe",target:"film",recipe:"product-clean",seed:3}],()=>"x");
 assert.equal(result.story.effects?.length,3);assert.equal(story.effects,undefined);
 assert.throws(()=>applyOps(story,[{op:"effect_recipe",target:"film",recipe:"product-clean"},{op:"effect_recipe",target:"film",recipe:"cinema-warm"}],()=>"x"));
 assert.equal(story.effects,undefined);
});
