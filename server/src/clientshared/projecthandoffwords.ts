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
