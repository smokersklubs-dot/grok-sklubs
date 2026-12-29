import { cjkCount } from "./cjk.js";

/**
 * How hard a person's message looks: "easy", "hard" or "normal" (no model call: words, length, files). The words are in
 * the 7 languages of the app (I02, measured by server/eval). WEAK words (« code », « report », « plan »…) also name simple
 * things (« le code du wifi », "send me the report"): they only count in a longer message. A Chinese character counts as
 * three letters, about the weight of a word.
 */
const STRONG = /(?<![\p{L}])(analy[sz]|anali[sz]|analis|analys|analizz|compar|vergleich|confront|strat[ée]g|estrateg|architect|arquitect|architekt|architett|refactor|debug|d[ée]bogue|depur|programm|optimi[sz]|optimier|ottimizz|otimiz|audit|contrat|contract|vertrag|contratt|juridique|jur[ií]dic|legal|research|recherche|investig|pesquis|ricerca|d[ée]montre|prove|script|bug|traceback|exception|keyerror|stacktrace)/iu;
const WEAK = /(?<![\p{L}])(code|c[oó]digo|codice|program|rapport|report|informe|bericht|relat[oó]rio|plan(?:ifie|ning|ifica|ej|ea)|fix|fehler|error)/iu;
const STRONG_ZH = /分析|比较|对比|策略|架构|重构|调试|程序|研究|规划|优化|审计|合同|法律|修复|脚本|报错|崩溃|代码/;
export function difficultyOf(text: string, files = 0): "easy" | "normal" | "hard" {
  const t = String(text ?? "").trim();
  const lines = t.split(/\n+/).filter((l) => l.trim()).length;
  const size = t.length + 2 * cjkCount(t);
  const strong = STRONG.test(t) || STRONG_ZH.test(t);
  if (files > 0 || size > 600 || lines > 6 || ((strong || WEAK.test(t)) && size > 60)) return "hard";
  if (size <= 80 && lines <= 1 && !strong) return "easy";
  return "normal";
}

/** No provider call or model switch: infer an effort from the incoming request. */
export function automaticEffort(text: string, files = 0): "low" | "medium" | "high" | "xhigh" {
  const size = text.length + 2 * cjkCount(text);
  if (files >= 3 || size > 6000) return "xhigh";
  const difficulty = difficultyOf(text, files);
  return difficulty === "easy" ? "low" : difficulty === "hard" ? "high" : "medium";
}
