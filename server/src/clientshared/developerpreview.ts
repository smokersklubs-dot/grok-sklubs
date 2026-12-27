import type { Locale } from "./locales";

/** No running-server proxy is exposed by this release. A valid static pages host is only one prerequisite. */
export type DeveloperPreviewAvailability={on:false;off:"origin"|"runtime"};
export function developerPreviewAvailability(isolatedOriginConfigured:boolean):DeveloperPreviewAvailability {
 return {on:false,off:isolatedOriginConfigured?"runtime":"origin"};
}
export function verifiedPreviewReason(value:unknown):DeveloperPreviewAvailability["off"]|"unknown"{
 if(!value||typeof value!=="object")return "unknown";
 const v=value as Partial<DeveloperPreviewAvailability>;
 return v.on===false&&(v.off==="origin"||v.off==="runtime")?v.off:"unknown";
}
// Existing Atelier and computer previews are still offered. Don't imply the live gateway or DNS has been verified.
const PREVIEW_TEXT:Record<Locale,readonly[string,string]>={
 fr:["L’adresse distincte pour les pages est configurée. L’aperçu en direct du serveur de l’agent reste indisponible. Utilise l’Atelier ou l’écran de l’ordinateur.","L’aperçu en direct n’a pas pu être vérifié. Utilise l’Atelier ou l’écran de l’ordinateur."],
 en:["A separate pages address is configured. Live preview of the agent’s server is still unavailable. Use the Atelier or the computer screen.","Live preview could not be verified. Use the Atelier or the computer screen."],
 es:["Hay una dirección separada para las páginas. La vista previa del servidor del agente aún no está disponible. Usa el Atelier o la pantalla del ordenador.","No se pudo verificar la vista previa en directo. Usa el Atelier o la pantalla del ordenador."],
 de:["Eine getrennte Seitenadresse ist konfiguriert. Die Live-Vorschau des Agentenservers ist noch nicht verfügbar. Nutze das Atelier oder den Computerbildschirm.","Die Live-Vorschau konnte nicht geprüft werden. Nutze das Atelier oder den Computerbildschirm."],
 it:["È configurato un indirizzo separato per le pagine. L’anteprima del server dell’agente non è ancora disponibile. Usa l’Atelier o lo schermo del computer.","Non è stato possibile verificare l’anteprima dal vivo. Usa l’Atelier o lo schermo del computer."],
 pt:["Está configurado um endereço separado para as páginas. A pré-visualização do servidor do agente ainda não está disponível. Usa o Atelier ou o ecrã do computador.","Não foi possível verificar a pré-visualização em direto. Usa o Atelier ou o ecrã do computador."],
 zh:["已配置独立的网页地址，但智能体服务器的实时预览仍不可用。请使用 Atelier 或计算机屏幕。","无法验证实时预览。请使用 Atelier 或计算机屏幕。"],
 ja:["ページ用の別アドレスは設定済みですが、エージェントのサーバーのライブプレビューはまだ利用できません。Atelier またはコンピューターの画面を使用してください。","ライブプレビューを確認できませんでした。Atelier またはコンピューターの画面を使用してください。"],
 ar:["تم إعداد عنوان منفصل للصفحات، لكن المعاينة الحية لخادم الوكيل غير متاحة بعد. استخدم Atelier أو شاشة الحاسوب.","تعذر التحقق من المعاينة الحية. استخدم Atelier أو شاشة الحاسوب."],
 hi:["पेजों के लिए अलग पता सेट किया गया है। एजेंट के सर्वर का लाइव पूर्वावलोकन अभी उपलब्ध नहीं है। Atelier या कंप्यूटर स्क्रीन का उपयोग करें।","लाइव पूर्वावलोकन की पुष्टि नहीं हो सकी। Atelier या कंप्यूटर स्क्रीन का उपयोग करें।"],
};
export function developerPreviewNotice(locale:Locale,reason:"runtime"|"unknown"):string{
 const words=PREVIEW_TEXT[locale]??PREVIEW_TEXT.en;return words[reason==="runtime"?0:1];
}
