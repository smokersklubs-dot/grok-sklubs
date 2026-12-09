import {build} from 'esbuild';
import {mkdir,cp,copyFile} from 'node:fs/promises';
const root=new URL('./',import.meta.url),out=new URL('dist/',root);
await mkdir(out,{recursive:true});
await build({entryPoints:[new URL('editor.mjs',root).pathname],outfile:new URL('editor.js',out).pathname,bundle:true,format:'esm',platform:'browser',target:'es2022',legalComments:'linked'});
await copyFile(new URL('index.html',root),new URL('index.html',out));
await copyFile(new URL('style.css',root),new URL('style.css',out));
await cp(new URL('../assets/',root),new URL('assets/',out),{recursive:true});
