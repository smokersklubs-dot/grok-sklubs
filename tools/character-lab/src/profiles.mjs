import {SHAPES,DEFAULT_FORM} from './shape-engine.mjs';
import {MATERIALS} from './material-engine.mjs';
import {EYE_STYLES} from './eye-engine.mjs';
// Keep the schema independent of Three.js (Node tests and JSON migration).
const accessories=['none','halo','glasses','headphones','sprout'];
const legacy=Object.freeze({schemaVersion:1,shape:'cloud',material:'silicone',color:'#e7e5f4',personality:'curious',energy:.65,stiffness:80,damping:12,reducedMotion:false});
export const DEFAULT_PROFILE=Object.freeze({...legacy,schemaVersion:2,...DEFAULT_FORM,eyeStyle:'oval',eyeSize:1,eyeSpacing:1,eyeColor:'#090a0d',accessory:'none'});
export const MAX_PROFILE_BYTES=16384;
const personalities=['curious','calm','energetic'];
const keys=Object.keys(DEFAULT_PROFILE);
function member(value,choices,key){if(!choices.includes(value))throw new Error('Profil : '+key+' non pris en charge');return value;}
function number(value,min,max,key){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw new Error('Profil : '+key+' hors limites');return value;}
function color(value,key){if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))throw Error('Couleur invalide : '+key);return value.toLowerCase();}
function exact(value,fields){if(Object.keys(value).length!==fields.length||fields.some(k=>!Object.hasOwn(value,k)))throw Error('Champs du profil invalides');}
export function validateProfile(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)throw new Error('Profil JSON invalide');
 if(value.schemaVersion===1){exact(value,Object.keys(legacy));member(value.shape,['cloud','pebble','drop','star'],'shape');member(value.material,['silicone','velvet','jelly','chrome','energy'],'material');value={...DEFAULT_PROFILE,...value,schemaVersion:2};}
 if(value.schemaVersion!==2)throw new Error('Version de profil non prise en charge');
 exact(value,keys);
 if(typeof value.reducedMotion!=='boolean')throw new Error('Mouvement réduit invalide');
 const lobes=number(value.lobes,3,9,'lobes');if(!Number.isInteger(lobes))throw Error('Lobes : entier attendu');
 return {schemaVersion:2,shape:member(value.shape,SHAPES,'shape'),material:member(value.material,Object.keys(MATERIALS),'material'),color:color(value.color,'color'),personality:member(value.personality,personalities,'personality'),energy:number(value.energy,0,1,'energy'),stiffness:number(value.stiffness,20,150,'stiffness'),damping:number(value.damping,3,28,'damping'),reducedMotion:value.reducedMotion,lobes,softness:number(value.softness,0,1,'softness'),width:number(value.width,.8,1.2,'width'),height:number(value.height,.8,1.2,'height'),depth:number(value.depth,.8,1.2,'depth'),eyeStyle:member(value.eyeStyle,Object.keys(EYE_STYLES),'eyeStyle'),eyeSize:number(value.eyeSize,.7,1.3,'eyeSize'),eyeSpacing:number(value.eyeSpacing,.75,1.25,'eyeSpacing'),eyeColor:color(value.eyeColor,'eyeColor'),accessory:member(value.accessory,accessories,'accessory')};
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
