import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "../i18n";
import { fractionIn } from "../lib/remarks";
import { arrowPath, extendMark, finishMark, keyboardPoint, MAX_MARKS, type Mark, type Point, type Tool } from "../lib/relayAnnotations";
import type { WordBox } from "../lib/relayReading";

const copy = {
  fr: ["Annoter", "Terminer", "Outil", "Flèche", "Cercle", "Crayon", "Note", "Texte de la note", "Annuler le tracé", "Tout effacer", "Annotations locales. Glisse sur l’image ou utilise les flèches et Entrée pour commencer et terminer."],
  en: ["Annotate", "Done", "Tool", "Arrow", "Circle", "Pen", "Note", "Note text", "Undo annotation", "Clear all", "Local annotations. Drag on the image or use the arrow keys and Enter to start and finish."],
  es: ["Anotar", "Listo", "Herramienta", "Flecha", "Círculo", "Lápiz", "Nota", "Texto de la nota", "Deshacer trazo", "Borrar todo", "Anotaciones locales. Arrastra en la imagen o usa las flechas e Intro para empezar y terminar."],
  de: ["Markieren", "Fertig", "Werkzeug", "Pfeil", "Kreis", "Stift", "Notiz", "Notiztext", "Rückgängig", "Alle löschen", "Lokale Markierungen. Auf dem Bild ziehen oder mit Pfeiltasten und Eingabe anfangen und beenden."],
  it: ["Annota", "Fine", "Strumento", "Freccia", "Cerchio", "Penna", "Nota", "Testo della nota", "Annulla tratto", "Cancella tutto", "Annotazioni locali. Trascina sull’immagine o usa le frecce e Invio per iniziare e finire."],
  pt: ["Anotar", "Concluir", "Ferramenta", "Seta", "Círculo", "Caneta", "Nota", "Texto da nota", "Desfazer traço", "Limpar tudo", "Anotações locais. Arraste na imagem ou use as setas e Enter para começar e terminar."],
  zh: ["标注", "完成", "工具", "箭头", "圆圈", "画笔", "便签", "便签内容", "撤销笔画", "全部清除", "仅在本地标注。拖动画面或使用方向键和回车键开始及结束。"],
  ja: ["注釈", "完了", "ツール", "矢印", "円", "ペン", "メモ", "メモの内容", "描画を取り消す", "すべて消去", "注釈はこの端末だけに残ります。画像の上をドラッグするか、矢印キーと Enter で開始と終了を操作します。"],
  ar: ["تعليق", "تم", "الأداة", "سهم", "دائرة", "قلم", "ملاحظة", "نص الملاحظة", "التراجع عن الرسم", "مسح الكل", "تعليقات محلية. اسحب على الصورة أو استخدم الأسهم وEnter للبدء والإنهاء."],
  hi: ["निशान लगाएँ", "हो गया", "टूल", "तीर", "वृत्त", "पेन", "नोट", "नोट का टेक्स्ट", "निशान पूर्ववत करें", "सब मिटाएँ", "लोकल एनोटेशन। इमेज पर ड्रैग करें या शुरू और ख़त्म करने के लिए ऐरो कुंजियाँ और Enter इस्तेमाल करें।"],
};

export type PictureSize = { left: number; top: number; width: number; height: number; scale: number };
export interface AnnotationHosts { action: HTMLElement | null; tools: HTMLElement | null }
const ink = "#f6cd58";
const shadow = "drop-shadow(0 1px 2px #121115) drop-shadow(0 0 1px #121115)";

function Shape({ mark, width, height }: { mark: Mark; width: number; height: number }) {
  const points = mark.points.map(p => ({ x: width * p.x, y: height * p.y }));
  const [a, b = a] = points;
  if (mark.tool === "label") {
    const text = mark.label?.trim();
    if (!text) return null;
    const w = Math.min(width, 16 + Array.from(text).reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 14 : 9), 0));
    const x = Math.max(0, Math.min(a.x, width - w)), y = Math.max(0, Math.min(a.y, height - 24));
    return <g transform={`translate(${x},${y})`} stroke="none">
      <rect width={w} height={24} rx={6} fill={ink} />
      <text x={8} y={17} fill="#121115" fontSize={14} fontWeight={650} textLength={Math.max(1, w - 16)} lengthAdjust="spacingAndGlyphs">{text}</text>
    </g>;
  }
  if (mark.tool === "circle") return <ellipse cx={(a.x+b.x)/2} cy={(a.y+b.y)/2} rx={Math.max(4, Math.abs(a.x-b.x)/2)} ry={Math.max(4, Math.abs(a.y-b.y)/2)} />;
  if (mark.tool === "arrow") return <path d={arrowPath(a, b)} />;
  return <polyline points={points.map(p => `${p.x},${p.y}`).join(" ")} />;
}

/** Only an explicit user cue chooses the mark. Its geometry comes from the current frame's word boxes. */
export function WordCues({ kind, words, size }: { kind: "circle" | "arrow"; words: WordBox[]; size: PictureSize }) {
  return <svg aria-hidden="true" style={{ ...position(size), pointerEvents: "none", filter: shadow }}
    stroke={ink} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round">
    {words.slice(0, 6).map((w, i) => {
      const x = (w.x + w.w / 2) * size.scale, y = (w.y + w.h / 2) * size.scale;
      const rx = w.w * size.scale / 2 + 6, ry = w.h * size.scale / 2 + 5;
      if (kind === "circle") return <ellipse key={i} data-cue="circle" cx={x} cy={y} rx={rx} ry={ry} />;
      const dx = x > size.width / 2 ? -1 : 1, dy = y > size.height / 2 ? -1 : 1;
      const b = { x: x + dx * rx * 0.6, y: y + dy * ry };
      return <path key={i} data-cue="arrow" d={arrowPath({ x: b.x + dx * 36, y: b.y + dy * 36 }, b)} />;
    })}
  </svg>;
}

