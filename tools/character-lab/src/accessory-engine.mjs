import * as THREE from 'three';
export const ACCESSORIES=Object.freeze(['none','halo','glasses','headphones','sprout']);
export const ACCESSORY_LABELS=Object.freeze({none:'Aucun',halo:'Halo',glasses:'Lunettes',headphones:'Casque',sprout:'Pousse'});
// All geometry is original and generated locally. Resources are owned by the returned group.
export function makeAccessory(kind,compact=false){
 const group=new THREE.Group(),s=compact?12:24;
 const dark=new THREE.MeshPhysicalMaterial({color:'#191b27',roughness:.3,metalness:.1});
 const gold=new THREE.MeshPhysicalMaterial({color:'#ffd575',emissive:'#ffbc54',emissiveIntensity:.45,roughness:.28});
 const green=new THREE.MeshStandardMaterial({color:'#6dbf67',roughness:.7});
 const add=(g,m,x=0,y=0,z=0)=>{const mesh=new THREE.Mesh(g,m);mesh.position.set(x,y,z);group.add(mesh);return mesh;};
 if(kind==='halo'){const mesh=add(new THREE.TorusGeometry(.44,.035,8,s*2),gold);mesh.rotation.x=Math.PI/2;}
 if(kind==='glasses'){
  for(const side of [-1,1]){const lens=add(new THREE.TorusGeometry(.17,.032,8,s),dark,side*.22,0,0);lens.scale.y=.8;}
  const bridge=add(new THREE.CylinderGeometry(.025,.025,.13,8),dark);bridge.rotation.z=Math.PI/2;
 }
 if(kind==='headphones'){
  const band=add(new THREE.TorusGeometry(.53,.055,8,s*2,Math.PI),dark);band.position.y=-.12;
  for(const side of [-1,1])add(new THREE.SphereGeometry(.14,s,12),dark,side*.53,-.14,0).scale.set(.7,1.3,.9);
 }
 if(kind==='sprout'){
  add(new THREE.CylinderGeometry(.025,.035,.28,10),green,0,.14);
  for(const side of [-1,1]){const leaf=add(new THREE.SphereGeometry(.13,s,12),green,side*.12,.25,0);leaf.scale.set(1.3,.55,.4);leaf.rotation.z=side*.45;}
 }
 // Dispose unused materials now; the group's owner disposes used ones on replacement.
 const used=new Set(group.children.map(m=>m.material));for(const m of [dark,gold,green])if(!used.has(m))m.dispose();
 return group;
}
export function disposeAccessory(group){const materials=new Set();group.traverse(o=>{if(o.isMesh){o.geometry.dispose();materials.add(o.material);}});for(const m of materials)m.dispose();group.removeFromParent();}
