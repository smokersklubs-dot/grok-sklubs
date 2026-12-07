import {DEFAULT_PROFILE,validateProfile,serializeProfile} from './profiles.mjs';
// Original art-direction presets. These are editable procedural prototypes, not finished commercial assets.
const entries=[
 ['nova','NOVA',{shape:'nova',color:'#e8dfd3',material:'silicone',lobes:5,softness:.75,width:1.05,height:.95,depth:1.05,eyeStyle:'oval',eyeSize:1.15,eyeSpacing:.9,energy:.5,stiffness:75,damping:16}],
 ['aqua','AQUA',{shape:'drop',color:'#55cdd5',material:'jelly',width:.90,height:1.10,depth:.95,eyeStyle:'round',eyeSize:1.1,personality:'calm',energy:.4,stiffness:55,damping:16}],
 ['flux','FLUX',{shape:'flame',color:'#ff815f',material:'lacquer',width:.95,height:1.10,eyeStyle:'wide',personality:'energetic',energy:.85,stiffness:100,damping:10}],
 ['mochi','MOCHI',{shape:'pebble',color:'#aa8bce',material:'velvet',width:1.15,height:.85,depth:1.1,eyeStyle:'round',eyeSize:1.25,personality:'calm',energy:.45,stiffness:55,damping:17}],
 ['onyx','ONYX',{shape:'orbit',color:'#242834',eyeColor:'#f2f2ff',material:'ceramic',width:1.10,height:.90,eyeStyle:'small',personality:'calm',energy:.35,stiffness:105,damping:18}],
 ['sol','SOL',{shape:'star',color:'#ffcb60',material:'wax',softness:.80,eyeStyle:'round',eyeSize:1.15,personality:'energetic',energy:.8,stiffness:90,damping:11}],
 ['moss','MOSS',{shape:'seed',color:'#80ab68',material:'rubber',width:.95,height:1.05,eyeStyle:'oval',accessory:'sprout',personality:'calm',energy:.35,stiffness:65,damping:17}],
 ['echo','ECHO',{shape:'cloud',color:'#9b91fa',material:'energy',lobes:7,softness:.85,eyeColor:'#f5edff',eyeStyle:'small',accessory:'halo',energy:.6,stiffness:70,damping:13}],
 ['pixel','PIXEL',{shape:'cube',color:'#88b5ef',material:'ceramic',softness:.70,eyeStyle:'wide',eyeSize:.95,energy:.45,stiffness:115,damping:17}],
 ['love','LOVE',{shape:'heart',color:'#eaa2b6',material:'silicone',width:1.1,height:.95,eyeStyle:'round',eyeSize:1.15,personality:'calm',energy:.5,stiffness:65,damping:14}],
 ['mercury','MERCURY',{shape:'ripple',color:'#c6ced8',material:'brushed',lobes:4,softness:.45,eyeStyle:'wide',energy:.5,stiffness:110,damping:16}],
 ['ghost','GHOST',{shape:'ghost',color:'#d2c8ef',material:'pearl',lobes:7,softness:.75,eyeStyle:'oval',accessory:'halo',personality:'calm',energy:.35,stiffness:60,damping:17}]
];
export const COLLECTION=Object.freeze(entries.map(([id,name,patch])=>Object.freeze({id,name,profile:Object.freeze(validateProfile({...DEFAULT_PROFILE,...patch}))})));
export function collectionProfile(id){const item=COLLECTION.find(p=>p.id===id);if(!item)throw Error('Unknown character');return {...item.profile};}
export function collectionProfileJson(id){return serializeProfile(collectionProfile(id));}
