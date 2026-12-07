export const DEFAULT_PROFILE=Object.freeze({schemaVersion:1,shape:'cloud',material:'silicone',color:'#e7e5f4',personality:'curious',energy:.65,stiffness:80,damping:12,reducedMotion:false});
export const MAX_PROFILE_BYTES=16384;
const shapes=['cloud','pebble','drop','star'];
const materials=['silicone','velvet','jelly','chrome','energy'];
const personalities=['curious','calm','energetic'];
const keys=Object.keys(DEFAULT_PROFILE);
function member(value,choices,key){if(!choices.includes(value))throw new Error('Profil : '+key+' non pris en charge');return value;}
function number(value,min,max,key){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw new Error('Profil : '+key+' hors limites');return value;}
export function validateProfile(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)throw new Error('Profil JSON invalide');
 if(Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))throw new Error('Champs du profil invalides');
 if(value.schemaVersion!==1)throw new Error('Version de profil non prise en charge');
 if(typeof value.color!=='string'||!/^#[0-9a-f]{6}$/i.test(value.color))throw new Error('Couleur invalide');
 if(typeof value.reducedMotion!=='boolean')throw new Error('Mouvement réduit invalide');
 return {schemaVersion:1,shape:member(value.shape,shapes,'shape'),material:member(value.material,materials,'material'),color:value.color.toLowerCase(),personality:member(value.personality,personalities,'personality'),energy:number(value.energy,0,1,'energy'),stiffness:number(value.stiffness,20,150,'stiffness'),damping:number(value.damping,3,28,'damping'),reducedMotion:value.reducedMotion};
}
export function parseProfile(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_PROFILE_BYTES)throw new Error('Profil trop volumineux');
 return validateProfile(JSON.parse(text));
}
export function serializeProfile(value){return JSON.stringify(validateProfile(value),null,2);}
export class ProfileHistory {
 #past=[];#future=[];#value;
 constructor(initial=DEFAULT_PROFILE){this.#value=validateProfile(initial);}
 get value(){return {...this.#value};}
 get canUndo(){return this.#past.length>0;}
 get canRedo(){return this.#future.length>0;}
 commit(next){const value=validateProfile(next);if(JSON.stringify(value)===JSON.stringify(this.#value))return false;
  this.#past.push(this.#value);if(this.#past.length>50)this.#past.shift();this.#future=[];this.#value=value;return true;}
 undo(){if(this.canUndo){this.#future.push(this.#value);this.#value=this.#past.pop();}return this.value;}
 redo(){if(this.canRedo){this.#past.push(this.#value);this.#value=this.#future.pop();}return this.value;}
}
