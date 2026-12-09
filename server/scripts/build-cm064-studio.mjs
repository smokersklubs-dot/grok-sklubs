// Operator-only build from an installed, reviewed local dependency tree. Never downloads dependencies.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../runtime'),studio=resolve(here,'../../examples/creative-studio/CM06.4-three');
const key='cm064-studio@0.1.0',file='studio.min.js';
for(const [path,name,version,license] of [['three','three','0.180.0','MIT'],['@dimforge/rapier3d-compat','@dimforge/rapier3d-compat','0.19.0','Apache-2.0']]){
 const p=JSON.parse(readFileSync(join(studio,'node_modules',path,'package.json'),'utf8'));
 if(p.name!==name||p.version!==version||p.license!==license)throw Error('Unexpected game dependency');
}
const result=await build({entryPoints:[join(studio,'main.mjs')],bundle:true,format:'iife',platform:'browser',target:'es2022',minify:true,write:false,legalComments:'inline'});
const bytes=Buffer.from(result.outputFiles[0].contents);
if(bytes.length>8000000)throw Error('Studio runtime limit');
const integrity='sha384-'+createHash('sha384').update(bytes).digest('base64'),manifestPath=join(root,'manifest.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8')),dest=join(root,key);
if(manifest[key]&&manifest[key].integrity!==integrity)throw Error('Immutable runtime version differs; operator must review and bump version');
mkdirSync(dest,{recursive:true});if(existsSync(join(dest,file))&&!readFileSync(join(dest,file)).equals(bytes))throw Error('Existing bundle differs');
writeFileSync(join(dest,file),bytes);
writeFileSync(join(dest,'THREE-LICENSE'),readFileSync(join(studio,'node_modules/three/LICENSE')));
const apache=readFileSync(process.env.CM064_APACHE_LICENSE??'/usr/share/common-licenses/Apache-2.0');if(!apache.toString('utf8').includes('Apache License')||!apache.toString('utf8').includes('Version 2.0'))throw Error('Provide verified Apache-2.0 license text');writeFileSync(join(dest,'RAPIER-LICENSE'),apache);
writeFileSync(join(dest,'RAPIER-LICENSE-NOTICE'),'Apache-2.0 — Copyright 2020 Dimforge EURL. https://github.com/dimforge/rapier.js/blob/master/LICENSE\nFull license included in standalone qualification distribution.\n');
manifest[key]={file,integrity,licence:'MIT AND Apache-2.0',source:'local reviewed CM06.4 studio source and pinned npm packages'};
writeFileSync(manifestPath+'.tmp',JSON.stringify(manifest,null,2)+'\n');renameSync(manifestPath+'.tmp',manifestPath);
console.log(JSON.stringify({key,integrity,bytes:bytes.length}));
