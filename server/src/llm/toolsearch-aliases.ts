/** Explicit intent phrases for the existing tool catalog. Aliases identify names only; permissions and execution are
 * exclusively decided by the current turn. Keep long, concrete phrases rather than ambiguous words like "agent". */
const aliases:Readonly<Record<string,readonly string[]>>={
 helper_start:["lancer un renfort temporaire","démarrer un assistant temporaire","créer un assistant temporaire","sous-agent temporaire","启动临时助手","创建临时助手","启动临时子代理"],
 helper_list:["lister les assistants temporaires","voir les renforts temporaires","查看临时助手","列出临时助手"],
 helper_stop:["arrêter un assistant temporaire","停止临时助手"],
 task_start:["lancer une tâche en arrière-plan","démarrer une tâche en arrière-plan","travail en arrière-plan","启动后台任务","创建后台任务","后台运行任务"],
 task_list:["lister les tâches en arrière-plan","voir les tâches en arrière-plan","查看后台任务","列出后台任务"],
 task_stop:["arrêter une tâche en arrière-plan","停止后台任务"],
 bot_propose:["proposer un nouveau compagnon permanent","créer un compagnon permanent","créer un agent permanent","recruter un nouveau compagnon","提议创建新的长期伙伴","创建长期伙伴","提议新增常驻助手"],
 bot_message:["déléguer à un compagnon existant","déléguer à un agent existant","envoyer un message à un compagnon","委派给现有伙伴","委派给现有助手","给已有助手发消息"],
 routine_create:["planifier une tâche récurrente","programmer une tâche récurrente","créer une routine automatique","创建定时任务","创建周期任务"],
 routine_list:["lister les tâches récurrentes","voir les routines programmées","查看定时任务","列出定时任务"],
 memory_search:["retrouver un souvenir","chercher dans la mémoire","rechercher dans les souvenirs","查找记忆","搜索记忆"],
 memory_save:["mémoriser une préférence","enregistrer un souvenir","记住偏好","保存记忆"],
 search_web:["chercher sur Internet","rechercher sur le web","recherche sur Internet","搜索互联网","网页搜索"],
 web_fetch:["lire une page web","récupérer le texte d'une page web","读取网页","提取网页正文"],
 browser_open:["ouvrir une page dans le navigateur","ouvrir une adresse web dans le navigateur","打开浏览器页面","打开网页浏览器"],
 screen_click:["cliquer sur un bouton à l'écran","点击屏幕按钮"],
 file_save:["enregistrer un fichier texte","保存文本文件"],
 file_send:["partager un fichier dans le chat","envoyer un fichier à l'utilisateur","在聊天中发送文件"],
 image_generate:["générer une image","créer une image","生成图片","创建图片"],
 image_edit:["retoucher une image","modifier une image","编辑图片","修改图片"],
 artifact_create:["créer un artefact interactif","créer une page HTML","创建交互式工件","创建 HTML 页面"],
 artifact_react_create:["créer une interface React","créer un artefact React","创建 React 界面","创建 React 工件"],
 artifact_react_patch:["modifier un artefact React","retoucher une interface React","修改 React 工件","修改 React 界面"],
 connector_request:["connecter une application","demander une connexion à une application","连接应用程序","请求连接应用"],
};
const fold=(s:string)=>s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const phrases=Object.entries(aliases).flatMap(([name,list])=>list.map(p=>({name,phrase:fold(p)}))).sort((a,b)=>b.phrase.length-a.phrase.length);
/** Match full phrase words for Latin languages; CJK text typically has no inter-word spaces. */
export function aliasToolNames(query:string):Set<string>{
 const q=fold(query); const found=new Set<string>();
 for(const {name,phrase} of phrases){
  if(/\p{Script=Han}/u.test(phrase) ? q.includes(phrase) : (` ${q} `).includes(` ${phrase} `))found.add(name);
 }
 return found;
}