// The stage centers its image. Keep the SVG on that same center during toolbar
// reflow, even before ResizeObserver delivers the next picture measurement.
const position = ({ width, height }: PictureSize) => ({ position: "absolute" as const, inset: 0, margin: "auto", width, height });

/** Mounted only on the active viewer. The drawing state cannot send a message or invoke remote input. */
export function RelayAnnotations({ hosts, size }: { hosts: AnnotationHosts; size: PictureSize }) {
  const [start, done, tools, arrow, circle, pen, label, placeholder, undo, clear, help] = copy[useLocale()];
  const [active, activate] = useState(false);
  const [tool, select] = useState<Tool>("arrow");
  const [text, edit] = useState("");
  const [marks, setMarks] = useState<Mark[]>([]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const pointer = useRef<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const reset = () => { pointer.current = null; setDraft(null); setCursor(null); };
  const clean = () => { reset(); setMarks([]); edit(""); };
  const begin = (p: Point) => {
    if (tool === "label" && !text.trim()) { input.current?.focus(); return; }
    setDraft({ tool, points: [p], label: tool === "label" ? text : undefined });
  };
  const finish = (stroke: Mark) => {
    const mark = finishMark(stroke);
    if (mark) setMarks(prev => [...prev, mark].slice(-MAX_MARKS));
    setDraft(null);
  };
  const point = (e: PointerEvent<SVGSVGElement>) => fractionIn(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (pointer.current !== null || e.altKey || e.ctrlKey || e.metaKey) return;
    const p = cursor ?? { x: 0.5, y: 0.5 };
    if (e.key.startsWith("Arrow")) {
      const q = keyboardPoint(p, e.key, e.shiftKey);
      setCursor(q);
      if (draft) setDraft(extendMark(draft, q));
    } else if (e.key === "Enter" || e.key === " ") {
      if (!e.repeat) {
        if (draft) finish(draft);
        else if (tool === "label" && text.trim()) finish({ tool, points: [p], label: text });
        else begin(p);
      }
    } else return;
    e.preventDefault(); e.stopPropagation();
  };
  if (!hosts.action || !hosts.tools) return null;
  return <>
    {createPortal(<button type="button" className="btn btn-small" aria-pressed={active} title={help}
      onClick={() => { clean(); activate(!active); }}>{active ? done : start}</button>, hosts.action)}
    {active && createPortal(<div role="group" aria-label={start} title={help}>
      <select aria-label={tools} className="btn btn-small" value={tool} style={{ colorScheme: "dark" }}
        onChange={e => { reset(); select(e.target.value as Tool); }}>
        <option value="arrow">{arrow}</option><option value="circle">{circle}</option>
        <option value="pen">{pen}</option><option value="label">{label}</option>
      </select>
      {tool === "label" && <input ref={input} className="input" type="text" autoComplete="off" maxLength={32} placeholder={placeholder}
        aria-label={placeholder} value={text} onChange={e => edit(e.target.value)} style={{ width: "min(12em, 60vw)" }} />}
      <button type="button" className="btn btn-small" disabled={!draft && !marks.length}
        onClick={() => { if (!draft) setMarks(m => m.slice(0, -1)); reset(); }}>{undo}</button>
      <button type="button" className="btn btn-small" disabled={!draft && !marks.length && !text} onClick={clean}>{clear}</button>
    </div>, hosts.tools)}
    {active && <svg data-relay-annotations="" tabIndex={0} role="application" aria-label={help}
      style={{ ...position(size), cursor: "crosshair", userSelect: "none", touchAction: "none" }}
      stroke={ink} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round"
      onKeyDown={key} onFocus={() => { if (pointer.current === null) setCursor({ x: 0.5, y: 0.5 }); }}
      onBlur={() => { if (pointer.current === null) reset(); }}
      onPointerDown={e => {
        if (pointer.current !== null || !e.isPrimary || e.button !== 0) return;
        const p = point(e); if (!p) return;
        e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
        pointer.current = e.pointerId; setCursor(null); begin(p);
      }}
      onPointerMove={e => {
        if (pointer.current !== e.pointerId) return;
        const p = point(e);
        if (p) setDraft(stroke => stroke && extendMark(stroke, p));
      }}
      onPointerUp={e => {
        if (pointer.current !== e.pointerId) return;
        const p = point(e); if (draft && p) finish(extendMark(draft, p));
        reset();
      }}
      onPointerCancel={e => { if (pointer.current === e.pointerId) reset(); }}
      onLostPointerCapture={e => { if (pointer.current === e.pointerId) reset(); }}>
      <g pointerEvents="none" style={{ filter: shadow }}>
        {marks.map((mark, i) => <g key={i} data-mark={mark.tool}><Shape mark={mark} {...size} /></g>)}
        {draft && <Shape mark={draft} {...size} />}
        {cursor && <circle cx={cursor.x * size.width} cy={cursor.y * size.height} r={5} stroke="#121115" fill={ink} />}
      </g>
    </svg>}
  </>;
}
