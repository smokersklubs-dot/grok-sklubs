'use strict';
// A real native ConPTY process, not a simulator. CI explicitly requires a Windows runner.
const test=require('node:test');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {LocalWindowsPty}=require('../src/main/local-windows-pty');
const required=process.env.SKLUBOT_WINDOWS_TERMINAL_TEST==='1';
if(required)assert.equal(process.platform,'win32','Windows ConPTY qualification must not skip');
test('real Windows ConPTY: typed command, output, resize and actual exit code',{skip:process.platform!=='win32',timeout:45000},async t=>{
  const p=new LocalWindowsPty();
  t.after(()=>p.close());
  let output='',end;
  p.start({kind:'cmd',cols:100,rows:28,onData:s=>{output=(output+s).slice(-64000)},onEnd:(reason,code)=>{end={reason,code}}});
  assert.equal(p.resize(92,30),true);
  assert.equal(p.write('set "OLLOBU_TAG=OLLOBU_CONPTY_"\r'),true);
  assert.equal(p.write('echo %OLLOBU_TAG%REAL_729\r'),true);
  for(let i=0;i<100&&!output.includes('OLLOBU_CONPTY_REAL_729');i++)await delay(200);
  assert.match(output,/OLLOBU_CONPTY_REAL_729/,'output from actual cmd process');
  assert.equal(p.write('exit 7\r'),true);
  for(let i=0;i<75&&!end;i++)await delay(200);
  assert.deepEqual(end,{reason:'exited',code:7});
});
test('real Windows ConPTY: explicit stop terminates the shell process',{skip:process.platform!=='win32',timeout:45000},async t=>{
  const p=new LocalWindowsPty();t.after(()=>p.close());
  let output='',end;
  const {pid}=p.start({kind:'cmd',cols:100,rows:28,onData:s=>{output=(output+s).slice(-64000)},onEnd:(reason,code)=>{end={reason,code}}});
  p.write('set "OLLOBU_TAG=OLLOBU_STOP_"\r');
  p.write('echo %OLLOBU_TAG%READY\r');
  for(let i=0;i<75&&!output.includes('OLLOBU_STOP_READY');i++)await delay(200);
  assert.match(output,/OLLOBU_STOP_READY/);
  p.close();
  assert.equal(end?.reason,'closed');
  assert.equal(p.write('echo MUST_NOT_RUN'),false);
  let alive=true;
  for(let i=0;i<75&&alive;i++){try{process.kill(pid,0);}catch{alive=false;}if(alive)await delay(200);}
  assert.equal(alive,false,'PTY process must exit after Stop');
});
