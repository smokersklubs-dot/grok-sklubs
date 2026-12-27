import assert from "node:assert/strict";
import {test} from "node:test";
import {searchTools} from "../src/llm/toolsearch.js";
import type {ToolSpec} from "../src/llm/types.js";
const spec=(name:string,description:string):ToolSpec=>({name,description,inputSchema:{type:"object",properties:{}}});
const available=[
 spec("tool_search","Find available tools."),spec("helper_start","Start a temporary helper in parallel."),spec("helper_list","List your helpers."),
 spec("task_start","Start a background task."),spec("task_list","List background tasks."),spec("bot_propose","Propose a new durable specialist."),spec("bot_create","Create a new bot."),spec("bot_message","Send a message to another bot on the team."),
 spec("memory_search","Search your notes."),spec("memory_save","Remember a fact."),spec("routine_create","Schedule a repeated routine."),spec("routine_list","List routines."),
 spec("search_web","Search the web."),spec("web_fetch","Download a web page."),spec("browser_open","Open a browser address."),spec("image_generate","Generate a picture."),spec("artifact_react_create","Create a React artifact."),spec("artifact_react_patch","Patch a React artifact."),spec("connector_request","Ask to connect an app."),
];
const names=(q:string,tools=available,limit=5)=>searchTools(tools,q,limit).map(t=>t.name);
test("French and Chinese requests distinguish temporary help, background work, durable teammate and existing team",()=>{
 for(const [a,b,n] of [
  ["lancer un renfort temporaire","启动临时助手","helper_start"],
  ["lancer une tâche en arrière-plan","启动后台任务","task_start"],
  ["proposer un nouveau compagnon permanent","提议创建新的长期伙伴","bot_propose"],
  ["déléguer à un compagnon existant","委派给现有伙伴","bot_message"],
  ["retrouver un souvenir","查找记忆","memory_search"],
  ["planifier une tâche récurrente","创建定时任务","routine_create"],
  ["ouvrir une page dans le navigateur","打开浏览器页面","browser_open"],
  ["chercher sur Internet","搜索互联网","search_web"],
  ["générer une image","生成图片","image_generate"],
  ["créer une interface React","创建 React 界面","artifact_react_create"],
  ["modifier un artefact React","修改 React 工件","artifact_react_patch"],
  ["connecter une application","连接应用程序","connector_request"],
 ]){assert.equal(names(a)[0],n,a);assert.equal(names(b)[0],n,b);}
});
test("discovery never invents or widens tools, and does not substitute other kinds of delegation",()=>{
 const limited=available.filter(t=>t.name!=="helper_start"&&t.name!=="bot_propose"&&t.name!=="image_generate");
 assert.deepEqual(names("lancer un renfort temporaire",limited),[]);
 assert.deepEqual(names("提议创建新的长期伙伴",limited),[]);
 assert.deepEqual(names("生成图片",limited),[]);
 assert.deepEqual(names("火星薯条"),[]);
 assert.deepEqual(names("tool_search"),[]);
 assert.deepEqual(names("helper_start, bot_message",available),["helper_start","bot_message"]);
 assert.equal(names("ouvrir une page dans le navigateur",available,1).length,1);
 assert.equal(names("search web")[0],"search_web");
});
