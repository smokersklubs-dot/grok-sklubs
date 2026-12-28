import { useEffect, useState } from "react";
import { api } from "../api";
import { useLocale } from "../i18n";
import type { SharedPage } from "../../../server/src/shared.js";
const TEXT = {
 fr:["Données d’une création", "Choisir une création privée", "Lecture", "Créer / mettre à jour", "Collection", "Champ de la clé", "Champ du contenu", "Champ de la révision (facultatif)", "Pour modifier une entrée, lis d’abord sa révision. Une routine doit passer par une validation juste avant l’écriture.", "Aucune création privée disponible", "Impossible de charger les créations", "Remettre un traitement de données"],
 en:["Creation data", "Choose a private creation", "Read", "Create / update", "Collection", "Key field", "Value field", "Revision field (optional)", "To change an entry, first read its revision. A routine needs approval immediately before writing.", "No private creation available", "Could not load creations", "Return to data processing"],
 de:["Daten einer Kreation", "Private Kreation wählen", "Lesen", "Erstellen / aktualisieren", "Sammlung", "Schlüsselfeld", "Wertfeld", "Revisionsfeld (optional)", "Lies vor Änderungen die Revision. Routinen brauchen direkt vor dem Schreiben eine Freigabe.", "Keine private Kreation verfügbar", "Kreationen konnten nicht geladen werden", "Zurück zur Datenverarbeitung"],
 es:["Datos de una creación", "Elegir una creación privada", "Leer", "Crear / actualizar", "Colección", "Campo de clave", "Campo de valor", "Campo de revisión (opcional)", "Lee la revisión antes de cambiar una entrada. Una rutina necesita aprobación justo antes de escribir.", "No hay creaciones privadas", "No se pudieron cargar las creaciones", "Volver al procesamiento"],
 it:["Dati di una creazione", "Scegli una creazione privata", "Leggi", "Crea / aggiorna", "Raccolta", "Campo chiave", "Campo valore", "Campo revisione (opzionale)", "Leggi la revisione prima di modificare. Una routine richiede approvazione subito prima di scrivere.", "Nessuna creazione privata", "Impossibile caricare le creazioni", "Torna all’elaborazione"],
 pt:["Dados de uma criação", "Escolher uma criação privada", "Ler", "Criar / atualizar", "Coleção", "Campo da chave", "Campo do valor", "Campo da revisão (opcional)", "Leia a revisão antes de alterar uma entrada. Uma rotina exige aprovação antes da escrita.", "Nenhuma criação privada", "Não foi possível carregar as criações", "Voltar ao processamento"],
 zh:["创作数据", "选择私有创作", "读取", "创建 / 更新", "集合", "键字段", "值字段", "版本字段（可选）", "修改记录前请先读取版本。例行任务写入前必须立即获得批准。", "没有可用的私有创作", "无法加载创作", "返回数据处理"],
 ja:["作品データ", "非公開の作品を選択", "読み取り", "作成 / 更新", "コレクション", "キーフィールド", "値フィールド", "リビジョン（任意）", "変更前にリビジョンを読み取ってください。ルーチンの書き込み直前に承認が必要です。", "非公開の作品がありません", "作品を読み込めません", "データ処理に戻る"],
 ar:["بيانات إنشاء", "اختر إنشاءً خاصًا", "قراءة", "إنشاء / تحديث", "مجموعة", "حقل المفتاح", "حقل القيمة", "حقل المراجعة (اختياري)", "اقرأ المراجعة قبل التعديل. تتطلب المهمة الدورية موافقة قبل الكتابة مباشرةً.", "لا توجد إنشاءات خاصة", "تعذر تحميل الإنشاءات", "العودة إلى معالجة البيانات"],
 hi:["रचना का डेटा", "निजी रचना चुनें", "पढ़ें", "बनाएँ / अपडेट करें", "संग्रह", "कुंजी फ़ील्ड", "मान फ़ील्ड", "संशोधन फ़ील्ड (वैकल्पिक)", "बदलने से पहले संशोधन पढ़ें। नियमित कार्य में लिखने से पहले स्वीकृति चाहिए।", "कोई निजी रचना नहीं", "रचनाएँ लोड नहीं हुईं", "डेटा प्रोसेसिंग पर लौटें"]
} as const;
export const artifactRecordText=(locale:string)=>TEXT[locale.split("-")[0] as keyof typeof TEXT]??TEXT.en;
export const NEW_ARTIFACT_RECORD = {kind:"artifact_record",mode:"get",pageToken:"",collection:"records",keyPath:"/id"};
type Props={accountId:string;operation:Record<string,unknown>;active:boolean;disabled:boolean;onApply:(op:Record<string,unknown>)=>void;onRemove:()=>void};
export function WorkflowArtifactRecordEditor({accountId,operation,active,disabled,onApply,onRemove}:Props){
 const l=artifactRecordText(useLocale());const [catalogue,setCatalogue]=useState<{accountId:string;pages:SharedPage[]|null;failed:boolean}|null>(null);
 const pages=catalogue?.accountId===accountId?catalogue.pages:null,failed=catalogue?.accountId===accountId&&catalogue.failed;
 useEffect(()=>{if(!active)return;const controller=new AbortController();setCatalogue({accountId,pages:null,failed:false});
  api<{pages:SharedPage[]}>("GET","/pages",undefined,controller.signal,accountId).then(r=>{if(!controller.signal.aborted)setCatalogue({accountId,pages:r.pages.filter(p=>p.artifact&&p.visibility==="private"),failed:false});},()=>{if(!controller.signal.aborted)setCatalogue({accountId,pages:null,failed:true});});return()=>controller.abort();},[accountId,active]);
 const upsert=operation.mode==="upsert";
 const put=(patch:Record<string,unknown>)=>onApply({...operation,...patch});
 const field=(label:string,key:string,placeholder:string)=><label className="wf-ndv-field">{label}<input className="input wf-mono" value={String(operation[key]??"")} maxLength={500} placeholder={placeholder} onChange={e=>put({[key]:e.target.value})}/></label>;
 const token=String(operation.pageToken??"");
 return <fieldset className="wf-agent-picker wf-connections" disabled={disabled}><legend>{l[0]}</legend>
  <label className="wf-ndv-field">{l[1]}<select className="input" value={pages?.some(p=>p.token===token)?token:""} disabled={pages===null} onChange={e=>put({pageToken:e.target.value})}><option value="">{l[1]}</option>{pages?.map(p=><option key={p.token} value={p.token}>{p.title}</option>)}</select></label>
  {failed?<p role="alert" className="wf-ndv-warn">{l[10]}</p>:pages?.length===0?<p>{l[9]}</p>:null}
  <label className="wf-ndv-field"><select className="input" aria-label={l[0]} value={upsert?"upsert":"get"} onChange={e=>{const {valuePath:_value,expectedRevisionPath:_revision,...base}=operation;onApply(e.target.value==="get"?{...base,mode:"get"}:{...base,mode:"upsert",valuePath:"/value"});}}><option value="get">{l[2]}</option><option value="upsert">{l[3]}</option></select></label>
  {field(l[4],"collection","records")}{field(l[5],"keyPath","/id")}
  {upsert&&<>{field(l[6],"valuePath","/value")}<label className="wf-ndv-field">{l[7]}<input className="input wf-mono" placeholder="/revision" value={String(operation.expectedRevisionPath??"")} maxLength={500} onChange={e=>{const {expectedRevisionPath:_old,...base}=operation;onApply(e.target.value?{...base,expectedRevisionPath:e.target.value}:base);}}/></label><p className="wf-ndv-hint">{l[8]}</p></>}
  <button type="button" className="btn btn-small" onClick={onRemove}>{l[11]}</button>
 </fieldset>;
}
