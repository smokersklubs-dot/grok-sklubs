'use strict';
// A real native ConPTY process, not a simulator. CI explicitly requires a Windows runner.
const test=require('node:test');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {LocalWindowsPty}=require('../src/main/local-windows-pty');
const required=process.env.SKLUBOT_WINDOWS_TERMINAL_TEST==='1';
if(required)assert.equal(process.platform,'win32','Windows ConPTY qualification must not skip');
async function waitGone(pid){
  assert.ok(Number.isInteger(pid)&&pid>0,'actual native shell PID');
  for(let i=0;i<75;i++){
    try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;throw e;}
    await delay(200);
  }
  assert.fail('PTY process must exit: '+pid);
}
test('real Windows ConPTY: typed command, output, resize and actual exit code',{skip:process.platform!=='win32',timeout:45000},async t=>{
  const p=new LocalWindowsPty();
  t.after(()=>p.close());
  let output='',end;
  const {pid}=p.start({kind:'cmd',cols:100,rows:28,onData:s=>{output=(output+s).slice(-64000)},onEnd:(reason,code)=>{end={reason,code}}});
  assert.equal(p.resize(92,30),true);
  assert.equal(p.write('set "OLLOBU_TAG=OLLOBU_CONPTY_"\r'),true);
  assert.equal(p.write('echo %OLLOBU_TAG%REAL_729\r'),true);
  for(let i=0;i<100&&!output.includes('OLLOBU_CONPTY_REAL_729');i++)await delay(200);
  assert.match(output,/OLLOBU_CONPTY_REAL_729/,'output from actual cmd process');
  assert.equal(p.write('exit 7\r'),true);
  for(let i=0;i<75&&!end;i++)await delay(200);
  assert.deepEqual(end,{reason:'exited',code:7});
  await waitGone(pid);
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
  await waitGone(pid);
});
test('real Windows ConPTY: PowerShell command output and native exit',{skip:process.platform!=='win32',timeout:60000},async t=>{
  const p=new LocalWindowsPty();t.after(()=>p.close());
  let output='',end;
  const {pid}=p.start({kind:'powershell',cols:100,rows:28,onData:s=>{output=(output+s).slice(-64000)},onEnd:(reason,code)=>{end={reason,code}}});
  assert.equal(p.write("$tag = 'OLLOBU_PS_'\r"),true);
  assert.equal(p.write("Write-Output ($tag + 'REAL_729')\r"),true);
  for(let i=0;i<125&&!output.includes('OLLOBU_PS_REAL_729');i++)await delay(200);
  assert.match(output,/OLLOBU_PS_REAL_729/,'output from actual PowerShell process');
  assert.equal(p.write('exit 9\r'),true);
  for(let i=0;i<75&&!end;i++)await delay(200);
  assert.deepEqual(end,{reason:'exited',code:9});
  await waitGone(pid);
});
