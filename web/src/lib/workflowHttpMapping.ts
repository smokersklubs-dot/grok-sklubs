import type { UpstreamFields } from "../components/WorkflowDataEditor";
import { stableWorkflowPointer, stableWorkflowReference, staticWorkflowHttpsAddress, WORKFLOW_WHOLE_REF } from "../../../server/src/workflow-reference.ts";
const FORBIDDEN = new Set(["__proto__", "prototype", "constructor"]);
const own = (o:object,k:string) => Object.prototype.hasOwnProperty.call(o,k);

export type ObservedHttpField = { nodeId:string; label:string; path:string; type:string; sample:string; reference:string };
/** Only observed, complete fields from the caller's revision-scoped upstream; a reference must identify one producer unambiguously. */
export function observedHttpFields(upstream:UpstreamFields):ObservedHttpField[] {
  const seen=new Set<string>();
  return upstream.flatMap(u=>{
    const label=u.label.trim();
    if(u.partial||!u.nodeId||!label||label.length>120)return [];
    return u.fields.flatMap(f=>{
      const path=f.path;
      if(!["texte","nombre","liste","objet","oui/non","vide"].includes(f.type))return [];
      if(typeof path!=="string"||!u.nodeId)return [];
      const reference=stableWorkflowReference(u.nodeId,path);
      if(!reference)return [];
      if(seen.has(reference))return [];
      seen.add(reference);
      return [{nodeId:u.nodeId,label,path,type:f.type,sample:String(f.sample??"").slice(0,120),reference}];
    });
  });
}
/** A visual query mapping never controls the request's scheme, authority, userinfo, port or fragment. */
export const staticHttpsAddress=staticWorkflowHttpsAddress;
const referenceOk=(value:string)=>{const match=WORKFLOW_WHOLE_REF.exec(value);return !!match&&!!stableWorkflowPointer(match[1]!);};
export function mapHttpQuery(url:string,key:string,reference:string):string {
  const current=url.trim(),name=key.trim();
  if(!staticHttpsAddress(current)||!referenceOk(reference)||!(/^[A-Za-z0-9_.-]{1,80}$/u.test(name))||FORBIDDEN.has(name))throw Error("mapping");
  // A delimiter inside a legacy template must never be treated as a literal query separator.
  if([...current.matchAll(/\{\{[^{}]*\}\}/gu)].some(m=>/[?&]/u.test(m[0])))throw Error("mapping");
  const existing=current.includes("?")?current.slice(current.indexOf("?")+1):"";
  if(existing.split("&").some(pair=>{
    const raw=pair.split("=",1)[0];
    if(/[{}]/u.test(raw)) return true;
    try{return decodeURIComponent(raw.replace(/\+/g," "))===name;}catch{return true;}
  }))throw Error("mapping");
  const next=current+(current.includes("?")?(current.endsWith("?")||current.endsWith("&")?"":"&"):"?")+name+"="+reference;
  if(next.length>2000)throw Error("mapping");
  return next;
}
/** Whole-value JSON references are resolved by already-existing fillJson, preserving number/boolean/list/object at runtime. */
export function mapHttpJson(json:string,key:string,reference:string):string {
  const name=key.trim();
  if(!name||name.length>120||/[\u0000-\u001f\u007f]/u.test(name)||FORBIDDEN.has(name)||!referenceOk(reference))throw Error("mapping");
  const value:unknown=JSON.parse(json);
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>FORBIDDEN.has(k))||own(value,name))throw Error("mapping");
  Object.defineProperty(value,name,{value:reference,writable:true,enumerable:true,configurable:true});
  const result=JSON.stringify(value,null,2);if(result.length>32000)throw Error("mapping");return result;
}
const TEXT={
 fr:{title:"Relier un résultat à cette action",empty:"Teste d’abord les blocs précédents pour choisir un champ réellement observé.",hint:"Le test affiche un exemple, jamais une valeur forcée. À l’exécution, un champ mappé absent bloque cette action.",unavailable:"Le mapping de champs est disponible pour l’exécution directe.",source:"Champ du bloc précédent",target:"Destination",query:"Paramètre de l’adresse HTTPS",json:"Champ du corps JSON (type conservé)",name:"Nom du paramètre ou de la clé",add:"Insérer la référence",sample:"Exemple observé",error:"Choisis un champ encore valide, une adresse HTTPS fixe et une clé inutilisée. Le corps JSON doit être un objet et la méthode doit accepter un corps."},
 en:{title:"Map a result to this action",empty:"Test the previous blocks first to choose an observed field.",hint:"The test shows a sample, not a forced value. A missing mapped field blocks this action at runtime.",unavailable:"Field mapping is available for direct workflows.",source:"Field from previous block",target:"Destination",query:"HTTPS query parameter",json:"JSON body field (keeps type)",name:"Parameter or key name",add:"Insert reference",sample:"Observed sample",error:"Choose a current field, a fixed HTTPS address and an unused key. The JSON body must be an object and the method must accept a body."},
 de:{title:"Ergebnis dieser Aktion zuordnen",empty:"Teste zuerst die vorherigen Blöcke, um ein beobachtetes Feld zu wählen.",hint:"Der Test zeigt ein Beispiel, keinen festen Wert. Ein fehlendes zugeordnetes Feld stoppt diese Aktion.",unavailable:"Feldzuordnung ist für direkte Workflows verfügbar.",source:"Feld aus vorherigem Block",target:"Ziel",query:"HTTPS-Abfrageparameter",json:"JSON-Feld (Typ bleibt erhalten)",name:"Parameter- oder Schlüsselname",add:"Referenz einfügen",sample:"Beobachtetes Beispiel",error:"Wähle ein aktuelles Feld, eine feste HTTPS-Adresse und einen unbenutzten Schlüssel. JSON muss ein Objekt sein; die Methode muss einen Anfragekörper erlauben."},
 es:{title:"Asignar un resultado a esta acción",empty:"Prueba primero los bloques anteriores para elegir un campo observado.",hint:"La prueba muestra un ejemplo, no un valor fijo. Un campo asignado ausente bloquea esta acción.",unavailable:"La asignación de campos está disponible para flujos directos.",source:"Campo del bloque anterior",target:"Destino",query:"Parámetro de consulta HTTPS",json:"Campo JSON (conserva el tipo)",name:"Nombre del parámetro o clave",add:"Insertar referencia",sample:"Ejemplo observado",error:"Elige un campo actual, una dirección HTTPS fija y una clave sin usar. El cuerpo JSON debe ser un objeto y el método debe admitirlo."},
 it:{title:"Collega un risultato a questa azione",empty:"Testa prima i blocchi precedenti per scegliere un campo osservato.",hint:"Il test mostra un esempio, non un valore fisso. Un campo mappato mancante blocca questa azione.",unavailable:"La mappatura dei campi è disponibile per i flussi diretti.",source:"Campo del blocco precedente",target:"Destinazione",query:"Parametro HTTPS",json:"Campo JSON (conserva il tipo)",name:"Nome del parametro o chiave",add:"Inserisci riferimento",sample:"Esempio osservato",error:"Scegli un campo attuale, un indirizzo HTTPS fisso e una chiave non usata. Il corpo JSON deve essere un oggetto e il metodo deve accettarlo."},
 pt:{title:"Mapear um resultado para esta ação",empty:"Teste primeiro os blocos anteriores para escolher um campo observado.",hint:"O teste mostra um exemplo, não um valor fixo. Um campo mapeado ausente bloqueia esta ação.",unavailable:"O mapeamento de campos está disponível para fluxos diretos.",source:"Campo do bloco anterior",target:"Destino",query:"Parâmetro HTTPS",json:"Campo JSON (preserva o tipo)",name:"Nome do parâmetro ou chave",add:"Inserir referência",sample:"Exemplo observado",error:"Escolha um campo atual, um endereço HTTPS fixo e uma chave não usada. O corpo JSON deve ser um objeto e o método deve aceitá-lo."},
 zh:{title:"将结果映射到此操作",empty:"先测试上游模块，再选择已观察到的字段。",hint:"测试显示的是样本，不是固定值。运行时缺少映射字段会阻止此操作。",unavailable:"字段映射适用于直接执行的工作流。",source:"上游模块字段",target:"目标",query:"HTTPS 查询参数",json:"JSON 正文字段（保留类型）",name:"参数名或键名",add:"插入引用",sample:"已观察的样本",error:"请选择仍有效的字段、固定 HTTPS 地址和未使用的键。JSON 正文须为对象，且方法须支持正文。"},
 ja:{title:"結果をこのアクションに対応付ける",empty:"前のブロックをテストして、観測された項目を選択してください。",hint:"テストは例を表示し、値を固定しません。実行時にマッピング項目がなければアクションは停止します。",unavailable:"項目マッピングは直接実行ワークフローに対応しています。",source:"前のブロックの項目",target:"送信先",query:"HTTPS クエリパラメーター",json:"JSON 項目（型を保持）",name:"パラメーター名またはキー",add:"参照を挿入",sample:"観測された例",error:"有効な項目、固定 HTTPS アドレス、未使用のキーを選んでください。JSON はオブジェクトで、メソッドは本文に対応している必要があります。"},
 ar:{title:"ربط نتيجة بهذا الإجراء",empty:"اختبر الكتل السابقة أولاً لاختيار حقل تمت ملاحظته.",hint:"يعرض الاختبار مثالاً وليس قيمة ثابتة. الحقل المرتبط المفقود يوقف هذا الإجراء أثناء التشغيل.",unavailable:"ربط الحقول متاح لسير العمل المباشر.",source:"حقل من الكتلة السابقة",target:"الوجهة",query:"معامل استعلام HTTPS",json:"حقل JSON (يحافظ على النوع)",name:"اسم المعامل أو المفتاح",add:"إدراج المرجع",sample:"مثال مرصود",error:"اختر حقلاً صالحاً وعنوان HTTPS ثابتاً ومفتاحاً غير مستخدم. يجب أن يكون جسم JSON كائناً وأن تدعم الطريقة الجسم."},
 hi:{title:"परिणाम को इस कार्रवाई से जोड़ें",empty:"देखे गए फ़ील्ड को चुनने के लिए पहले पिछले ब्लॉक का परीक्षण करें।",hint:"परीक्षण नमूना दिखाता है, स्थायी मान नहीं। रन के समय गायब मैप किया गया फ़ील्ड इस कार्रवाई को रोकता है।",unavailable:"फ़ील्ड मैपिंग प्रत्यक्ष वर्कफ़्लो के लिए उपलब्ध है।",source:"पिछले ब्लॉक का फ़ील्ड",target:"गंतव्य",query:"HTTPS क्वेरी पैरामीटर",json:"JSON फ़ील्ड (प्रकार सुरक्षित)",name:"पैरामीटर या कुंजी का नाम",add:"संदर्भ जोड़ें",sample:"देखा गया उदाहरण",error:"वर्तमान फ़ील्ड, स्थिर HTTPS पता और अनुपयोगी कुंजी चुनें। JSON बॉडी ऑब्जेक्ट होनी चाहिए और मेथड को बॉडी स्वीकार करनी चाहिए।"}
};
export function workflowHttpMappingText(locale:string){return TEXT[locale.split("-")[0] as keyof typeof TEXT]??TEXT.en;}
