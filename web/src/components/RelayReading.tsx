import { useLayoutEffect, useRef, useState } from "react";
import { useLocale } from "../i18n";
import { matchedWords, readingCaption, type Reading, type WordBox } from "../lib/relayReading";
import { useStore } from "../store";

const copy = {
  fr: {
    start: "Repérer le texte sur le serveur · 90 s", stop: "Arrêter la lecture", search: "Mot à repérer",
    hint: "Saisis un mot ou prononce-le en appel pour le surligner.",
    waiting: "Lecture de l’écran…", busy: "Lecture déjà en cours. Réessaie dans un instant.",
    unavailable: "Lecture de l’écran indisponible.", expired: "Lecture terminée.", none: "Aucune correspondance",
  },
  en: {
    start: "Find text on server · 90s", stop: "Stop reading", search: "Find a word",
    hint: "Type a word or say it on a call to highlight it.",
    waiting: "Reading screen…", busy: "Reader busy. Try again shortly.",
    unavailable: "Screen reading unavailable.", expired: "Reading ended.", none: "No matches",
  },
  es: {
    start: "Buscar texto en el servidor · 90 s", stop: "Detener lectura", search: "Buscar una palabra",
    hint: "Escribe o pronuncia una palabra en la llamada para resaltarla.",
    waiting: "Leyendo pantalla…", busy: "Lector ocupado. Vuelve a intentarlo en breve.",
    unavailable: "Lectura no disponible.", expired: "Lectura terminada.", none: "Sin coincidencias",
  },
  de: {
    start: "Text auf dem Server suchen · 90 s", stop: "Lesen beenden", search: "Wort suchen",
    hint: "Ein Wort eintippen oder im Anruf sagen, um es hervorzuheben.",
    waiting: "Bildschirm wird gelesen…", busy: "Leser belegt. Bitte gleich erneut versuchen.",
    unavailable: "Lesen nicht verfügbar.", expired: "Lesen beendet.", none: "Keine Treffer",
  },
  it: {
    start: "Cerca testo sul server · 90 s", stop: "Interrompi lettura", search: "Cerca una parola",
    hint: "Scrivi una parola o pronunciala durante la chiamata per evidenziarla.",
    waiting: "Lettura schermo…", busy: "Lettore occupato. Riprova tra poco.",
    unavailable: "Lettura non disponibile.", expired: "Lettura terminata.", none: "Nessun risultato",
  },
  pt: {
    start: "Buscar texto no servidor · 90 s", stop: "Parar leitura", search: "Buscar palavra",
    hint: "Digite ou diga uma palavra na chamada para realçá-la.",
    waiting: "Lendo tela…", busy: "Leitor ocupado. Tente de novo em breve.",
    unavailable: "Leitura indisponível.", expired: "Leitura encerrada.", none: "Sem resultados",
  },
  zh: {
    start: "在服务器上识别文字 · 90 秒", stop: "停止识别", search: "查找词语",
    hint: "输入词语或在通话中说出词语即可高亮显示。",
    waiting: "正在识别屏幕文字…", busy: "识别服务繁忙，请稍后再试。",
    unavailable: "文字识别不可用。", expired: "识别已结束。", none: "无匹配结果",
  },
};

export function ReadingControls({ reading, toggle, query, edit }: { reading: Reading; toggle: () => void; query: string; edit: (s: string) => void }) {
  const t = copy[useLocale()];
  if (reading.state !== "active" && reading.state !== "available") return <span className="viewer-hint" role="status">{t[reading.state]}</span>;
  const active = reading.state === "active";
  return <>
    <button type="button" className="btn btn-small" aria-pressed={active} onClick={toggle} title={t.hint}>{active ? t.stop : t.start}</button>
    {active && <>
      <input className="input" type="search" autoComplete="off" spellCheck={false} aria-label={t.search} placeholder={t.search} maxLength={100} value={query} onChange={e => edit(e.target.value)} style={{ width: "min(12em, 60vw)" }} />
      <span className="viewer-hint" role="status">{!reading.boxes ? t.waiting : query.trim() && !matchedWords(reading.boxes, query, "").length ? t.none : t.hint}</span>
    </>}
  </>;
}

/** Position highlights against the rendered picture, not the padded viewer or the physical desktop. */
export function ReadingPicture({ src, alt, boxes, query, botId }: { src: string; alt: string; boxes?: WordBox[]; query: string; botId: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<{ left: number; top: number; scale: number } | null>(null);
  const caption = useStore(s => readingCaption(s.call, botId));
  const last = useRef(caption?.id); // never replay the line already visible at opt-in
  const [speech, setSpeech] = useState("");
  useLayoutEffect(() => {
    if (!caption || last.current === caption.id) { setSpeech(""); return; }
    last.current = caption.id;
    setSpeech(caption.text.slice(-160));
    const timer = window.setTimeout(() => setSpeech(""), 3000);
    return () => window.clearTimeout(timer);
  }, [caption]);
  useLayoutEffect(() => {
    const img = ref.current, stage = img?.parentElement;
    if (!img || !stage) return;
    const measure = () => {
      if (!img.naturalWidth || !img.naturalHeight) return;
      const scale = Math.min(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
      setSize({ left: img.offsetLeft + (img.clientWidth - img.naturalWidth * scale) / 2, top: img.offsetTop + (img.clientHeight - img.naturalHeight * scale) / 2, scale });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(img); observer.observe(stage); img.addEventListener("load", measure); measure();
    return () => { observer.disconnect(); img.removeEventListener("load", measure); };
  }, []);
  return <>
    <img ref={ref} className="relay-frame" src={src} alt={alt} />
    {size && boxes && matchedWords(boxes, query, speech).map((w, i) => <span aria-hidden="true" key={i} style={{
      pointerEvents: "none", position: "absolute", left: size.left + size.scale * w.x, top: size.top + size.scale * w.y,
      width: size.scale * w.w, height: size.scale * w.h, borderRadius: 3, background: "rgba(246,205,88,.24)",
      outline: "2px solid #f6cd58", outlineOffset: 2, boxShadow: "0 0 0 5px rgba(0,0,0,.4)",
    }} />)}
  </>;
}
