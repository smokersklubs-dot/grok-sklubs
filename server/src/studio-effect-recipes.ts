/** CS04: original reusable stacks of existing editable effect parameters. No second format or renderer. */
import {newEffect,MAX_EFFECTS,validEffects,type StudioEffect,type StudioEffectId} from "./studioeffects.js";
type Recipe=readonly (readonly [StudioEffectId,number])[];
export const studioEffectRecipes={
 "cinema-warm":[["contrast",.22],["temperature",.32],["grain",.14],["vignette",.24]],
 "product-clean":[["exposure",.12],["contrast",.18],["sharpen",.16]],
 "editorial-mono":[["mono",.95],["contrast",.24],["grain",.12]],
 "retro-film":[["grain",.35],["leaks",.22],["vignette",.3]],
 "winter-atmosphere":[["snow",.42],["temperature",.12],["glow",.16]],
 "dust-light":[["dust",.32],["glow",.2],["contrast",.12]],
} as const satisfies Record<string,Recipe>;
export function applyEffectRecipe(existing:StudioEffect[]|undefined,id:unknown,strength:unknown,seed:unknown,mode:unknown):StudioEffect[]{
 if(typeof id!=="string"||!Object.hasOwn(studioEffectRecipes,id)||typeof strength!=="number"||!Number.isFinite(strength)||strength<0||strength>1||typeof seed!=="number"||!Number.isInteger(seed)||seed<0||seed>2**31||!["append","replace"].includes(String(mode)))throw Error("Invalid effect recipe parameters");
 if(!validEffects(existing))throw Error("Invalid original effects");
 const recipe=studioEffectRecipes[id as keyof typeof studioEffectRecipes];
 const current=mode==="replace"?[]:structuredClone(existing??[]);
 if(current.length+recipe.length>MAX_EFFECTS)throw Error("Effect quota reached");
 if(recipe.some(([key])=>current.some(e=>e.id===key)))throw Error("Recipe overlaps existing effects; edit or explicitly replace");
 const result=[...current,...recipe.map(([key,amount],i)=>({...newEffect(key,(seed+i*131)%2**31),amount:amount*strength}))];
 if(!validEffects(result))throw Error("Invalid recipe output");
 return result;
}
