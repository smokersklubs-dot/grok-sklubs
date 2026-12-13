import {readFile,stat} from 'node:fs/promises';import {resolve} from 'node:path';import assert from 'node:assert/strict';import {replayCombat} from './combat-replay.mjs';
const path=resolve(process.argv[2]??'combat-trace.json');if((await stat(path)).size>12000000)throw Error('Trace limit');
const trace=JSON.parse(await readFile(path,'utf8')),report=await replayCombat(trace);
console.log(JSON.stringify({match:report.match,reason:report.reason,ticks:report.ticks,maxError:report.maxError}));assert.equal(report.match,true,'Browser combat trace diverged');
