import type { Locale } from "./locales.js";
const TEXT: Record<Locale, readonly [string,string,string,string,string]> = {
  "fr": [
    "Brouillon enregistré",
    "Ouvrir dans Social Studio",
    "Ce brouillon a changé. Retrouve sa version actuelle dans Social Studio.",
    "Ce brouillon n’est plus disponible.",
    "Ce brouillon est disponible dans Social Studio sur le web."
  ],
  "en": [
    "Draft saved",
    "Open in Social Studio",
    "This draft has changed. Find its current version in Social Studio.",
    "This draft is no longer available.",
    "This draft is available in Social Studio on the web."
  ],
  "es": [
    "Borrador guardado",
    "Abrir en Social Studio",
    "El borrador ha cambiado. Consulta la versión actual en Social Studio.",
    "El borrador ya no está disponible.",
    "El borrador está disponible en Social Studio en la web."
  ],
  "de": [
    "Entwurf gespeichert",
    "In Social Studio öffnen",
    "Dieser Entwurf wurde geändert. Die aktuelle Version findest du in Social Studio.",
    "Dieser Entwurf ist nicht mehr verfügbar.",
    "Dieser Entwurf ist in Social Studio im Web verfügbar."
  ],
  "it": [
    "Bozza salvata",
    "Apri in Social Studio",
    "La bozza è cambiata. Trova la versione attuale in Social Studio.",
    "Questa bozza non è più disponibile.",
    "Questa bozza è disponibile in Social Studio sul web."
  ],
  "pt": [
    "Rascunho guardado",
    "Abrir no Social Studio",
    "O rascunho foi alterado. Encontra a versão atual no Social Studio.",
    "Este rascunho já não está disponível.",
    "Este rascunho está disponível no Social Studio na web."
  ],
  "zh": [
    "草稿已保存",
    "在 Social Studio 中打开",
    "此草稿已更改。请在 Social Studio 中查看当前版本。",
    "此草稿已不可用。",
    "可在网页版 Social Studio 中查看此草稿。"
  ],
  "ja": [
    "下書きを保存しました",
    "Social Studio で開く",
    "下書きが変更されました。Social Studio で最新の版を確認してください。",
    "この下書きは利用できません。",
    "この下書きはウェブ版 Social Studio で確認できます。"
  ],
  "ar": [
    "تم حفظ المسودة",
    "فتح في Social Studio",
    "تغيرت المسودة. يمكنك العثور على نسختها الحالية في Social Studio.",
    "هذه المسودة لم تعد متاحة.",
    "هذه المسودة متاحة في Social Studio على الويب."
  ],
  "hi": [
    "मसौदा सहेजा गया",
    "Social Studio में खोलें",
    "यह मसौदा बदल गया है। इसका मौजूदा संस्करण Social Studio में देखें।",
    "यह मसौदा अब उपलब्ध नहीं है।",
    "यह मसौदा वेब पर Social Studio में उपलब्ध है।"
  ]
};
export function socialHandoffWords(locale: Locale) {
  const [saved,open,changed,unavailable,webOnly] = TEXT[locale] ?? TEXT.en;
  return {saved,open,changed,unavailable,webOnly};
}

const videoStudioName: Partial<Record<Locale, string>> = { fr: "Studio Vidéo" };
/** The localized draft messages are shared by both studios. */
export function videoHandoffWords(locale:Locale){
 const word=(v:string)=>v.replaceAll("Social Studio",videoStudioName[locale] ?? "Video Studio");
 const w=socialHandoffWords(locale);
 const busy:Record<Locale,string>={
 fr:"Termine l’enregistrement ou l’action en cours avant d’ouvrir ce montage.",
 en:"Finish the recording or current action before opening this montage.",
 es:"Termina la grabación o la acción actual antes de abrir este montaje.",
 de:"Beende zuerst die Aufnahme oder den aktuellen Vorgang.",
 it:"Termina la registrazione o l’azione in corso prima di aprire il montaggio.",
 pt:"Termina a gravação ou a ação atual antes de abrir a montagem.",
 zh:"请先结束录制或当前操作，再打开此剪辑。",
 ja:"録画または現在の操作を終えてから、この編集を開いてください。",
 ar:"أنه التسجيل أو الإجراء الحالي قبل فتح هذا المونتاج.",
 hi:"इस मोंटाज को खोलने से पहले रिकॉर्डिंग या मौजूदा काम पूरा करें।",
 };
 return {saved:word(w.saved),open:word(w.open),changed:word(w.changed),unavailable:word(w.unavailable),webOnly:word(w.webOnly),busy:busy[locale]??busy.en};
}

export function designHandoffWords(locale:Locale){
 const localized:Record<Locale,readonly[string,string,string,string,string,string]>={
 fr:["Design enregistré","Ouvrir dans Design","Ce design a changé. Retrouve sa version actuelle dans Design.","Ce design n’est plus disponible.","Ce design est disponible sur le web dans Design.","Un brouillon local est encore présent. Conserve-le avant d’ouvrir ce design."],
 en:["Design saved","Open in Design","This design has changed. Find its current version in Design.","This design is no longer available.","This design is available in Design on the web.","A local draft still exists. Keep it before opening this design."],
 es:["Diseño guardado","Abrir en Design","El diseño ha cambiado. Consulta la versión actual en Design.","El diseño ya no está disponible.","El diseño está disponible en Design en la web.","Conserva el borrador local antes de abrir este diseño."],
 de:["Design gespeichert","In Design öffnen","Das Design wurde geändert. Die aktuelle Version findest du in Design.","Das Design ist nicht mehr verfügbar.","Das Design ist in Design im Web verfügbar.","Bewahre den lokalen Entwurf vor dem Öffnen auf."],
 it:["Design salvato","Apri in Design","Il design è cambiato. Trova la versione attuale in Design.","Il design non è più disponibile.","Il design è disponibile in Design sul web.","Conserva la bozza locale prima di aprire il design."],
 pt:["Design guardado","Abrir no Design","O design foi alterado. Encontra a versão atual no Design.","O design já não está disponível.","O design está disponível no Design na web.","Conserva o rascunho local antes de abrir este design."],
 zh:["设计已保存","在 Design 中打开","此设计已更改。请在 Design 中查看当前版本。","此设计已不可用。","可在网页版 Design 查看此设计。","请先保留本地草稿，再打开此设计。"],
 ja:["デザインを保存しました","Design で開く","デザインが変更されました。Design で最新版を確認してください。","このデザインは利用できません。","ウェブ版 Design で確認できます。","このデザインを開く前にローカル下書きを保存してください。"],
 ar:["تم حفظ التصميم","فتح في Design","تغير التصميم. يمكنك العثور على نسخته الحالية في Design.","هذا التصميم لم يعد متاحًا.","هذا التصميم متاح في Design على الويب.","احتفظ بالمسودة المحلية قبل فتح التصميم."],
 hi:["डिज़ाइन सहेजा गया","Design में खोलें","यह डिज़ाइन बदल गया है। इसका मौजूदा संस्करण Design में देखें।","यह डिज़ाइन अब उपलब्ध नहीं है।","यह डिज़ाइन वेब पर Design में उपलब्ध है।","इस डिज़ाइन को खोलने से पहले स्थानीय मसौदा सुरक्षित रखें।"],
 };
 const [saved,open,changed,unavailable,webOnly,draft]=localized[locale]??localized.en;
 return {saved,open,changed,unavailable,webOnly,draft,busy:draft};
}
