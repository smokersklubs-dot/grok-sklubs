import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // child processes import ./src/... from here, whatever the caller's cwd

test("local-only Social Studio never replays an approved delivery after process restart", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-social-restart-"));
  const env = {...process.env, DATA_DIR:dir, DB_PATH:path.join(dir,"restart.db"),
    SESSION_SECRET:"ss22-restart-test-not-production", NO_SCHEDULER:"0",
    SHELL_ENABLED:"0", EMAIL_VERIFICATION:"0", SOCIAL_SANDBOX:"1"};
  const run = (source:string) => {
    const child = spawnSync(process.execPath, ["--import","tsx","--input-type=module","-e",source],
      {cwd:SERVER_DIR,env,encoding:"utf8",timeout:45000});
    assert.equal(child.status,0,child.error?.message ?? child.stderr ?? child.stdout);
    return child.stdout;
  };
  try {
    const first = run(`
      import assert from "node:assert/strict";
      const { users } = await import("./src/store.ts");
      const { social } = await import("./src/social-service.ts");
      const user = users.create("restart@example.invalid","Restart fixture","unused-test-hash");
      const account = social.accounts.upsert(user.id,"sandbox",{externalId:"sb_restart",handle:"@restart",displayName:"Restart",creds:{token:"fixture"},scopes:["sandbox.write"]});
      const draft = social.posts.create(user.id,{text:"Never replay while disabled",scheduledAt:new Date(Date.now()-60000).toISOString(),accounts:[account.id]},"user");
      social.posts.requestApproval(user.id,draft.id,"user");
      const approved = social.posts.decide(user.id,draft.id,"approved","user:"+user.id);
      assert.equal(approved.deliveries[0].status,"scheduled");
      console.log("FIXTURE:"+JSON.stringify({owner:user.id,post:draft.id,account:account.id}));
      process.exit(0);
    `);
    const match = first.split("\n").find(line=>line.startsWith("FIXTURE:"));
    assert.ok(match);
    const fixture = JSON.parse(match.slice(8));
    const second = run(`
      import assert from "node:assert/strict";
      const {config} = await import("./src/config.ts");
      const {social,publisher,startSocial} = await import("./src/social-service.ts");
      const {sandboxState} = await import("./src/social-net-sandbox.ts");
      const f = ${JSON.stringify(fixture)};
      assert.equal(config.schedulerOff,false);
      assert.equal(social.posts.view(f.owner,f.post).deliveries[0].status,"scheduled");
      assert.ok(social.pub.due(Date.now()).some(d=>d.post_id===f.post));
      let ticks=0, checks=0;
      const originalTick=publisher.tick;
      publisher.tick=async()=>{ticks++;return originalTick();};
      const originalVerify=publisher.verify;
      publisher.verify=async()=>{checks++;return originalVerify();};
      startSocial();
      await new Promise(resolve=>setTimeout(resolve,200));
      assert.equal(ticks,0);
      assert.equal(checks,0);
      assert.equal(sandboxState.calls,0);
      assert.equal(social.posts.view(f.owner,f.post).deliveries[0].status,"scheduled");
      console.log("RESTART_GUARD_OK");
      process.exit(0);
    `);
    assert.match(second,/RESTART_GUARD_OK/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
