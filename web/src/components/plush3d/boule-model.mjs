import * as THREE from 'three';
import { makeFurGeometry, makeFurMaterial } from './boule-fur.mjs';
import { PLUSH_ACCESSORY_SLOTS } from './accessory-contract.mjs';

/** Catalogue-aligned procedural art pass; the groomed Blender master is a separate asset. */
export function makeBouleModel({ color, compact, antialias = true }) {
  const resources = new Set(), own = resource => { resources.add(resource); return resource; };
  const root = new THREE.Group(); root.name = 'boule-01';
  const body = new THREE.Group(); body.name = 'body'; root.add(body);
  const fur = makeFurMaterial(color, antialias); own(fur.material);
  const skin = own(new THREE.MeshPhysicalMaterial({ color, roughness: 1, sheen: .65, sheenRoughness: 1, sheenColor: color }));
  const eyeBlack = own(new THREE.MeshPhysicalMaterial({ color: '#08080c', roughness: .11,
    clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: .85 }));
  const eyeWhite = own(new THREE.MeshStandardMaterial({ color: '#d8cedb', roughness: .44 }));
  const glint = own(new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
  const mouthBlack = own(new THREE.MeshBasicMaterial({ color: '#170e22' }));
  const tongueMat = own(new THREE.MeshStandardMaterial({ color: '#e9a1bd', roughness: .78 }));
  const sphere = own(new THREE.SphereGeometry(1, compact ? 24 : 36, compact ? 18 : 28));
  let furStrands = 0;
  function furry(radii, count, seed, face = false, kind = 'body') {
    const group = new THREE.Group(), core = new THREE.Mesh(sphere, skin);
    core.scale.set(...radii); group.add(core);
    const strands = Math.round(count * (compact ? .42 : 1)); furStrands += strands;
    const geometry = own(makeFurGeometry(strands, radii, seed, face, kind));
    const hair = new THREE.Mesh(geometry, fur.material); hair.name = 'fur'; group.add(hair);
    return group;
  }
  body.add(furry([.84, .89, .64], 26000, 13, true));
  const feet = [-1, 1].map(side => {
    const foot = furry([.19, .10, .22], 1200, side + 50, false, 'foot');
    foot.name = side < 0 ? 'left-foot' : 'right-foot'; foot.position.set(side * .29, -.90, .10);
    body.add(foot); return foot;
  });
  const leftArm = new THREE.Group(); leftArm.name = 'left-arm'; leftArm.position.set(-.78, -.13, .055);
  const wavingHand = furry([.15, .25, .16], 1900, 7, false, 'arm'); wavingHand.position.set(-.17, .20, .03);
  wavingHand.rotation.z = .48; leftArm.add(wavingHand); body.add(leftArm);
  const rightArm = new THREE.Group(); rightArm.name = 'right-arm'; rightArm.position.set(.77, -.23, .04);
  const restingHand = furry([.14, .25, .15], 1900, 11, false, 'arm'); restingHand.position.set(.055, -.085, 0);
  restingHand.rotation.z = .18; rightArm.add(restingHand); body.add(rightArm);

  function mesh(material, scale, position) {
    const object = new THREE.Mesh(sphere, material); object.scale.set(...scale); object.position.set(...position); return object;
  }
  const eyes = [-1, 1].map(side => {
    const socket = new THREE.Group(); socket.name = side < 0 ? 'left-eye' : 'right-eye';
    socket.position.set(side * .257, .295, .577);
    const normal = new THREE.Vector3(side * .257 / (.84 ** 2), .295 / (.89 ** 2), .577 / (.64 ** 2)).normalize();
    socket.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    const visible = new THREE.Group(); visible.name = 'eye-opening'; socket.add(visible);
    visible.add(mesh(eyeWhite, [.136, .144, .041], [0, 0, .010]));
    const pupil = new THREE.Group(); pupil.name = 'pupil'; visible.add(pupil);
    pupil.add(mesh(eyeBlack, [.126, .135, .050], [0, 0, .026]));
    pupil.add(mesh(glint, [.028, .031, .008], [-.038, .049, .071]));
    pupil.add(mesh(glint, [.008, .009, .005], [.035, -.041, .070]));
    const lid = mesh(skin, [.135, .143, .044], [0, 0, .017]);
    lid.name = 'eyelid'; lid.visible = false; socket.add(lid);
    const lidPath = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-.104, 0, .073),
      new THREE.Vector3(0, -.034, .080), new THREE.Vector3(.104, 0, .073));
    const crease = new THREE.Mesh(own(new THREE.TubeGeometry(lidPath, 16, .008, 6, false)), mouthBlack);
    crease.name = 'eyelid-crease'; crease.visible = false; socket.add(crease);
    body.add(socket); return { socket, visible, pupil, lid, crease };
  });

  const mouth = new THREE.Group(); mouth.name = 'mouth'; mouth.position.set(0, .11, .638); body.add(mouth);
  const smileCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-.11, .012, .023),
    new THREE.Vector3(0, -.078, .033), new THREE.Vector3(.11, .012, .023));
  const smile = new THREE.Mesh(own(new THREE.TubeGeometry(smileCurve, 24, .014, 8, false)), mouthBlack); mouth.add(smile);
  const openMouth = mesh(mouthBlack, [.087, .055, .014], [0, -.023, .034]); openMouth.visible = false; mouth.add(openMouth);
  const tongue = mesh(tongueMat, [.050, .017, .006], [0, -.046, .049]); tongue.visible = false; mouth.add(tongue);

  const anchorPositions = { head: [0, .99, 0], face: [0, .18, .72], left: [-1.04, .02, 0],
    right: [.98, -.04, 0], back: [0, .18, -.70] };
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
        eye.visible.visible = opening >= .13;
        eye.pupil.position.set(active ? gaze[0] * .013 : 0, active ? gaze[1] * .012 : 0, 0);
        eye.lid.visible = opening < .13; eye.crease.visible = opening < .13;
      }
      const speaking = state === 'speaking' && active;
      const amplitude = speaking ? Math.max(0, Math.min(1, level)) : 0;
      openMouth.visible = amplitude > .035; tongue.visible = amplitude > .28;
      openMouth.scale.y = .016 + amplitude * .078;
      tongue.position.y = -.021 - amplitude * .046;
      tongue.scale.y = .008 + amplitude * .010;
      smile.scale.y = 1 - amplitude * .3;
      fur.tick(time, active);
    },
    dispose() { if (disposed) return; disposed = true; for (const resource of resources) resource.dispose(); root.clear(); },
  };
}
