import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { subscriptionAccountUsage } from "../src/migrations/051-subscription-account-usage.js";
import { accountUsage, crossedQuotaThreshold, claudeAccountIdentity, lastBotAccountUsage, matchingAccount, observeAccount, personalAccountIdentity } from "../src/subscriptionaccounts.js";

const secret = "fixture-secret-not-a-real-key";
const identity = (owner = "u", email = "a@example.test", orgId = "00000000-0000-4000-8000-000000000001") =>
  claudeAccountIdentity(owner,secret,{loggedIn:true,authMethod:"claude.ai",apiProvider:"firstParty",email,orgId,subscriptionType:"max"})!;
const observation = (at:number,fiveHour:number|null=.25) => ({engine:"claude-code" as const, fiveHour, sevenDay:null,resetsAt:null,at});
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id)); INSERT INTO users VALUES ('u'),('v'); INSERT INTO bots VALUES ('a','u'),('b','u'),('c','u'),('x','v'); CREATE TABLE subscription_usage(user_id TEXT, engine TEXT, five_hour REAL); INSERT INTO subscription_usage VALUES ('u','claude-code',0.99)");
  subscriptionAccountUsage(db);
  return db;
}
test("Claude identity requires first-party subscription account AND org; owner scopes keys", () => {
  const a = identity();
  assert.ok(a.accountId && a.plan === "max");
  assert.notEqual(a.accountId,identity("u","b@example.test").accountId);
  assert.notEqual(a.accountId,identity("v").accountId);
  assert.notEqual(a.accountId,identity("u","a@example.test","00000000-0000-4000-8000-000000000002").accountId);
  assert.equal(claudeAccountIdentity("u",secret,{loggedIn:true,authMethod:"claude.ai",email:"a@example.test"}),null);
  assert.equal(matchingAccount(a,identity("u","b@example.test")),null);
  assert.equal(matchingAccount(a,null),null);
  assert.equal(matchingAccount(a,a)?.accountId,a.accountId);
});
test("migration preserves legacy and two accounts; shared bots read one newest snapshot", () => {
  const db = fixture();
  try {
    const a=identity(), b=identity("u","b@example.test");
    observeAccount(db,"u","a",observation(100,.3),a);
    observeAccount(db,"u","b",observation(200,.6),a);
    observeAccount(db,"u","c",observation(300,.8),b);
    observeAccount(db,"u","a",observation(150,.1),a);
    assert.equal(accountUsage(db,"u").length,2);
    assert.equal(lastBotAccountUsage(db,"u","a","claude-code")?.fiveHour,.6);
    assert.equal(lastBotAccountUsage(db,"u","c","claude-code")?.fiveHour,.8);
    assert.equal(db.prepare("SELECT five_hour FROM subscription_usage").get()?.five_hour,.99);
    observeAccount(db,"u","a",observation(400),null);
    assert.equal(lastBotAccountUsage(db,"u","a","claude-code"),null);
    assert.equal(lastBotAccountUsage(db,"u","b","claude-code")?.fiveHour,.6);
    observeAccount(db,"v","a",observation(500),identity("v"));
    assert.deepEqual(accountUsage(db,"v"),[]);
    assert.equal(lastBotAccountUsage(db,"v","a","claude-code"),null);
    assert.equal(accountUsage(db,"u").length,2);
  } finally { db.close(); }
});
test("invalid observations remain unknown; personal account records no fabricated quota", () => {
  const db = fixture();
  try {
    observeAccount(db,"u","a",observation(100,NaN),identity());
    assert.equal(lastBotAccountUsage(db,"u","a","claude-code")?.fiveHour,null);
    observeAccount(db,"u","a",observation(-1,.9),identity());
    assert.equal(lastBotAccountUsage(db,"u","a","claude-code")?.at,100);
    const p = personalAccountIdentity("u",secret,"verified-subject")!;
    observeAccount(db,"u","a",{engine:"codex",fiveHour:null,sevenDay:null,resetsAt:null,at:200},p);
    const r=lastBotAccountUsage(db,"u","a","codex");
    assert.equal(r?.accountId,p.accountId);
    assert.equal(r?.plan,null);
    assert.equal(r?.fiveHour,null);
    assert.equal(r?.sevenDay,null);
    assert.notEqual(p.accountId,personalAccountIdentity("v",secret,"verified-subject")?.accountId);
  } finally { db.close(); }
});

test("quota warnings cross 70, 90 and 100 once per rising snapshot, shared across bots",()=>{
  const db=fixture();
  try{
    const a=identity();
    assert.deepEqual(observeAccount(db,"u","a",observation(100,.65),a),[]);
    assert.deepEqual(observeAccount(db,"u","b",observation(200,.70),a),[{window:"fiveHour",threshold:70}]);
    assert.deepEqual(observeAccount(db,"u","a",observation(201,.75),a),[]);
    assert.deepEqual(observeAccount(db,"u","a",observation(199,1),a),[]);
    assert.deepEqual(observeAccount(db,"u","b",observation(300,.91),a),[{window:"fiveHour",threshold:90}]);
    assert.deepEqual(observeAccount(db,"u","a",observation(400,1),a),[{window:"fiveHour",threshold:100}]);
    assert.deepEqual(observeAccount(db,"u","b",observation(500,1),a),[]);
    assert.deepEqual(observeAccount(db,"u","c",observation(600,.95),null),[]);
    assert.equal(crossedQuotaThreshold(.95,null),null);
    assert.equal(crossedQuotaThreshold(.1,1.1),100);
  }finally{db.close();}
});
