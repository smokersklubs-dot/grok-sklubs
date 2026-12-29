import { useEffect, useRef, useState } from "react";
import { LOCALES, LOCALE_LABELS, type Locale } from "../../../server/src/clientshared/locales";
import { NVIDIA_FREE_MODELS } from "../../../server/src/nvidia-build-config";
import { validCaptions, type StudioCaption } from "../../../server/src/studiocaptions";
import { api, ApiError } from "../api";
import { useStore } from "../store";

// Component-local translations; keep the text simple and the provider visible in the consent step.
const copy = {
  fr: ["Traduire les sous-titres", "Langue originale", "Langue cible", "J’autorise l’envoi du texte au modèle sélectionné (pas de vidéo ni de données du projet).", "Traduire", "Appliquer la traduction", "La version originale reste dans l’historique. Les animations mot à mot sont désactivées.", "Enregistrez d’abord le projet.", "Choisissez un modèle NVIDIA gratuit connecté dans les réglages du compagnon.", "Traduction indisponible. L’original reste intact.", "Traduction en cours…"],
  en: ["Translate subtitles", "Original language", "Target language", "I allow the subtitle text to be sent to the selected model (no video or project data).", "Translate", "Apply translation", "The original version remains in history. Word-by-word animation is disabled.", "Save the project first.", "Choose a connected free NVIDIA model in companion settings.", "Translation unavailable. The original remains intact.", "Translating…"],
  es: ["Traducir subtítulos", "Idioma original", "Idioma de destino", "Autorizo enviar el texto al modelo seleccionado (sin vídeo ni datos del proyecto).", "Traducir", "Aplicar traducción", "El original sigue en el historial. Se desactiva la animación palabra por palabra.", "Guarda primero el proyecto.", "Elige un modelo NVIDIA gratuito conectado en los ajustes del compañero.", "Traducción no disponible. El original sigue intacto.", "Traduciendo…"],
  de: ["Untertitel übersetzen", "Originalsprache", "Zielsprache", "Ich erlaube die Übermittlung des Textes an das gewählte Modell (kein Video oder Projektdaten).", "Übersetzen", "Übersetzung anwenden", "Das Original bleibt im Verlauf. Wortanimationen werden deaktiviert.", "Speichere zuerst das Projekt.", "Wähle ein verbundenes kostenloses NVIDIA-Modell in den Begleitereinstellungen.", "Übersetzung nicht verfügbar. Das Original bleibt unverändert.", "Übersetzung läuft…"],
  it: ["Tradurre i sottotitoli", "Lingua originale", "Lingua di destinazione", "Autorizzo l’invio del testo al modello selezionato (senza video o dati del progetto).", "Traduci", "Applica traduzione", "L’originale resta nella cronologia. Le animazioni parola per parola sono disattivate.", "Salva prima il progetto.", "Scegli un modello NVIDIA gratuito connesso nelle impostazioni del compagno.", "Traduzione non disponibile. L’originale resta intatto.", "Traduzione in corso…"],
  pt: ["Traduzir legendas", "Idioma original", "Idioma de destino", "Autorizo enviar o texto ao modelo selecionado (sem vídeo nem dados do projeto).", "Traduzir", "Aplicar tradução", "O original permanece no histórico. Animações palavra por palavra são desativadas.", "Salve primeiro o projeto.", "Escolha um modelo NVIDIA gratuito conectado nas configurações do companheiro.", "Tradução indisponível. O original permanece intacto.", "Traduzindo…"],
  zh: ["翻译字幕", "原始语言", "目标语言", "我同意将字幕文本发送给选定的模型（不含视频或项目数据）。", "翻译", "应用翻译", "原始版本保留在历史记录中。逐词动画将停用。", "请先保存项目。", "请在伙伴设置中选择已连接的免费 NVIDIA 模型。", "翻译不可用，原文保持不变。", "翻译中…"],
  ja: ["字幕を翻訳", "原文の言語", "翻訳先の言語", "選択したモデルへの字幕テキストの送信を許可します（動画やプロジェクトデータは含みません）。", "翻訳", "翻訳を適用", "原文は履歴に保存されます。単語ごとのアニメーションは無効になります。", "先にプロジェクトを保存してください。", "コンパニオン設定で接続済みの無料 NVIDIA モデルを選択してください。", "翻訳できません。原文は変更されません。", "翻訳中…"],
  ar: ["ترجمة الترجمة النصية", "اللغة الأصلية", "اللغة المستهدفة", "أوافق على إرسال النص إلى النموذج المختار (بدون فيديو أو بيانات المشروع).", "ترجمة", "تطبيق الترجمة", "تبقى النسخة الأصلية في السجل. يتم تعطيل حركة الكلمات.", "احفظ المشروع أولاً.", "اختر نموذج NVIDIA مجانيًا متصلاً في إعدادات الرفيق.", "الترجمة غير متاحة. يبقى الأصل دون تغيير.", "جارٍ الترجمة…"],
  hi: ["उपशीर्षक अनुवाद", "मूल भाषा", "लक्ष्य भाषा", "मैं चुने हुए मॉडल को उपशीर्षक का पाठ भेजने की अनुमति देता हूँ (वीडियो या प्रोजेक्ट डेटा नहीं)।", "अनुवाद करें", "अनुवाद लागू करें", "मूल संस्करण इतिहास में रहेगा। शब्द-दर-शब्द एनीमेशन बंद होगा।", "पहले प्रोजेक्ट सहेजें।", "साथी की सेटिंग में कनेक्ट किया गया मुफ़्त NVIDIA मॉडल चुनें।", "अनुवाद उपलब्ध नहीं है। मूल पाठ सुरक्षित है।", "अनुवाद जारी है…"],
} satisfies Record<Locale, string[]>;
interface Result { captions: StudioCaption[]; source: Locale; target: Locale; version: number; model: string }
export function StudioCaptionTranslation({ bot, project, version, dirty, captions, duration, onApply }: {
  bot: string; project: string; version: number; dirty: boolean; captions: StudioCaption[]; duration: number;
  onApply: (captions: StudioCaption[]) => void;
}) {
  const locale = useStore(s => s.locale), account = useStore(s => s.user?.id), model = useStore(s => s.bots[bot]?.model ?? "");
  const t = copy[locale];
  const [source, setSource] = useState<Locale>(locale), [target, setTarget] = useState<Locale>(locale === "en" ? "fr" : "en");
  const [approval, setApproval] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [draft, setDraft] = useState<{ key:string; cues:StudioCaption[] } | null>(null);
  const context = JSON.stringify([account,bot,project,version,dirty,captions,model,source,target]);
  const current = useRef(context); current.current = context;
  const request = useRef<AbortController | null>(null);
  useEffect(() => { setBusy(false); setError(""); setDraft(null); setApproval(""); return () => { request.current?.abort(); }; }, [context]);
  const nvidiaCandidate = model.startsWith("up-") && NVIDIA_FREE_MODELS.includes(model.slice(model.indexOf(":") + 1));
  const eligible = !!account && !dirty && !!captions.length && validCaptions(captions,duration) && nvidiaCandidate && source !== target;
  const translate = async () => {
    if (!eligible || approval !== context || busy || !account) return;
    const controller = new AbortController(); request.current = controller; setBusy(true); setError(""); setDraft(null);
    try {
      const r = await api<Result>("POST", `/bots/${encodeURIComponent(bot)}/video-studio/translate-captions`, {key:project,version,model,source,target,consent:true}, controller.signal, account);
      if (controller.signal.aborted || current.current !== context) return;
      if (r.model !== model || r.version !== version || r.source !== source || r.target !== target || !validCaptions(r.captions,duration) || r.captions.length !== captions.length || !r.captions.every((c,i) => c.start === captions[i].start && c.end === captions[i].end)) throw Error();
      setDraft({key:context,cues:r.captions});
    } catch (e) { if (!controller.signal.aborted && current.current === context) setError(e instanceof ApiError && e.code === "provider" ? t[8] : t[9]); }
    finally { if (!controller.signal.aborted && current.current === context) setBusy(false); }
  };
  const preview = draft?.key === context && approval === context ? draft.cues : null;
  return <details className="studio-subtitle-editor"><summary>{t[0]}</summary>
    <div className="studio-pair">
      <label>{t[1]}<select className="input" value={source} onChange={e => setSource(e.target.value as Locale)}>{LOCALES.map(l=><option key={l} value={l}>{LOCALE_LABELS[l]}</option>)}</select></label>
      <label>{t[2]}<select className="input" value={target} onChange={e => setTarget(e.target.value as Locale)}>{LOCALES.map(l=><option key={l} value={l}>{LOCALE_LABELS[l]}</option>)}</select></label>
    </div>
    {dirty ? <p>{t[7]}</p> : !nvidiaCandidate ? <p>{t[8]}</p> : <label><input type="checkbox" checked={approval === context} onChange={e => { setApproval(e.target.checked ? context : ""); if (!e.target.checked) { request.current?.abort(); setBusy(false); setDraft(null); } }} /> {t[3]} <b>{model}</b></label>}
    <button className="btn btn-small" type="button" disabled={!eligible || approval !== context || busy} onClick={translate}>{busy ? t[10] : t[4]}</button>
    {error && <p role="alert">{error}</p>}
    {preview && <><p>{t[6]}</p>{preview.map((c,i)=><div className="studio-subtitle-cue" key={i}><p>{c.start.toFixed(2)}–{c.end.toFixed(2)} s · {captions[i].text}</p><textarea aria-label={`${t[2]} ${i+1}`} className="input" disabled={busy} maxLength={180} value={c.text} onChange={e=>setDraft({key:context,cues:preview.map((cue,j)=>j===i?{...cue,text:e.target.value}:cue)})} /></div>)}
      <button className="btn btn-small" type="button" disabled={!eligible || busy || !validCaptions(preview,duration)} onClick={async()=>{
        if (current.current!==context || draft?.key!==context || !account) return;
        const controller=new AbortController(); request.current=controller; setBusy(true);setError("");
        try {
          const kept=await api<{version:number}>("POST", `/bots/${encodeURIComponent(bot)}/video-studio/preserve-caption-source`, {key:project,version},controller.signal,account);
          if (!controller.signal.aborted && current.current===context && kept.version===version) { onApply(preview);setDraft(null);setApproval(""); }
        } catch { if (!controller.signal.aborted && current.current===context) setError(t[9]); }
        finally { if (!controller.signal.aborted && current.current===context) setBusy(false); }
      }}>{t[5]}</button></>}
  </details>;
}
