import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localGpuConfig, localGpuRef, gpuListsModel, localGpuTurnAllowed, LOCAL_GPU_MODELS } from "../../server/src/local-gpu-policy.ts";
import { wan2gpEngineChoice, selectWan2gpModel, buildWan2gpSettings, DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL } from "../../server/src/wan2gp.ts";
const env = { OLLOBU_GPU_ENABLED: "1", OLLOBU_GPU_ISOLATED_LAB: "1", OLLOBU_GPU_TOKEN: "a".repeat(32), OLLOBU_GPU_MODEL: "minicpm5-15b" };
test("disabled by default", () => assert.equal(localGpuConfig({}), null));
test("only fixed loopback", () => assert.equal(localGpuConfig({...env, OLLOBU_GPU_URL:"https://example.com"}).base, "http://127.0.0.1:18081/v1"));
test("reject weak token", () => assert.equal(localGpuConfig({...env, OLLOBU_GPU_TOKEN:"x"}), null));
test("reject invalid port", () => {for(const p of ["0","65536","80","18081/x"]) assert.equal(localGpuConfig({...env,OLLOBU_GPU_PORT:p}),null);});
test("reject unknown model", () => assert.equal(localGpuConfig({...env,OLLOBU_GPU_MODEL:"paid-model"}),null));
test("unqualified models excluded even with former license flag", () => {for (const model of ["mistral-5-nano","gpt-oss-120b","matilda-quokka"]) assert.equal(localGpuConfig({...env,OLLOBU_GPU_MODEL:model,OLLOBU_GPU_MISTRAL_LAB_LICENSE:"1"}),null);});
test("isolated lab explicit opt-in", () => assert.equal(localGpuConfig({...env,OLLOBU_GPU_ISOLATED_LAB:"0"}),null));
test("exact candidate manifest parity", () => {
  const manifest=JSON.parse(readFileSync(new URL("./ollobu-kaggle-models.json",import.meta.url),"utf8"));
  assert.deepEqual([...LOCAL_GPU_MODELS].sort(),Object.keys(manifest.text_models).sort());
  for (const model of LOCAL_GPU_MODELS) assert.equal(localGpuConfig({...env,OLLOBU_GPU_MODEL:model}).model,model);
});
const direct={userId:"owner",tools:[],messages:[{content:[{type:"text"}]}]};
test("text-only owner", () => assert.equal(localGpuTurnAllowed(direct,"owner"),true));
test("missing and different owner fail closed", () => {
  assert.equal(localGpuTurnAllowed({...direct,userId:undefined},"owner"),false);
  assert.equal(localGpuTurnAllowed({...direct,userId:"other"},"owner"),false);
  assert.equal(localGpuTurnAllowed(direct,null),false);
});
test("no tools/web/vision or tool history", () => {
  assert.equal(localGpuTurnAllowed({...direct,tools:[{}]},"owner"),false);
  assert.equal(localGpuTurnAllowed({...direct,webSearch:true},"owner"),false);
  for (const type of ["image","tool_use","tool_result","opaque"]) assert.equal(localGpuTurnAllowed({...direct,messages:[{content:[{type}]}]},"owner"),false);
});
test("exact model discovery", () => {assert.ok(gpuListsModel({data:[{id:"minicpm5-15b"}]},"minicpm5-15b"));assert.equal(gpuListsModel({data:[{id:"minicpm5-15b-other"}]},"minicpm5-15b"),false);assert.equal(gpuListsModel({}, "minicpm5-15b"),false);});
test("recognize explicit GPU ref even for invalid model", () => {assert.ok(localGpuRef("ollobu-gpu:bad"));assert.equal(localGpuRef("provider:ollobu-gpu"),false);});
test("explicit media cannot select paid engine", () => { for(const m of ["wan2gp:z-image-turbo","invalid",42]) assert.equal(wan2gpEngineChoice("paid",m),"free_gpu");assert.equal(wan2gpEngineChoice("paid",undefined),"paid");});
test("exact media identifiers", () => {assert.equal(selectWan2gpModel("image","wan2gp:z-image-turbo").modelType,"z_image"); assert.equal(selectWan2gpModel("video","wan2gp:ltx-video").modelType,"ltx2_22B_distilled");});
test("reject wrong or unknown models", () => {assert.equal(selectWan2gpModel("image","invalid"),null); assert.equal(selectWan2gpModel("image","wan2gp:ltx-video"),null);assert.equal(selectWan2gpModel("video","wan2gp:ltx-video",true),null);});
test("unchanged defaults", () => {assert.equal(selectWan2gpModel("image",undefined).id,DEFAULT_IMAGE_MODEL);assert.equal(selectWan2gpModel("video",undefined).id,DEFAULT_VIDEO_MODEL);assert.ok(selectWan2gpModel("video",undefined,true).needsImage);});
test("settings preserve explicit models", () => {const model=selectWan2gpModel("image","wan2gp:z-image-turbo");assert.deepEqual(buildWan2gpSettings(model,{prompt:"test",seed:0,steps:8}),{model_type:"z_image",prompt:"test",resolution:model.resolutions[model.aspectRatios[0]],num_inference_steps:8,seed:0});});
test("restricted FLUX disabled by default", () => {if(process.env.OLLOBU_GPU_FLUX_LAB_LICENSE !== "1") assert.equal(selectWan2gpModel("image","wan2gp:flux3-klein-base"),null);});

import { normalizeLabJson } from "../../server/src/local-gpu-json.ts";
test("Qwen captured JSON fenced output becomes strict JSON", () => {
  const captured = "```json\n{\n  \"status\": \"ok\",\n  \"count\": 3\n}\n```";
  assert.equal(normalizeLabJson(captured), '{"status":"ok","count":3}');
  assert.equal(normalizeLabJson('{"status":"ok","count":3}'), '{"status":"ok","count":3}');
});
test("JSON rejects prose, arrays, truncation and multiple objects", () => {
  for (const raw of ["Prefix {\"count\":3}", '{"count":3} suffix', "[]", "null", "3", '{"count":', '{}{}', '```json\n{}\n``` extra']) assert.equal(normalizeLabJson(raw),null);
});
