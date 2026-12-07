import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {COLLECTION,collectionProfile,collectionProfileJson} from '../src/collection.mjs';
import {validateProfile,parseProfile,DEFAULT_PROFILE} from '../src/profiles.mjs';
import {portraitFraming} from '../src/art-direction.mjs';
import {createMicroTexture,applyStudioMaterial,createEyeAnchor} from '../src/studio-look.mjs';
import {eyePose} from '../src/eye-engine.mjs';
test('twelve distinct original profiles roundtrip without altering the default',()=>{
 assert.equal(COLLECTION.length,12);assert.equal(new Set(COLLECTION.map(x=>x.profile.shape)).size,12);
 for(const entry of COLLECTION){const p=collectionProfile(entry.id);assert.deepEqual(parseProfile(collectionProfileJson(entry.id)),validateProfile(p));p.color='#ffffff';assert.equal(collectionProfile(entry.id).color,entry.profile.color);}
 assert.equal(DEFAULT_PROFILE.shape,'cloud');assert.throws(()=>collectionProfile('unknown'));
});
test('portrait framing accommodates portrait and wide viewports and accessories',()=>{
 const p=collectionProfile('nova');const wide=portraitFraming(3,p),narrow=portraitFraming(.65,p);assert.ok(narrow.distance>wide.distance);assert.ok(wide.distance<6.6);
 const halo=portraitFraming(3,{...p,accessory:'halo'});assert.ok(halo.distance>wide.distance&&halo.targetY>wide.targetY);
});
test('surface-normal eye anchors stay finite and face outward for all collection profiles',()=>{
 const anchor=createEyeAnchor(),m=new THREE.Object3D(),front=new THREE.Vector3(0,0,1);
 for(const entry of COLLECTION)for(const side of [-1,1])for(const wave of [0,.03,.065]){
  const pose=eyePose(side,{gaze:[.4,-.3],eyeOpen:.8},entry.profile);
  anchor(m,pose,1.7,wave,entry.profile.shape,entry.profile);
  assert.ok([...m.position,...m.quaternion,...m.scale].every(Number.isFinite));
  const n=front.clone().applyQuaternion(m.quaternion);assert.ok(n.dot(new THREE.Vector3(...pose.direction))>.3);
 }
});
test('microtexture is deterministic and glossy materials clear bump state',()=>{
 const t=createMicroTexture(),u=createMicroTexture(),m=new THREE.MeshPhysicalMaterial();
 assert.deepEqual(t.image.data,u.image.data);
 applyStudioMaterial(m,'silicone','#eee9e1',t,true);assert.equal(m.bumpMap,t);assert.ok(m.bumpScale>0);
 applyStudioMaterial(m,'chrome','#aaaaaa',t,true);assert.equal(m.bumpMap,null);assert.equal(m.bumpScale,0);
 t.dispose();u.dispose();m.dispose();
});
