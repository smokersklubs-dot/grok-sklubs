import test from "node:test";
import assert from "node:assert/strict";
import {sshProfiles,sshCommand} from "../src/competitor/ssh-profile.js";
const p={id:"lab",userId:"u",botId:"b",host:"10.1.2.3",port:22,username:"developer"};
test("operator profiles are bound to owner and bot; invalid hosts and options refused",()=>{
  assert.deepEqual(sshProfiles(JSON.stringify([p]),"u","b"),[p]);
  assert.deepEqual(sshProfiles(JSON.stringify([p]),"other","b"),[]);
  assert.deepEqual(sshProfiles(JSON.stringify([p]),"u","other"),[]);
  assert.deepEqual(sshProfiles(JSON.stringify([{...p,host:"example.org"},{...p,id:"bad;id"},{...p,username:"-o"},{...p,port:0}]),"u","b"),[]);
  assert.deepEqual(sshProfiles("malformed","u","b"),[]);
});
test("SSH command pins host key and disables password and forwarding",()=>{
  const cmd=sshCommand(p);
  for(const s of ["StrictHostKeyChecking=yes","UserKnownHostsFile=/root/.ssh/sklubot-lab.known_hosts","BatchMode=yes","PasswordAuthentication=no","ForwardAgent=no","ClearAllForwardings=yes","IdentityAgent=none","-i /root/.ssh/sklubot-lab.key","-- 10.1.2.3"])assert.ok(cmd.includes(s));
  assert.throws(()=>sshCommand({...p,host:"10.0.0.1;echo bad"}));
  assert.throws(()=>sshCommand({...p,username:"-o"}));
});
