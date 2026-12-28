/** FIN03 navigation: seven destinations, backed exclusively by native views.
 * Aliases preserve legacy notification links. No navigation starts a task or publishes anything.
 */
export const NATIVE_VIEWS = ["home","chat","tasks","today","surveillance","announcements","command","inbox","docs","workflow","knowledge","apps","agents","social","design","developer"] as const;
export type NativeView = (typeof NATIVE_VIEWS)[number];
export const CORE_DESTINATIONS = [
  {id:"home",view:"home",icon:"sun"},
  {id:"conversations",view:"chat",icon:"chat"},
  {id:"missions",view:"tasks",icon:"target"},
  {id:"creations",view:"docs",icon:"layers"},
  {id:"knowledge",view:"knowledge",icon:"brain"},
  {id:"agents",view:"agents",icon:"users"},
  {id:"apps",view:"apps",icon:"plug"},
] as const;
export type CoreDestination = (typeof CORE_DESTINATIONS)[number]["id"];
export function coreDestination(view: NativeView): CoreDestination | null {
  if(view==="today"||view==="inbox"||view==="surveillance"||view==="announcements"||view==="command") return "home";
  return CORE_DESTINATIONS.find(d=>d.view===view)?.id ?? null;
}
export function nativeViewFromAddress(raw:string|null):NativeView|null {
  if(!raw) return null;
  const key=raw.trim().toLowerCase();
  if((NATIVE_VIEWS as readonly string[]).includes(key))return key as NativeView;
  if(key==="workflows"||key==="automations"||key==="automatisations")return "workflow";
  if(key==="decisions")return "inbox";
  if(key==="documents")return "docs";
  return CORE_DESTINATIONS.find(d=>d.id===key)?.view ?? null;
}
const names:Record<string,readonly [string,string,string,string,string,string,string,string]>={
  fr:["Accueil","Conversations","Missions","Créations","Connaissances","Agents","Applications","Production"],
  en:["Home","Conversations","Missions","Creations","Knowledge","Agents","Applications","Production"],
  es:["Inicio","Conversaciones","Misiones","Creaciones","Conocimiento","Agentes","Aplicaciones","Producción"],
  de:["Startseite","Unterhaltungen","Missionen","Kreationen","Wissen","Agenten","Anwendungen","Produktion"],
  it:["Home","Conversazioni","Missioni","Creazioni","Conoscenze","Agenti","Applicazioni","Produzione"],
  pt:["Início","Conversas","Missões","Criações","Conhecimento","Agentes","Aplicações","Produção"],
  zh:["首页","对话","任务","创作","知识","智能体","应用","制作"],
  ja:["ホーム","会話","ミッション","制作物","ナレッジ","エージェント","アプリ","制作"],
  ar:["الرئيسية","المحادثات","المهام","الإبداعات","المعرفة","الوكلاء","التطبيقات","الإنتاج"],
  hi:["होम","बातचीत","मिशन","रचनाएँ","ज्ञान","एजेंट","ऐप","प्रोडक्शन"],
};
export function destinationLabel(locale:string,id:CoreDestination|"production"):string {
  const index=id==="production"?7:CORE_DESTINATIONS.findIndex(d=>d.id===id);
  return (names[locale]??names.en)[index]??id;
}

/** Consume only the recognized view parameter; preserve other query parameters and hash. */
export function consumeNativeView(raw:string|null,open:(view:NativeView)=>void):boolean {
  const view=nativeViewFromAddress(raw);
  if(!view)return false;
  open(view);
  const url=new URL(window.location.href); if (view !== "design") url.searchParams.delete("view");
  window.history.replaceState(null,"",url);
  return true;
}
