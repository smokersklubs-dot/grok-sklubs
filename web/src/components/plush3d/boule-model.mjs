import * as THREE from 'three';
import { makeFurGeometry, makeFurMaterial } from './boule-fur.mjs';
import { PLUSH_ACCESSORY_SLOTS } from './accessory-contract.mjs';

/** Original procedural prototype of catalogue shape 01; not a production GLB/rig. */
export function makeBouleModel({ color, compact }) {
  const resources = new Set(), own = resource => { resources.add(resource); return resource; };
  const root = new THREE.Group(); root.name = 'boule-01';
  const body = new THREE.Group(); body.name = 'body'; root.add(body);
  const fur = makeFurMaterial(color); own(fur.material);
  const skin = own(new THREE.MeshPhysicalMaterial({ color, roughness: .93, sheen: .8, sheenRoughness: 1, sheenColor: color }));
  const eyeBlack = own(new THREE.MeshPhysicalMaterial({ color: '#08080c', roughness: .11,
    clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: .85 }));
  const eyeWhite = own(new THREE.MeshStandardMaterial({ color: '#e9e4ed', roughness: .34 }));
  const glint = own(new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
  const mouthBlack = own(new THREE.MeshBasicMaterial({ color: '#170e22' }));
  const tongueMat = own(new THREE.MeshStandardMaterial({ color: '#e9a1bd', roughness: .78 }));
  const sphere = own(new THREE.SphereGeometry(1, compact ? 24 : 36, compact ? 18 : 28));
  let furStrands = 0;
  function furry(radii, count, seed, face = false) {
    const group = new THREE.Group(), core = new THREE.Mesh(sphere, skin);
    core.scale.set(...radii); group.add(core);
    const strands = Math.round(count * (compact ? .42 : 1)); furStrands += strands;
    const geometry = own(makeFurGeometry(strands, radii, seed, face));
    const hair = new THREE.Mesh(geometry, fur.material); hair.name = 'fur'; group.add(hair);
    return group;
  }
  body.add(furry([.84, .96, .65], 26000, 13, true));
  const feet = [-1, 1].map(side => {
    const foot = furry([.22, .14, .26], 1200, side + 50);
    foot.name = side < 0 ? 'left-foot' : 'right-foot'; foot.position.set(side * .31, -.96, .11);
    body.add(foot); return foot;
  });
  const leftArm = new THREE.Group(); leftArm.name = 'left-arm'; leftArm.position.set(-.73, -.19, .035);
  const wavingHand = furry([.155, .30, .16], 1900, 7); wavingHand.position.set(-.10, .22, 0);
  wavingHand.rotation.z = .42; leftArm.add(wavingHand); body.add(leftArm);
  const rightArm = new THREE.Group(); rightArm.name = 'right-arm'; rightArm.position.set(.76, -.20, .04);
  const restingHand = furry([.15, .29, .16], 1900, 11); restingHand.position.set(.03, -.11, 0);
  restingHand.rotation.z = .18; rightArm.add(restingHand); body.add(rightArm);

  function mesh(material, scale, position) {
    const object = new THREE.Mesh(sphere, material); object.scale.set(...scale); object.position.set(...position); return object;
  }
  const eyes = [-1, 1].map(side => {
    const socket = new THREE.Group(); socket.name = side < 0 ? 'left-eye' : 'right-eye';
    socket.position.set(side * .28, .28, .592);
    const normal = new THREE.Vector3(side * .28 / (.84 ** 2), .28 / (.96 ** 2), .592 / (.65 ** 2)).normalize();
    socket.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    const visible = new THREE.Group(); visible.name = 'eye-opening'; socket.add(visible);
    visible.add(mesh(eyeWhite, [.165, .177, .072], [0, 0, .018]));
    const pupil = new THREE.Group(); pupil.name = 'pupil'; visible.add(pupil);
    pupil.add(mesh(eyeBlack, [.141, .153, .080], [0, 0, .056]));
    pupil.add(mesh(glint, [.041, .045, .013], [-.043, .057, .123]));
    pupil.add(mesh(glint, [.015, .017, .010], [.044, -.052, .121]));
    const lid = mesh(skin, [.163, .174, .077], [0, 0, .031]);
    lid.name = 'eyelid'; lid.visible = false; socket.add(lid);
    const lidPath = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-.12, 0, .112),
      new THREE.Vector3(0, -.043, .128), new THREE.Vector3(.12, 0, .112));
    const crease = new THREE.Mesh(own(new THREE.TubeGeometry(lidPath, 16, .010, 6, false)), mouthBlack);
    crease.name = 'eyelid-crease'; crease.visible = false; socket.add(crease);
    body.add(socket); return { socket, visible, pupil, lid, crease };
  });

  const mouth = new THREE.Group(); mouth.name = 'mouth'; mouth.position.set(0, -.018, .657); body.add(mouth);
  const smileCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-.125, .016, .027),
    new THREE.Vector3(0, -.093, .045), new THREE.Vector3(.125, .016, .027));
  const smile = new THREE.Mesh(own(new THREE.TubeGeometry(smileCurve, 24, .017, 8, false)), mouthBlack); mouth.add(smile);
  const openMouth = mesh(mouthBlack, [.102, .065, .018], [0, -.029, .042]); openMouth.visible = false; mouth.add(openMouth);
  const tongue = mesh(tongueMat, [.058, .020, .008], [0, -.055, .061]); tongue.visible = false; mouth.add(tongue);

  const anchorPositions = { head: [0, 1.06, 0], face: [0, .15, .77], left: [-.95, .04, 0],
    right: [.95, .04, 0], back: [0, .18, -.73] };
  const anchorNormals = { head: [0, 1, 0], face: [0, .1, 1], left: [-1, 0, 0], right: [1, 0, 0], back: [0, 0, -1] };
  const anchors = PLUSH_ACCESSORY_SLOTS.map(name => {
    const anchor = new THREE.Group(); anchor.name = name; anchor.position.set(...anchorPositions[name]);
    anchor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...anchorNormals[name]).normalize());
    anchor.userData.accessorySlot = true; body.add(anchor); return anchor;
  });
  let disposed = false;
  return {
    root, body, anchors, furStrands,
    setColor(hex) { skin.color.set(hex); skin.sheenColor.set(hex); fur.material.color.set(hex); },
    pose({ time, active, state, level, gaze, blink, impulse }) {
      const sleeping = state === 'sleeping', listening = state === 'listening';
      const happy = state === 'happy' || state === 'success' || state === 'euphoric';
      const thinking = ['thinking', 'searching', 'reading', 'working', 'browsing', 'shell'].includes(state);
      const breath = active ? Math.sin(time * (sleeping ? 1.2 : 1.8)) * (sleeping ? .012 : .008) : 0;
      body.scale.set(1 - breath * .45 + impulse * .035, 1 + breath - impulse * .05, 1 - breath * .3);
      body.position.y = active ? Math.max(0, impulse) * .06 + (happy ? Math.abs(Math.sin(time * 3.2)) * .025 : 0) : 0;
      body.rotation.z = active ? (listening ? .035 : thinking ? Math.sin(time * .75) * .027 : 0) + impulse * .035 : 0;
      body.rotation.y = active ? gaze[0] * .055 : 0;
      leftArm.rotation.z = active ? -.12 + Math.sin(time * (happy ? 6 : 1.9)) * (happy ? .21 : .055) - impulse * .32 : -.12;
      rightArm.rotation.z = active ? Math.sin(time * 1.3) * .027 + impulse * .11 : 0;
      const opening = sleeping ? .025 : Math.max(.035, 1 - blink);
      for (const eye of eyes) {
        eye.visible.scale.y = opening;
        eye.pupil.position.set(active ? gaze[0] * .021 : 0, active ? gaze[1] * .018 : 0, 0);
        eye.lid.visible = opening < .13; eye.crease.visible = opening < .13;
      }
      const speaking = state === 'speaking' && active;
      const amplitude = speaking ? Math.max(0, Math.min(1, level)) : 0;
      openMouth.visible = amplitude > .035; tongue.visible = amplitude > .28;
      openMouth.scale.y = .019 + amplitude * .095;
      tongue.position.y = -.025 - amplitude * .056;
      tongue.scale.y = .010 + amplitude * .012;
      smile.scale.y = 1 - amplitude * .3;
      fur.tick(time, active);
    },
    dispose() { if (disposed) return; disposed = true; for (const resource of resources) resource.dispose(); root.clear(); },
  };
}
