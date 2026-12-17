import { useLayoutEffect, useRef, useState } from "react";
import { useLocale } from "../i18n";
import { cueFor } from "../lib/relayAnnotations";
import { RelayAnnotations, WordCues, type AnnotationHosts, type PictureSize } from "./RelayAnnotations";
import { matchedWords, readingCaption, type Reading } from "../lib/relayReading";
import { useStore } from "../store";

const copy = {
  fr: {
    describe: "Décrire l’écran avec l’IA locale", stopVision: "Arrêter la description", noVision: "Description locale indisponible.",
    changed: "Écran modifié", stable: "Écran stable",
    start: "Repérer le texte sur le serveur · 90 s", stop: "Arrêter la lecture", search: "Mot à repérer",
    hint: "Saisis un mot ou prononce-le en appel pour le surligner.",
    waiting: "Lecture de l’écran…", busy: "Lecture déjà en cours. Réessaie dans un instant.",
    unavailable: "Lecture de l’écran indisponible.", expired: "Lecture terminée.", none: "Aucune correspondance",
  },
  en: {
    describe: "Describe screen with local AI", stopVision: "Stop description", noVision: "Local description unavailable.",
    changed: "Screen changed", stable: "Screen stable",
    start: "Find text on server · 90s", stop: "Stop reading", search: "Find a word",
    hint: "Type a word or say it on a call to highlight it.",
    waiting: "Reading screen…", busy: "Reader busy. Try again shortly.",
    unavailable: "Screen reading unavailable.", expired: "Reading ended.", none: "No matches",
  },
  es: {
    describe: "Describir pantalla con IA local", stopVision: "Detener descripción", noVision: "Descripción local no disponible.",
    changed: "Pantalla modificada", stable: "Pantalla estable",
    start: "Buscar texto en el servidor · 90 s", stop: "Detener lectura", search: "Buscar una palabra",
    hint: "Escribe o pronuncia una palabra en la llamada para resaltarla.",
    waiting: "Leyendo pantalla…", busy: "Lector ocupado. Vuelve a intentarlo en breve.",
    unavailable: "Lectura no disponible.", expired: "Lectura terminada.", none: "Sin coincidencias",
  },
  de: {
    describe: "Bildschirm mit lokaler KI beschreiben", stopVision: "Beschreibung stoppen", noVision: "Lokale Beschreibung nicht verfügbar.",
    changed: "Bildschirm geändert", stable: "Bildschirm unverändert",
    start: "Text auf dem Server suchen · 90 s", stop: "Lesen beenden", search: "Wort suchen",
    hint: "Ein Wort eintippen oder im Anruf sagen, um es hervorzuheben.",
    waiting: "Bildschirm wird gelesen…", busy: "Leser belegt. Bitte gleich erneut versuchen.",
    unavailable: "Lesen nicht verfügbar.", expired: "Lesen beendet.", none: "Keine Treffer",
  },
  it: {
    describe: "Descrivi lo schermo con l’IA locale", stopVision: "Interrompi descrizione", noVision: "Descrizione locale non disponibile.",
    changed: "Schermo cambiato", stable: "Schermo stabile",
    start: "Cerca testo sul server · 90 s", stop: "Interrompi lettura", search: "Cerca una parola",
    hint: "Scrivi una parola o pronunciala durante la chiamata per evidenziarla.",
    waiting: "Lettura schermo…", busy: "Lettore occupato. Riprova tra poco.",
    unavailable: "Lettura non disponibile.", expired: "Lettura terminata.", none: "Nessun risultato",
  },
  pt: {
    describe: "Descrever a tela com IA local", stopVision: "Parar descrição", noVision: "Descrição local indisponível.",
    changed: "Tela alterada", stable: "Tela estável",
    start: "Buscar texto no servidor · 90 s", stop: "Parar leitura", search: "Buscar palavra",
    hint: "Digite ou diga uma palavra na chamada para realçá-la.",
    waiting: "Lendo tela…", busy: "Leitor ocupado. Tente de novo em breve.",
    unavailable: "Leitura indisponível.", expired: "Leitura encerrada.", none: "Sem resultados",
  },
  zh: {
    describe: "用本地 AI 描述屏幕", stopVision: "停止描述", noVision: "无法使用本地描述。",
    changed: "屏幕已变化", stable: "屏幕稳定",
    start: "在服务器上识别文字 · 90 秒", stop: "停止识别", search: "查找词语",
    hint: "输入词语或在通话中说出词语即可高亮显示。",
    waiting: "正在识别屏幕文字…", busy: "识别服务繁忙，请稍后再试。",
    unavailable: "文字识别不可用。", expired: "识别已结束。", none: "无匹配结果",
  },
  ja: {
    describe: "ローカル AI で画面を説明", stopVision: "説明を停止", noVision: "ローカルでの説明は利用できません。",
    changed: "画面が変わりました", stable: "画面は安定しています",
    start: "サーバーで文字を探す · 90 秒", stop: "読み取りを停止", search: "探す言葉",
    hint: "言葉を入力するか通話中に話すと、強調表示します。",
    waiting: "画面を読み取り中…", busy: "読み取り中です。少ししてからもう一度お試しください。",
    unavailable: "画面の読み取りは利用できません。", expired: "読み取りを終了しました。", none: "一致なし",
  },
  ar: {
    describe: "وصف الشاشة بالذكاء الاصطناعي المحلي", stopVision: "إيقاف الوصف", noVision: "الوصف المحلي غير متاح.",
    changed: "تغيّرت الشاشة", stable: "الشاشة مستقرة",
    start: "البحث عن النص على الخادم · 90 ث", stop: "إيقاف القراءة", search: "ابحث عن كلمة",
    hint: "اكتب كلمة أو قلها أثناء المكالمة لإبرازها.",
    waiting: "جارٍ قراءة الشاشة…", busy: "القارئ مشغول. حاول مجددًا بعد قليل.",
    unavailable: "قراءة الشاشة غير متاحة.", expired: "انتهت القراءة.", none: "لا تطابقات",
  },
  hi: {
    describe: "लोकल AI से स्क्रीन का वर्णन करें", stopVision: "वर्णन रोकें", noVision: "लोकल वर्णन उपलब्ध नहीं।",
    changed: "स्क्रीन बदली", stable: "स्क्रीन स्थिर",
    start: "सर्वर पर टेक्स्ट खोजें · 90 से.", stop: "पढ़ना रोकें", search: "कोई शब्द खोजें",
    hint: "किसी शब्द को हाइलाइट करने के लिए उसे टाइप करें या कॉल में बोलें।",
    waiting: "स्क्रीन पढ़ी जा रही है…", busy: "रीडर व्यस्त है। थोड़ी देर में फिर कोशिश करें।",
    unavailable: "स्क्रीन पढ़ना उपलब्ध नहीं।", expired: "पढ़ना ख़त्म हुआ।", none: "कोई मेल नहीं",
  },
};

