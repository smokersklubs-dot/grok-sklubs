import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {BOTS,STATES,renderStaticAvatar} from './fluid.js';

const root=dirname(fileURLToPath(import.meta.url));
const out=join(root,'generated'),assets=join(root,'exports');
await mkdir(join(out,'exports'),{recursive:true});await mkdir(assets,{recursive:true});
const inputs=['index.html','styles.css','app.js','fluid.js','README.md','package.json','build.mjs','render-sample.mjs'];
const source=Object.fromEntries(await Promise.all(inputs.map(async name=>[name,await readFile(join(root,name),'utf8')])));
const engine=source['fluid.js'].replace(/^export /gm,'');
const app=source['app.js'].replace(/^import\s+[\s\S]*?from\s+['"]\.\/fluid\.js['"];?\s*/m,'');
const code='document.addEventListener("DOMContentLoaded",()=>{\n'+engine+'\n'+app+'\n},{once:true});';
const html=source['index.html']
  .replace(/<link\b[^>]*href=["'](?:\.\/)?styles\.css["'][^>]*>/,()=>'<style>'+source['styles.css']+'</style>')
  .replace(/<script\b[^>]*src=["'](?:\.\/)?app\.js["'][^>]*>\s*<\/script>/,()=>'<script>'+code.replace(/<\//g,'<\\/')+'</script>');
if(html.includes('src="app.js"')||html.includes("from './fluid.js'"))throw new Error('External script remains in standalone build.');
await writeFile(join(out,'index.html'),html);
const metadata=JSON.stringify({version:1,kind:'fluid-abstract-bots',names:'working-names',bots:BOTS,states:STATES,renderer:'locally deforming SVG contour and two eyes',runtime:'local demonstration, no AI backend'},null,2)+'\n';
const exportsList=[{name:'bots-fluid.json',content:metadata}];
for(const bot of BOTS)exportsList.push({name:bot.id+'.svg',content:'<?xml version="1.0" encoding="UTF-8"?>\n'+renderStaticAvatar({id:bot.id,size:512,decorative:false})});
const board='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="440" viewBox="0 0 1200 440"><rect width="1200" height="440" fill="#101116"/><g fill="#f5f5f7" font-family="Arial,Helvetica,sans-serif"><text x="40" y="54" font-size="26" font-weight="600">Une forme. Un regard. Du mouvement.</text>'+BOTS.map((bot,i)=>'<g transform="translate('+(30+i*295)+' 95)">'+renderStaticAvatar({id:bot.id,size:240})+'</g><text x="'+(150+i*295)+'" y="377" text-anchor="middle" font-size="18">'+bot.name+'</text>').join('')+'<text x="40" y="418" font-size="13" fill="#a8adb9">Étude de mouvement · Noms de travail · Aperçu statique de quatre silhouettes</text></g></svg>';
exportsList.push({name:'formes.svg',content:board});
for(const file of exportsList)await writeFile(join(assets,file.name),file.content);

const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=(c&1)?0xEDB88320^(c>>>1):c>>>1;return c>>>0;});
const crc32=b=>{let c=0xFFFFFFFF;for(const byte of b)c=crcTable[(c^byte)&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0;};
function zip(entries){const pieces=[],central=[];let offset=0;for(const item of entries){const name=Buffer.from(item.name),data=Buffer.from(item.content),crc=crc32(data),local=Buffer.alloc(30),header=Buffer.alloc(46);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x0800,6);local.writeUInt16LE(23934,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);header.writeUInt32LE(0x02014b50,0);header.writeUInt16LE(20,4);header.writeUInt16LE(20,6);header.writeUInt16LE(0x0800,8);header.writeUInt16LE(23934,14);header.writeUInt32LE(crc,16);header.writeUInt32LE(data.length,20);header.writeUInt32LE(data.length,24);header.writeUInt16LE(name.length,28);header.writeUInt32LE(offset,42);pieces.push(local,name,data);central.push(header,name);offset+=local.length+name.length+data.length;}const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...pieces,directory,end]);}
const offline=html.replace(/<a\b[^>]*href=["'](?:\.\/)?exports\/bots-fluid\.zip["'][^>]*>[\s\S]*?<\/a>/g,'');
const entries=[{name:'index.html',content:offline},{name:'README.md',content:source['README.md']},...inputs.map(name=>({name:'source/'+name,content:source[name]})),...exportsList];
await writeFile(join(assets,'bots-fluid.zip'),zip(entries));
for(const name of [...exportsList.map(file=>file.name),'bots-fluid.zip'])await copyFile(join(assets,name),join(out,'exports',name));
console.log(JSON.stringify({output:out,bots:BOTS.length,states:STATES.length,archiveEntries:entries.length,archive:join(assets,'bots-fluid.zip')}));
