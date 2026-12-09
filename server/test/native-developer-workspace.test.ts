import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { workspaceIdentity, workspaceCanPrepare, WORKSPACE_SCRIPT } from "../src/competitor/native-workspace.js";

test("workspace identity is stable, distinct and cannot inject a path or ref", () => {
  const a = workspaceIdentity("../; unsafe");
  assert.match(a.folder, /^developer-workspaces\/[0-9a-f]{32}$/);
  assert.match(a.branch, /^sklubot\/task-[0-9a-f]{32}$/);
  assert.deepEqual(a, workspaceIdentity("../; unsafe"));
  assert.notDeepEqual(a, workspaceIdentity("another"));
});
test("only an unarmed waiting task with a bot and no PR can prepare", () => {
  const task = {state:"waiting", armed:0, botId:"bot"};
  const delivery = {phase:"idle",prNumber:null};
  assert.equal(workspaceCanPrepare(task,delivery),true);
  assert.equal(workspaceCanPrepare({...task,armed:1},delivery),false);
  assert.equal(workspaceCanPrepare({...task,state:"running"},delivery),false);
  assert.equal(workspaceCanPrepare({...task,botId:null},delivery),false);
  assert.equal(workspaceCanPrepare(task,{phase:"open",prNumber:1}),false);
  assert.equal(workspaceCanPrepare(task,{phase:"refused",prNumber:1}),false);
});
test("real Git: independent clone preserves source, skips dirty data and refuses overwrite", () => {
  const root=mkdtempSync(join(tmpdir(),"sklubot-dev-workspace-"));
  const src=join(root,"source"), dst=join(root,"developer-workspaces","first");
  const git=(cwd:string,...args:string[])=>execFileSync("git",args,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  try {
    mkdirSync(src);
    git(src,"init","-b","main");git(src,"config","user.name","Test");git(src,"config","user.email","test@example.invalid");
    writeFileSync(join(src,"tracked.txt"),"committed");git(src,"add","tracked.txt");git(src,"commit","-m","initial");
    const sha=git(src,"rev-parse","HEAD");
    writeFileSync(join(src,"tracked.txt"),"dirty");writeFileSync(join(src,"private.txt"),"untracked");
    const run=()=>execFileSync("sh",["-c",WORKSPACE_SCRIPT,"sh",src,dst,"sklubot/task-first","https://github.com/example/example.git"],{stdio:["ignore","pipe","pipe"]});
    run();
    assert.equal(git(dst,"rev-parse","HEAD"),sha);
    assert.equal(git(dst,"branch","--show-current"),"sklubot/task-first");
    assert.equal(git(src,"branch","--show-current"),"main");
    assert.equal(readFileSync(join(dst,"tracked.txt"),"utf8"),"committed");
    assert.equal(readFileSync(join(src,"tracked.txt"),"utf8"),"dirty");
    assert.equal(existsSync(join(dst,"private.txt")),false);
    assert.equal(git(dst,"remote","get-url","origin"),"https://github.com/example/example.git");
    assert.throws(run);
    assert.equal(readFileSync(join(dst,"tracked.txt"),"utf8"),"committed");
  } finally {rmSync(root,{recursive:true,force:true});}
});
