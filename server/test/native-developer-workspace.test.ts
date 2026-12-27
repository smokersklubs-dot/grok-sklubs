import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { workspaceIdentity, workspaceCanPrepare, workspaceBaseReceipt, WORKSPACE_SCRIPT } from "../src/competitor/native-workspace.js";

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

test("only an exact Git base receipt is accepted", () => {
  const sha = "a".repeat(40);
  assert.equal(workspaceBaseReceipt(sha + "\n"), sha);
  assert.equal(workspaceBaseReceipt("b".repeat(64)), "b".repeat(64));
  for (const bad of ["", "HEAD", sha + "\n" + sha, "created: " + sha, "../" + sha])
    assert.equal(workspaceBaseReceipt(bad), null);
});

test("real Git: three separate bot roots share only a base commit, not metadata or working changes", () => {
  const root=mkdtempSync(join(tmpdir(),"sklubot-three-workspaces-"));
  const git=(cwd:string,...args:string[])=>execFileSync("git",args,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  try {
    const source=join(root,"source");mkdirSync(source);
    git(source,"init","-b","main");git(source,"config","user.name","Test");git(source,"config","user.email","test@example.invalid");
    writeFileSync(join(source,"tracked.txt"),"base");git(source,"add","tracked.txt");git(source,"commit","-m","initial");
    const sha=git(source,"rev-parse","HEAD");
    const copies=["a","b","c"].map((id)=>{
      const bot=join(root,"bot-"+id);mkdirSync(bot);
      // A local seed copy per companion models the actual distinct library roots.
      const seed=join(bot,"source");git(bot,"clone","--no-local","--no-hardlinks",source,seed);
      const target=workspaceIdentity("mission-"+id), dst=join(bot,target.folder);
      const stdout=execFileSync("sh",["-c",WORKSPACE_SCRIPT,"sh",seed,dst,target.branch,"https://github.com/example/example.git"],{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
      assert.equal(workspaceBaseReceipt(stdout),sha);assert.equal(git(dst,"rev-parse","HEAD"),sha);
      assert.equal(git(dst,"branch","--show-current"),target.branch);
      assert.equal(existsSync(join(dst,".git","objects","info","alternates")),false);
      assert.equal(git(dst,"rev-parse","--absolute-git-dir"),join(dst,".git"));
      writeFileSync(join(dst,"tracked.txt"),"change-"+id);
      git(dst,"add","tracked.txt");git(dst,"-c","user.name=Test","-c","user.email=test@example.invalid","commit","-m","change-"+id);
      return {id,dst,seed,target,head:git(dst,"rev-parse","HEAD")};
    });
    assert.equal(new Set(copies.map(c=>c.head)).size,3);
    for (const c of copies){
      assert.equal(readFileSync(join(c.dst,"tracked.txt"),"utf8"),"change-"+c.id);
      assert.equal(readFileSync(join(c.seed,"tracked.txt"),"utf8"),"base");
      assert.equal(git(c.seed,"rev-parse","HEAD"),sha);
    }
    // Explicit cleanup of only the stopped synthetic workspace; the others continue.
    rmSync(copies[0].dst,{recursive:true});
    for (const c of copies.slice(1)) {
      assert.equal(git(c.dst,"rev-parse","HEAD"),c.head);
      writeFileSync(join(c.dst,"continued.txt"),"continued");
      git(c.dst,"add","continued.txt");git(c.dst,"-c","user.name=Test","-c","user.email=test@example.invalid","commit","-m","continue");
      assert.notEqual(git(c.dst,"rev-parse","HEAD"),c.head);
    }
    assert.equal(git(source,"rev-parse","HEAD"),sha);
    assert.equal(git(source,"branch","--show-current"),"main");
    assert.equal(git(source,"status","--porcelain"),"");
  } finally { rmSync(root,{recursive:true,force:true}); }
});
