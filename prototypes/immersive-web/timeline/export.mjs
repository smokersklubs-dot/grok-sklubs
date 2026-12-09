import {mkdir,copyFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateSequence} from './timeline.mjs';
const allowed=new Set(['assets/far.svg','assets/mid.svg','assets/near.svg']);
const here=fileURLToPath(new URL('.',import.meta.url));
export const prepareExport=input=>{
  const sequence=validateSequence(input);
  if(sequence.clips.some(c=>c.scene.layers.some(l=>!allowed.has(l.asset))))throw new TypeError('Asset not bundled');
  if(sequence.clips.some(c=>c.scene.canvas.width/c.scene.canvas.height<.25||c.scene.canvas.width/c.scene.canvas.height>4))throw new TypeError('Invalid export aspect');
  const trigger=sequence.clips[0].timeline.trigger;
  if(sequence.clips.some(c=>c.timeline.trigger!==trigger))throw new TypeError('Mixed sequence triggers unsupported');
  return {version:1,clips:sequence.clips.map(({scene,timeline,overlap})=>({scene,timeline,overlap}))};
};
const html=`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'"><link rel="icon" href="data:,"><title>Horizon — Séquence animée</title><link rel="stylesheet" href="style.css"></head><body><main><section id="journey"><div id="stage"><div id="planes" aria-hidden="true"></div><header><p>SKLUBOT · WD02.3</p><h1>Horizon</h1><p>Une composition en mouvement.</p></header><div id="controls"><label>Timeline <input id="time" type="range" min="0" max="1" value="0" step="0.01"></label><button id="play">Lire</button><button id="pause">Pause</button></div><p id="status" role="status">Chargement…</p></div></section><section id="end"><h2>Un récit en plusieurs scènes.</h2><p>Visuels vectoriels originaux. Site autonome sans service externe.</p></section></main><script type="module" src="runtime.mjs"></script></body></html>`;
const css=`*{box-sizing:border-box}body{margin:0;background:#132e34;color:white;font:16px/1.5 system-ui,sans-serif}#journey{height:250vh}#stage{position:sticky;top:0;height:100vh;overflow:hidden;background:#263d55;isolation:isolate}#planes,.clip{position:absolute;inset:0;overflow:hidden}#planes{isolation:isolate}.clip{background:#263d55}.plane{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}header{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;text-align:center;padding:24px;text-shadow:0 2px 12px #10242c;background:linear-gradient(transparent,#10242c80,transparent);pointer-events:none}h1{font-size:clamp(3rem,12vw,8rem);line-height:1;margin:0}#controls{position:absolute;bottom:40px;left:12px;right:12px;display:flex;flex-wrap:wrap;justify-content:center;gap:8px}#controls label,button{background:#132e34;color:white;padding:8px;border:1px solid #fff;border-radius:4px}#controls input{max-width:42vw}button:focus-visible,input:focus-visible{outline:3px solid #ffca7e;outline-offset:3px}#status{position:absolute;bottom:0;left:12px;font-size:12px}#end{padding:40px;min-height:45vh}body[data-trigger=time] #journey{height:100vh}@media(prefers-reduced-motion:reduce){#journey{height:100vh}}`;
export async function exportSite(input,destination){
  const project=prepareExport(input),out=resolve(destination);
  // Refuse to overwrite any existing folder, including symbolic links.
  await mkdir(out);await mkdir(join(out,'assets'));
  await Promise.all([writeFile(join(out,'index.html'),html),writeFile(join(out,'style.css'),css),writeFile(join(out,'project.json'),JSON.stringify(project)),copyFile(join(here,'runtime.mjs'),join(out,'runtime.mjs')),copyFile(join(here,'timeline.mjs'),join(out,'timeline.mjs')),copyFile(join(here,'../scene.mjs'),join(out,'scene.mjs')),...[...allowed].map(asset=>copyFile(join(here,'..',asset),join(out,asset)))]);
  // Timeline's source import expects the parent folder; rewrite only this fixed import for the flat export.
  const {readFile}=await import('node:fs/promises');const path=join(out,'timeline.mjs');await writeFile(path,(await readFile(path,'utf8')).replace("'../scene.mjs'","'./scene.mjs'"));
  return out;
}
