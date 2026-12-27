import type { Locale } from "./locales.js";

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

/** One saved HTML file; no JavaScript, network, running server or publication. */
const SNAPSHOT_WORDS:Record<Locale,readonly[string,string,string,string,string,string,string]>={
 fr:["Aperçu HTML privé","Version enregistrée, sans scripts ni réseau. Ce n’est pas un serveur en direct.","Ouvrir l’aperçu","Aucun projet HTML autonome enregistré pour ce compagnon.","L’aperçu est indisponible. Recharge la liste ou utilise l’Atelier.","Ouvrir dans l’Atelier","Actualiser"],
 en:["Private HTML preview","Saved version, without scripts or network. This is not a live server.","Open preview","No saved self-contained HTML project for this companion.","Preview unavailable. Refresh the list or use the Atelier.","Open in Atelier","Refresh"],
 es:["Vista HTML privada","Versión guardada, sin scripts ni red. No es un servidor en directo.","Abrir vista","No hay un proyecto HTML autónomo guardado para este compañero.","Vista no disponible. Actualiza la lista o usa el Atelier.","Abrir en Atelier","Actualizar"],
 de:["Private HTML-Vorschau","Gespeicherte Version ohne Skripte und Netzwerk. Kein Live-Server.","Vorschau öffnen","Für diesen Begleiter ist kein eigenständiges HTML-Projekt gespeichert.","Vorschau nicht verfügbar. Aktualisiere die Liste oder nutze das Atelier.","Im Atelier öffnen","Aktualisieren"],
 it:["Anteprima HTML privata","Versione salvata, senza script né rete. Non è un server dal vivo.","Apri anteprima","Nessun progetto HTML autonomo salvato per questo compagno.","Anteprima non disponibile. Aggiorna l’elenco o usa l’Atelier.","Apri in Atelier","Aggiorna"],
 pt:["Pré-visualização HTML privada","Versão guardada, sem scripts nem rede. Não é um servidor em direto.","Abrir pré-visualização","Nenhum projeto HTML autónomo guardado para este companheiro.","Pré-visualização indisponível. Atualiza a lista ou usa o Atelier.","Abrir no Atelier","Atualizar"],
 zh:["私有 HTML 预览","已保存版本，无脚本或网络。这不是实时服务器。","打开预览","此伙伴没有已保存的独立 HTML 项目。","预览不可用。请刷新列表或使用 Atelier。","在 Atelier 中打开","刷新"],
 ja:["非公開 HTML プレビュー","保存済みの版です。スクリプトやネット接続は使いません。ライブサーバーではありません。","プレビューを開く","このコンパニオンには保存済みの単一 HTML プロジェクトがありません。","プレビューできません。リストを更新するか Atelier を使用してください。","Atelier で開く","更新"],
 ar:["معاينة HTML خاصة","نسخة محفوظة دون نصوص برمجية أو اتصال بالشبكة. ليست خادمًا مباشرًا.","فتح المعاينة","لا يوجد مشروع HTML مستقل محفوظ لهذا المرافق.","المعاينة غير متاحة. حدّث القائمة أو استخدم Atelier.","فتح في Atelier","تحديث"],
 hi:["निजी HTML पूर्वावलोकन","सहेजा गया संस्करण, बिना स्क्रिप्ट या नेटवर्क के। यह लाइव सर्वर नहीं है।","पूर्वावलोकन खोलें","इस साथी के लिए कोई सहेजा हुआ स्वतंत्र HTML प्रोजेक्ट नहीं है।","पूर्वावलोकन अनुपलब्ध है। सूची रीफ़्रेश करें या Atelier का उपयोग करें।","Atelier में खोलें","रीफ़्रेश"],
};
export function staticPreviewWords(locale:Locale){
 const [title,hint,open,empty,error,atelier,refresh]=SNAPSHOT_WORDS[locale]??SNAPSHOT_WORDS.en;
 return {title,hint,open,empty,error,atelier,refresh};
}
