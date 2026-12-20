import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildDeveloperBrief, developerBriefLabels, hasDeveloperDraft } from "../src/lib/devQualification.ts";

test("Developer Studio: qualification brief is localized and asks for before/after evidence and no publication", () => {
  const fr=buildDeveloperBrief("fr-FR"), en=buildDeveloperBrief("en");
  assert.match(fr, /avant modification/);
  assert.match(fr, /Relance le même test/);
  assert.match(fr, /ne déploie rien sans accord/);
  assert.match(en, /starting commit/);
  assert.match(en, /before editing/);
  assert.match(en, /checks not run/);
  assert.equal(developerBriefLabels("zh-CN")[0], "准备修复");
  assert.equal(developerBriefLabels("unknown")[0], "Prepare a fix");
});

test("Developer Studio: protects drafts and creates only an editable draft after selection", () => {
  assert.equal(hasDeveloperDraft(undefined),false);
  assert.equal(hasDeveloperDraft("  "),false);
  assert.equal(hasDeveloperDraft("my unsent text"),true);
  const studio=readFileSync(new URL("../src/components/DeveloperStudio.tsx",import.meta.url),"utf8");
  const body=studio.slice(studio.indexOf(" const prepareBrief="),studio.indexOf(" const action="));
  assert.match(body,/before\.selectBot\(id\)/);
  assert.match(body,/after\.selectedId!==id/);
  assert.match(body,/studioTarget\(after\.bots,id,account,after\.user/);
  assert.match(body,/hasDeveloperDraft\(after\.drafts\[id\]\)/);
  assert.match(body,/after\.setDraft\(id,buildDeveloperBrief\(after\.locale\)\)/);
  assert.doesNotMatch(body,/submit|sendMessage|api\(/);
});

test("Developer Studio: interaction keeps non-empty drafts and rejects a session change", () => {
  const studio=readFileSync(new URL("../src/components/DeveloperStudio.tsx",import.meta.url),"utf8");
  const actual=studio.slice(studio.indexOf(" const prepareBrief="),studio.indexOf(" const action="));
  const owner="owner-a",bot={id:"agent-a",kind:"agent"};
  const studioTarget=(bots,id,expected,current)=>current===expected?bots[id]:null;
  const invoke=(initialDraft,change)=>{
    const calls=[];
    const state={bots:{[bot.id]:bot},selectedId:null,user:{id:owner},locale:"fr",drafts:{[bot.id]:initialDraft},
      selectBot(id){calls.push("open");state.selectedId=id;change?.(state);},
      setDraft(id,value){calls.push("draft");state.drafts[id]=value;},
      focusComposer(){calls.push("focus");}};
    const withBot=fn=>fn(bot.id),store={getState:()=>state};
    new Function("withBot","useStore","studioTarget","account","buildDeveloperBrief","hasDeveloperDraft",actual+"\nprepareBrief();")(withBot,store,studioTarget,owner,buildDeveloperBrief,hasDeveloperDraft);
    return {calls,draft:state.drafts[bot.id]};
  };
  assert.deepEqual(invoke("unfinished").calls,[]);
  assert.deepEqual(invoke("",s=>{s.user={id:"other"};}).calls,["open"]);
  assert.deepEqual(invoke("",s=>{s.selectedId="other";}).calls,["open"]);
  assert.deepEqual(invoke("",s=>{s.drafts[bot.id]="edited meanwhile";}).calls,["open"]);
  assert.deepEqual(invoke("").calls,["open","draft","focus"]);
});
