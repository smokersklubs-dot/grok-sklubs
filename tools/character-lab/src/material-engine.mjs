export const MATERIALS=Object.freeze({
 silicone:{label:'Silicone',roughness:.49,metalness:0,clearcoat:.12,clearcoatRoughness:.55,sheen:.08,sheenRoughness:.75,envMapIntensity:.55,specularIntensity:.65},
 velvet:{label:'Velours stylisé',roughness:.95,metalness:0,sheen:1,sheenRoughness:.9},
 jelly:{label:'Gel stylisé',roughness:.17,metalness:0,clearcoat:1,clearcoatRoughness:.15,transmission:.22,thickness:.8,ior:1.4},
 chrome:{label:'Métal',roughness:.18,metalness:.95,clearcoat:.5,envMapIntensity:1.1},
 energy:{label:'Lumineux',roughness:.28,metalness:.18,clearcoat:.6,emissiveIntensity:.35},
 ceramic:{label:'Céramique',roughness:.2,metalness:0,clearcoat:.85,clearcoatRoughness:.12},
 pearl:{label:'Nacre irisée',roughness:.3,metalness:.15,iridescence:.8,iridescenceIOR:1.3,clearcoat:.5},
 rubber:{label:'Caoutchouc mat',roughness:.9,metalness:0},
 frost:{label:'Verre givré stylisé',roughness:.5,metalness:0,transmission:.35,thickness:.45,ior:1.33},
 brushed:{label:'Métal satiné',roughness:.55,metalness:.85,anisotropy:.45,envMapIntensity:1.1},
 wax:{label:'Cire douce',roughness:.58,metalness:0,sheen:.25},
 lacquer:{label:'Laque brillante',roughness:.16,metalness:.15,clearcoat:1,clearcoatRoughness:.1}
});
export function materialSettings(name,compact=false){
 if(!Object.hasOwn(MATERIALS,name))throw Error('Matière inconnue');
 const {label,...p}=MATERIALS[name];
 return {...{roughness:.5,metalness:0,clearcoat:0,clearcoatRoughness:0,sheen:0,sheenRoughness:1,transmission:0,thickness:0,ior:1.5,iridescence:0,iridescenceIOR:1.3,anisotropy:0,emissiveIntensity:0,envMapIntensity:.8,specularIntensity:1},...p,...(compact?{transmission:0}:null)};
}
