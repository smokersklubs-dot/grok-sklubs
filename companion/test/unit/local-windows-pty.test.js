'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {LocalWindowsPty,shellOf,shellEnv,validSize,MAX_INPUT}=require('../../src/main/local-windows-pty');
function fixture(opts={}){
  const events=[];let data,exit,launch;
  const fake={pid:4321,write:s=>events.push(['write',s]),resize:(c,r)=>events.push(['size',c,r]),kill:()=>events.push(['kill']),onData:cb=>{data=cb},onExit:cb=>{exit=cb}};
  const p=new LocalWindowsPty({platform:'win32',env:{SystemRoot:'C:\\Windows',PATH:'C:\\Windows',SKLUBOT_TOKEN:'secret',NODE_OPTIONS:'--bad'},home:'C:\\Users\\Fixture',exists:()=>true,load:()=>({spawn:(...args)=>{launch=args;return fake}}),...opts});
  const start=(kind='cmd')=>p.start({kind,cols:100,rows:30,onData:s=>events.push(['data',s]),onEnd:(...s)=>events.push(['end',...s])});
  return {p,start,events,emit:s=>data(s),exit:code=>exit({exitCode:code}),get launch(){return launch}};
}
test('uses fixed Windows binaries and ConPTY; strips internal app environment',()=>{
  const f=fixture();f.start('powershell');
  assert.match(f.launch[0],/System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
  assert.deepEqual(f.launch[1],['-NoLogo','-NoProfile']);
  assert.equal(f.launch[2].useConpty,true);
  assert.equal(f.launch[2].env.SKLUBOT_TOKEN,undefined);
  assert.equal(f.launch[2].env.NODE_OPTIONS,undefined);
  assert.throws(()=>shellOf('arbitrary',{SystemRoot:'C:\\Windows'}),/Unsupported/);
  assert.throws(()=>shellOf('cmd',{SystemRoot:'relative'}),/unavailable/);
  f.p.close();
});
test('input, resize, output and exit are bound to one live session; no replay',()=>{
  const f=fixture();assert.equal(f.p.write('echo no'),false);
  f.start();assert.throws(()=>f.start(),/Close/);
  assert.equal(f.p.write('echo test\r'),true);
  assert.equal(f.p.write('x'.repeat(MAX_INPUT+1)),false);
  assert.equal(f.p.write('\0'),false);
  assert.equal(f.p.resize(88,22),true);assert.equal(f.p.resize(1,1000),false);
  f.emit('one');f.exit(7);f.emit('late');assert.equal(f.p.write('late'),false);
  f.p.close();assert.deepEqual(f.events,[['write','echo test\r'],['size',88,22],['data','one'],['end','exited',7]]);
});
test('close and expiry terminate once; new terminal cannot receive old output',async()=>{
  const f=fixture({lifetime:25});f.start();f.p.close();f.p.close();f.exit(0);
  assert.equal(f.events.filter(e=>e[0]==='kill').length,1);
  f.start();await new Promise(r=>setTimeout(r,60));
  assert.equal(f.events.filter(e=>e[0]==='kill').length,2);
  assert.deepEqual(f.events.filter(e=>e[0]==='end').map(e=>e[1]),['closed','expired']);
});
test('non-Windows refuses before spawning; dimensions bounded',()=>{
  const f=fixture({platform:'linux'});assert.throws(()=>f.start(),/Windows only/);
  assert.equal(validSize(20,5),true);assert.equal(validSize(301,5),false);
});
