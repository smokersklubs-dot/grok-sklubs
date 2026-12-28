import { useLayoutEffect,useRef,useState, type PointerEvent } from "react";
import { useLocale } from "../i18n";
import { annotationDimensions,annotationRectangle,annotationRequest,annotationSource,createAnnotationMask,validAnnotationRect,MAX_ANNOTATION_TEXT,type ImageDimensions,type AnnotationRectangle,type AnnotationPoint } from "../lib/creative-graphics/annotation";
import "./DesignImageAnnotation.css";

// Component-local translations; no changes to the common dictionary or Brand Kit.
const words={
 fr:["Annoter une zone","Sélectionne la zone sur l’image originale, puis décris la modification. Rien n’est envoyé ; l’image n’est pas modifiée.","Instruction","Exporter la demande","Aucun rendu IA lancé. Le fichier contient l’original, le masque et la consigne.","Image trop grande ou illisible.","Choisir une zone","Gauche","Haut","Largeur","Hauteur","Impossible de préparer le fichier.","Effacer la zone"],
 en:["Annotate an area","Select an area on the original image, then describe the change. Nothing is sent; the image stays unchanged.","Instruction","Export request","No AI render has run. The file contains the original, mask and instruction.","Image too large or unreadable.","Select an area","Left","Top","Width","Height","Could not prepare the file.","Clear area"],
 es:["Anotar una zona","Selecciona una zona de la imagen original y describe el cambio. No se envía nada ni se cambia la imagen.","Instrucción","Exportar solicitud","No se ha ejecutado IA. El archivo incluye original, máscara e instrucción.","Imagen demasiado grande o ilegible.","Seleccionar zona","Izquierda","Arriba","Ancho","Alto","No se pudo preparar el archivo.","Borrar zona"],
 de:["Bereich markieren","Wähle einen Bereich im Originalbild und beschreibe die Änderung. Nichts wird gesendet; das Bild bleibt unverändert.","Anweisung","Anfrage exportieren","Keine KI-Ausführung. Die Datei enthält Original, Maske und Anweisung.","Bild zu groß oder nicht lesbar.","Bereich auswählen","Links","Oben","Breite","Höhe","Datei konnte nicht vorbereitet werden.","Bereich löschen"],
 it:["Annota un’area","Seleziona un’area dell’immagine originale e descrivi la modifica. Nulla viene inviato; l’immagine resta invariata.","Istruzione","Esporta richiesta","Nessuna elaborazione IA. Il file contiene originale, maschera e istruzione.","Immagine troppo grande o illeggibile.","Seleziona area","Sinistra","Alto","Larghezza","Altezza","Impossibile preparare il file.","Cancella area"],
 pt:["Anotar uma área","Selecione uma área na imagem original e descreva a alteração. Nada é enviado; a imagem não muda.","Instrução","Exportar pedido","Nenhuma IA foi executada. O ficheiro inclui original, máscara e instrução.","Imagem demasiado grande ou ilegível.","Selecionar área","Esquerda","Topo","Largura","Altura","Não foi possível preparar o ficheiro.","Limpar área"],
 zh:["标注区域","在原图上选中区域，然后描述修改内容。不会发送任何内容，原图保持不变。","修改说明","导出请求","尚未运行 AI。文件包含原图、蒙版和说明。","图片过大或无法读取。","选择区域","左","上","宽度","高度","无法生成文件。","清除区域"],
 ja:["範囲に注釈","元画像の範囲を選択し、変更内容を記述します。送信は行われず、画像は変更されません。","指示","リクエストを出力","AI処理は未実行です。元画像・マスク・指示を含みます。","画像が大きすぎるか読み込めません。","範囲を選択","左","上","幅","高さ","ファイルを準備できませんでした。","範囲を消去"],
 ar:["تحديد منطقة","حدد منطقة في الصورة الأصلية ثم صف التعديل. لن يُرسل شيء ولن تتغير الصورة.","التعليمات","تصدير الطلب","لم يتم تشغيل الذكاء الاصطناعي. يتضمن الملف الأصل والقناع والتعليمات.","الصورة كبيرة أو غير قابلة للقراءة.","اختيار منطقة","اليسار","الأعلى","العرض","الارتفاع","تعذر إعداد الملف.","مسح المنطقة"],
 hi:["क्षेत्र चिह्नित करें","मूल चित्र का क्षेत्र चुनें और बदलाव लिखें। कुछ भी नहीं भेजा जाएगा; चित्र नहीं बदलेगा।","निर्देश","अनुरोध निर्यात करें","AI नहीं चलाया गया। फ़ाइल में मूल चित्र, मास्क और निर्देश हैं।","चित्र बहुत बड़ा है या पढ़ा नहीं जा सकता।","क्षेत्र चुनें","बायाँ","ऊपर","चौड़ाई","ऊँचाई","फ़ाइल तैयार नहीं कर सके।","क्षेत्र हटाएँ"]
} as const;
const point=(e:PointerEvent<HTMLDivElement>):AnnotationPoint=>{const b=e.currentTarget.getBoundingClientRect();return {x:(e.clientX-b.left)/b.width,y:(e.clientY-b.top)/b.height};};
export function DesignImageAnnotation({src}:{src:string}){
 const language=useLocale(), w=words[language]??words.en;
 const [open,setOpen]=useState(false),[size,setSize]=useState<ImageDimensions|null>(null),[rect,setRect]=useState<AnnotationRectangle|null>(null),[prompt,setPrompt]=useState(''),[error,setError]=useState(false),[badImage,setBadImage]=useState(false),[busy,setBusy]=useState(false);
 const drag=useRef<{id:number;start:AnnotationPoint}|null>(null),generation=useRef(0);
 // The selected source may change after an undo, version restore, page change or account switch.
 useLayoutEffect(()=>{generation.current++;setSize(null);setRect(null);setPrompt('');setError(false);setBadImage(false);setBusy(false);drag.current=null;return()=>{generation.current++;};},[src]);
 const valid=!!size&&!!rect&&validAnnotationRect(rect,size);
 const adjust=(field:keyof AnnotationRectangle,value:number)=>{if(!size||!rect||!Number.isFinite(value))return;const r={...rect,[field]:Math.round(value)};if(validAnnotationRect(r,size))setRect(r);};
 async function save(){
  if(!size||!rect||!valid||!prompt.trim()||busy)return;
  const ticket=generation.current;setBusy(true);setError(false);
  try{const data=await annotationRequest(src,createAnnotationMask(size,rect),size,rect,prompt);if(ticket!==generation.current)return;
   const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='ollobu-annotation.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30_000);
  }catch{if(ticket===generation.current)setError(true);}finally{if(ticket===generation.current)setBusy(false);}
 }
 return <details className="ds-annotation" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>{w[0]}</summary>{open&&<div className="ds-annotation-body">
 <p className="ds-hint">{w[1]}</p>
 {annotationSource(src)&&!badImage?<div className="ds-annotation-image" data-testid="design-annotation-image" onPointerDown={e=>{if(!size||busy||e.button!==0||drag.current)return;e.currentTarget.setPointerCapture(e.pointerId);drag.current={id:e.pointerId,start:point(e)};setRect(null);}} onPointerMove={e=>{if(size&&drag.current?.id===e.pointerId)setRect(annotationRectangle(drag.current.start,point(e),size));}} onPointerUp={e=>{if(size&&drag.current?.id===e.pointerId){setRect(annotationRectangle(drag.current.start,point(e),size));drag.current=null;}}} onPointerCancel={()=>{drag.current=null;setRect(null);}}>
 <img src={src} draggable={false} alt="" onError={()=>setBadImage(true)} onLoad={e=>{const s={width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight};setSize(annotationDimensions(s)?s:null);setBadImage(!annotationDimensions(s));}}/>
 {size&&rect&&<div className="ds-annotation-rect" data-testid="design-annotation-selection" style={{left:`${100*rect.x/size.width}%`,top:`${100*rect.y/size.height}%`,width:`${100*rect.width/size.width}%`,height:`${100*rect.height/size.height}%`}}/>}
 </div>:<p role="alert">{w[5]}</p>}
 {size&&<><div className="ds-annotation-controls"><button type="button" className="btn" disabled={busy} onClick={()=>setRect(annotationRectangle({x:.25,y:.25},{x:.75,y:.75},size))}>{w[6]}</button><button type="button" className="btn" disabled={!rect||busy} onClick={()=>setRect(null)}>{w[12]}</button></div>
 {rect&&<div className="ds-annotation-fields">{([['x',w[7],size.width-rect.width],['y',w[8],size.height-rect.height],['width',w[9],size.width-rect.x],['height',w[10],size.height-rect.y]] as const).map(([field,label,max])=><label key={field}>{label} (px)<input type="number" min={field==='x'||field==='y'?0:1} max={max} value={rect[field]} disabled={busy} onChange={e=>adjust(field,e.currentTarget.valueAsNumber)}/></label>)}</div>}</>}
 <label>{w[2]}<textarea value={prompt} maxLength={MAX_ANNOTATION_TEXT} rows={3} onChange={e=>setPrompt(e.target.value)} disabled={busy}/></label>
 <button type="button" className="btn" disabled={!valid||!prompt.trim()||busy} onClick={()=>void save()}>{w[3]}</button><p className="ds-hint">{w[4]}</p>{error&&<p role="alert">{w[11]}</p>}
 </div>}</details>;
}
