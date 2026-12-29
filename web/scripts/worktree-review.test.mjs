import { test } from "node:test";
import assert from "node:assert/strict";
import { readWorktreeReview, shortCommit } from "../src/lib/worktreeReview.ts";
const review = { baseSha:"1".repeat(40), headSha:"2".repeat(40), targetSha:"3".repeat(40), stat:"2 files", diff:"-old\n+new", truncated:false, untracked:["pending.txt"], untrackedTruncated:true };
test("branch review keeps exact public evidence and names, not undocumented file contents", () => {
  const out=readWorktreeReview({...review, fileContents:"private contents"});
  assert.deepEqual(out,review); assert.notEqual(out.untracked,review.untracked);
  assert.equal(shortCommit(out.baseSha),"1".repeat(12));
  assert.equal(out.untrackedTruncated,true);
});
test("legacy or invalid review cannot be rendered as an empty successful branch review", () => {
  for(const raw of [null,undefined,{}, {...review,baseSha:"HEAD"}, {...review,untracked:[{path:"x",body:"secret"}]}, {...review,untracked:Array(201).fill("file")}, {...review,diff:"x".repeat(192*1024+1)}, {...review,untracked:["bad\0name"]}]) assert.equal(readWorktreeReview(raw),null);
  assert.deepEqual(readWorktreeReview({...review, diff:"", untracked:[]}).untracked,[]);
});
