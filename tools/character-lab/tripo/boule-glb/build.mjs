// Stage 2: master -> reoriented, simplified, cleaned textures, quantized + meshopt-compressed GLB.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, weld, simplify, transformMesh, prune, meshopt, dedup } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { readFileSync } from 'node:fs';
import { smoothMouth, sinkEyes } from './smooth.mjs';
const [input, output, targetTris, texDir, tier] = process.argv.slice(2);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
await doc.transform(dequantize());
for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|quantization/i.test(e.extensionName)) e.dispose();
const mesh = doc.getRoot().listMeshes()[0], prim = mesh.listPrimitives()[0];
const tris = prim.getIndices().getCount() / 3;
transformMesh(mesh, [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1]); // +X face -> +Z
const pos = prim.getAttribute('POSITION'); const v = [0, 0, 0]; let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); } }
transformMesh(mesh, [1,0,0,0, 0,1,0,0, 0,0,1,0, -(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2, 1]); // centred, feet on y=0
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: Number(targetTris) / tris, error: 0.02 }));
console.log('mouth vertices smoothed', smoothMouth(doc.getRoot().listMeshes()[0].listPrimitives()[0], { cx: -0.003, cy: 0.487, rx: 0.088, ry: 0.036 }));
console.log('eye vertices sunk', sinkEyes(doc.getRoot().listMeshes()[0].listPrimitives()[0], [
  { apex: [-0.1262, 0.578, 0.3005], normal: [-0.04, 0.151, 0.988] }, { apex: [0.1239, 0.5759, 0.3048], normal: [0.07, 0.143, 0.987] }]));
const mat = doc.getRoot().listMaterials()[0]; mat.setName('boule-01-fur');
mesh.setName('boule-01'); doc.getRoot().listNodes()[0].setName('boule-01');
const swap = (tex, file) => { tex.setImage(readFileSync(`${texDir}/${file}-${tier}.jpg`)).setMimeType('image/jpeg').setURI(`${file}.jpg`).setName(file); };
swap(mat.getBaseColorTexture(), 'color'); swap(mat.getMetallicRoughnessTexture(), 'orm');
// Tripo's normal map is flat here (std. dev. ~2/255): the fur lives in the albedo, so it is dropped (weight, one sampler).
const normalTex = mat.getNormalTexture(); mat.setNormalTexture(null); normalTex?.dispose();
if (mat.getOcclusionTexture() && mat.getOcclusionTexture() !== mat.getMetallicRoughnessTexture()) console.log('separate occlusion texture kept');
await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
doc.getRoot().getAsset().generator = 'SKLUBOT boule-anim pipeline (gltf-transform + meshoptimizer)';
await io.write(output, doc);
const p = doc.getRoot().listMeshes()[0].listPrimitives()[0];
console.log(JSON.stringify({ output, triangles: p.getIndices().getCount() / 3, vertices: p.getAttribute('POSITION').getCount(), height: max[1] - min[1] }));