export function ReadingControls({ reading, toggle, toggleVision, query, edit }: { reading: Reading; toggle: () => void; toggleVision: () => void; query: string; edit: (s: string) => void }) {
  const t = copy[useLocale()];
  if (reading.state !== "active" && reading.state !== "available") return <span className="viewer-hint relay-reading" role="status">{t[reading.state]}</span>;
  const active = reading.state === "active";
  const scene = active ? reading.scene : undefined;
  return <div className="relay-reading">
    <button type="button" className="btn btn-small" aria-pressed={active} onClick={toggle} title={t.hint}>{active ? t.stop : t.start}</button>
    {active && <>
      <input className="input" type="search" autoComplete="off" spellCheck={false} aria-label={t.search} placeholder={t.search} maxLength={100} value={query} onChange={e => edit(e.target.value)} style={{ width: "min(12em, 60vw)" }} />
      {reading.visionAvailable && <button type="button" className="btn btn-small" aria-pressed={!!reading.vision}
        onClick={toggleVision}>{reading.vision ? t.stopVision : t.describe}</button>}
      {reading.visionError && <span className="viewer-error" role="status">{t.noVision}</span>}
      {scene && <span className="viewer-hint" title={String(scene.regions)}>
        <span aria-hidden="true" className={scene.state === "changed" ? "dot-inline dot-live" : "dot-inline"} />
        {t[scene.state]}
      </span>}
      {(scene?.description || scene?.target) && <span role="status" style={{ maxWidth: "100%", overflowWrap: "anywhere", fontSize: 13 }}>
        {scene.description}{scene.description && scene.target && " · "}{scene.target && <strong>{scene.target}</strong>}
      </span>}
      <span className="viewer-hint relay-reading-help" role="status">{!reading.boxes ? t.waiting : query.trim() && !matchedWords(reading.boxes, query, "").length ? t.none : t.hint}</span>
    </>}
  </div>;
}

/** Position highlights against the rendered picture, not the padded viewer or the physical desktop. */
export function ReadingPicture({ src, alt, reading, query, botId, hosts }: {
  src: string; alt: string; reading?: Reading; query: string; botId: string; hosts: AnnotationHosts;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<PictureSize | null>(null);
  const caption = useStore(s => readingCaption(s.call, botId));
  const last = useRef(caption?.id); // never replay the line already visible at opt-in
  const [speech, setSpeech] = useState("");
  useLayoutEffect(() => {
    if (!reading || !caption || last.current === caption.id) {
      last.current = caption?.id;
      setSpeech(""); return;
    }
    last.current = caption.id;
    setSpeech(caption.text.slice(-160));
    const timer = window.setTimeout(() => setSpeech(""), 3000);
    return () => window.clearTimeout(timer);
  }, [caption, reading?.id]);
  useLayoutEffect(() => {
    const img = ref.current, stage = img?.parentElement;
    if (!img || !stage) return;
    const measure = () => {
      if (!img.naturalWidth || !img.naturalHeight) return;
      const scale = Math.min(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
      const width = img.naturalWidth * scale, height = img.naturalHeight * scale;
      setSize({ left: img.offsetLeft + (img.clientWidth - width) / 2, top: img.offsetTop + (img.clientHeight - height) / 2, scale, width, height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(img); observer.observe(stage); img.addEventListener("load", measure); measure();
    return () => { observer.disconnect(); img.removeEventListener("load", measure); };
  }, []);
  const words = reading?.boxes ? matchedWords(reading.boxes, query, speech) : [];
  const cue = cueFor(query.trim() || speech);
  return <>
    <img ref={ref} className="relay-frame" src={src} alt={alt} />
    {size && cue && words.length > 0 && <WordCues kind={cue} words={words} size={size} />}
    {size && !cue && words.map((w, i) => <span aria-hidden="true" key={i} style={{
      pointerEvents: "none", position: "absolute", left: size.left + size.scale * w.x, top: size.top + size.scale * w.y,
      width: size.scale * w.w, height: size.scale * w.h, borderRadius: 3, background: "rgba(246,205,88,.24)",
      outline: "2px solid #f6cd58", outlineOffset: 2, boxShadow: "0 0 0 5px rgba(0,0,0,.4)",
    }} />)}
    {size && size.width > 0 && size.height > 0 && <RelayAnnotations hosts={hosts} size={size} />}
  </>;
}
