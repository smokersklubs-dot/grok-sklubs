import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workspaceIdentity, WORKSPACE_SCRIPT } from "../src/competitor/native-workspace.js";
import { WORKSPACE_REVIEW_SCRIPT, parseWorkspaceReview, REVIEW_LIMIT } from "../src/competitor/native-workspace-review.js";

test("same-base comparison of three actual independent clones: committed changes only, no checkout or test execution",()=>{
  const root=mkdtempSync(join(tmpdir(),"ollobu-review-"));
  const git=(cwd:string,...args:string[])=>execFileSync("git",args,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  try{
    const src=join(root,"source");mkdirSync(src);
    git(src,"init","-b","main");git(src,"config","user.name","Test");git(src,"config","user.email","test@example.invalid");
    writeFileSync(join(src,"app.txt"),"base\n");git(src,"add",".");git(src,"commit","-m","base");
    const base=git(src,"rev-parse","HEAD");
    const results=["one","two","three"].map((id)=>{
      const bot=join(root,id);mkdirSync(bot);
      const target=workspaceIdentity(id), dst=join(bot,target.folder);
      execFileSync("sh",["-c",WORKSPACE_SCRIPT,"sh",src,dst,target.branch,"https://github.com/example/example.git"],{stdio:["ignore","pipe","pipe"]});
      const run=(expected=target.branch,baseCommit=base)=>execFileSync("sh",["-c",WORKSPACE_REVIEW_SCRIPT,"sh",dst,baseCommit,expected],{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
      const expected={baseCommit:base,branch:target.branch};
      const blank=parseWorkspaceReview(run(),expected,1)!;
      assert.equal(blank.diff,"");assert.equal(blank.commits,0);assert.equal(blank.tests,"not_run");
      writeFileSync(join(dst,"app.txt"),"committed-"+id+"\n");
      git(dst,"add",".");git(dst,"-c","user.name=Test","-c","user.email=test@example.invalid","commit","-m",id);
      writeFileSync(join(dst,"app.txt"),"uncommitted-"+id);
      writeFileSync(join(dst,"private.txt"),"not-in-diff");
      const head=git(dst,"rev-parse","HEAD"),before=git(dst,"status","--porcelain");
      const result=parseWorkspaceReview(run(),expected,42)!;
      assert.equal(result.baseCommit,base);assert.equal(result.headCommit,head);assert.equal(result.commits,1);
      assert.equal(result.branch,target.branch);assert.equal(result.dirty,true);assert.equal(result.tests,"not_run");
      assert.match(result.diff,new RegExp("\\+committed-"+id));assert.doesNotMatch(result.diff,/uncommitted-|not-in-diff|private.txt/);
      assert.equal(git(dst,"rev-parse","HEAD"),head);assert.equal(git(dst,"status","--porcelain"),before);
      assert.equal(readFileSync(join(dst,"app.txt"),"utf8"),"uncommitted-"+id);
      assert.throws(()=>run("main"));assert.throws(()=>run(target.branch,"a".repeat(40)));
      return result;
    });
    assert.equal(new Set(results.map(r=>r.baseCommit)).size,1);assert.equal(new Set(results.map(r=>r.headCommit)).size,3);
    assert.equal(git(src,"rev-parse","HEAD"),base);assert.equal(git(src,"status","--porcelain"),"");
  }finally{rmSync(root,{recursive:true,force:true});}
});
test("reject truncated, wrong-base and malformed subprocess output instead of treating them as proof",()=>{
  const base="a".repeat(40),head="b".repeat(40),branch="sklubot/task-test",expected={baseCommit:base,branch};
  const valid=["ollobu-workspace-review-v1",base,head,branch,"1","0","diff --git a/a b/a",""].join("\n");
  assert.equal(parseWorkspaceReview(valid,expected,1)?.headCommit,head);
  for(const bad of [valid.slice(10),valid.replace(base,"c".repeat(40)),valid.replace(branch,"main"),valid.replace("\n1\n","\n0\n"),valid+"x".repeat(REVIEW_LIMIT)])
    assert.equal(parseWorkspaceReview(bad,expected,1),null);
});
