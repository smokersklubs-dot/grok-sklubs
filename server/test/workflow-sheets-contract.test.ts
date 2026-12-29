import test from "node:test";
import assert from "node:assert/strict";
import {sheetArgs,executeSheetAppend,appendSchema} from "../src/workflow-sheets-contract.js";
import {appOf} from "../src/native/vendors.js";
import { capabilityProjection } from "../src/universal-capabilities.js";
import {parseConnectorWriteOp,pinnedConnectorWrite} from "../src/workflow-native-write-contract.js";
const a={spreadsheet_id:"fake-spreadsheet",range:"Test!A1:C100",values:[["hello","=1+1"],["bonjour","text"]]};
const response={spreadsheetId:a.spreadsheet_id,updates:{updatedRange:"Test!A2:B3",updatedColumns:2,updatedRows:2,updatedCells:4,updatedData:{values:a.values}}};
test("read-only scope by default; enabling write requires both flags",()=>{
 delete process.env.WORKFLOW_NATIVE_WRITE_ENABLED; delete process.env.WORKFLOW_SHEETS_APPEND_ENABLED;
 assert.deepEqual(appOf("gsheets")?.scopes,["https://www.googleapis.com/auth/spreadsheets.readonly","openid","email"]);
 process.env.WORKFLOW_NATIVE_WRITE_ENABLED="1";
 assert.ok(appOf("gsheets")?.scopes[0]?.endsWith(".readonly"));
 process.env.WORKFLOW_SHEETS_APPEND_ENABLED="1";
 assert.equal(appOf("gsheets")?.scopes[0],"https://www.googleapis.com/auth/spreadsheets");
 delete process.env.WORKFLOW_NATIVE_WRITE_ENABLED; delete process.env.WORKFLOW_SHEETS_APPEND_ENABLED;
});
test("strict rectangular bounds and strings; reject nulls, formula parameter, ranges without sheet, arbitrary id",()=>{
 assert.deepEqual(sheetArgs(a,true),a);
 assert.equal(sheetArgs({spreadsheet_id:a.spreadsheet_id,range:"'My Sheet'!A1"},false).range,"'My Sheet'!A1");
 for(const input of [{...a,values:[[null]]},{...a,values:[[1]]},{...a,values:[["x"],["x","y"]]},{...a,values:[[""]]},{...a,valueInputOption:"USER_ENTERED"},{...a,range:"A:A"},{...a,range:"Test!A1:C10000"},{...a,spreadsheet_id:"https://evil.example/x"}])assert.throws(()=>sheetArgs(input,true));
});
test("append success requires exact provider echoed values, matching workbook, sheet and counts",async()=>{
 let count=0;
 const single={...a,values:[["hello"]]};
 const singleResult=await executeSheetAppend(single,async()=>({spreadsheetId:a.spreadsheet_id,updates:{updatedRange:"Test!A2",updatedRows:1,updatedColumns:1,updatedCells:1,updatedData:{values:single.values}}}));assert.equal(singleResult.updatedCells,1);
 assert.deepEqual(await executeSheetAppend(a,async()=>{count++;return response;}),{spreadsheetId:a.spreadsheet_id,updatedRange:"Test!A2:B3",updatedRows:2,updatedCells:4,verified:true});assert.equal(count,1);
 for(const wrong of [{...response,spreadsheetId:"other"},{...response,updates:{...response.updates,updatedRange:"Other!A2:B3"}},{...response,updates:{...response.updates,updatedCells:3}},{...response,updates:{...response.updates,updatedData:{values:[["different"]]}}},null])await assert.rejects(executeSheetAppend(a,async()=>wrong));
});
test("native capability contract pins exact Sheets arguments; no cross-provider switch",()=>{
 const source={adapter:"native" as const,connectionId:"acc",connectionName:"Fixture",connectionState:"configured",operation:"sheet_append",effect:"write-declared" as const,schema:appendSchema};
 const cap=capabilityProjection([source])[0]!,scope={ownerId:"u",draftId:"d",revision:1,runId:"r",nodeId:"n",botId:"b",generation:1};
 const op=parseConnectorWriteOp({kind:"connector_write",bot_id:"b",capability_id:cap.id,schema_hash:cap.schemaHash,input:a});
 const identity={accountId:"acc",app:"gsheets",identity:"fixture@example.invalid",credentialFingerprint:"a".repeat(64)};
 assert.equal(pinnedConnectorWrite([source],scope,op,identity,a).operation,"sheet_append");
 assert.throws(()=>pinnedConnectorWrite([source],scope,op,{...identity,app:"gmail"},a));
 assert.throws(()=>pinnedConnectorWrite([source],scope,op,{...identity,accountId:"foreign"},a));
});
