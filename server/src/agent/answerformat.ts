/** A narrow output constraint for an explicit, standalone request. It cannot grant an action,
 * supply an answer or validate the substance of a plan. The caller decides how to handle a mismatch. */
export interface AnswerFormat {
  readonly instruction: string;
  accepts(reply: string): boolean;
}

// Require the imperative, the type of list and the count together. A loose mention of steps
// or weekdays in a conversation, a question or a request to edit someone else's text is insufficient.
const patterns = [
  {
    locale: "fr",
    plan: /^(?:donne|fais|propose|prépare|rédige|écris|crée)(?:-moi)? (?:un |le )?plan (?:numéroté (?:en|de|à) (?:exactement )?\d+ étapes|(?:en|de|à) (?:exactement )?\d+ étapes numérotées)\b/u,
    days: /^(?:liste|énumère|donne|écris)(?:-moi)? (?:les )?\d+ jours(?: distincts)? de la semaine(?: en français)?,? un(?: jour)? par ligne(?:,? (?:rien d'autre|sans autre texte))?$/u,
  },
  {
    locale: "en",
    plan: /^(?:please )?(?:give|make|write|create|provide|draft)(?: me)? (?:a |the )?(?:\d+[- ]step numbered plan|numbered (?:\d+[- ]step plan|plan (?:with|in|of) (?:exactly )?\d+ steps)|plan (?:with|in|of) (?:exactly )?\d+ numbered steps)\b/u,
    days: /^(?:please )?(?:list|give|name|write)(?: me)? (?:the )?\d+ (?:distinct )?days of the week(?: in english)?,? one(?: day)? per line(?:,? (?:nothing else|no other text))?$/u,
  },
  {
    locale: "es",
    plan: /^(?:da|dame|escribe|crea|prepara|propón) (?:un |el )?plan (?:de|en|con) (?:exactamente )?\d+ pasos numerados\b/u,
    days: /^(?:enumera|lista|dime|escribe) (?:los )?\d+ días de la semana(?: en español)?,? un(?:o| día) por línea(?:,? nada más)?$/u,
  },
  {
    locale: "de",
    plan: /^(?:gib|erstelle|schreibe|entwirf)(?: mir)? (?:einen |den )?plan mit (?:genau )?\d+ nummerierten schritten\b/u,
    days: /^(?:nenne|liste|schreibe)(?: mir)? (?:die )?\d+ wochentage(?: auf deutsch)?,? einen(?: tag)? pro zeile(?:,? sonst nichts)?$/u,
  },
  {
    locale: "it",
    plan: /^(?:dai|dammi|scrivi|prepara|crea) (?:un |il )?piano (?:in|di|con) (?:esattamente )?\d+ (?:passi|passaggi) numerati\b/u,
    days: /^(?:elenca|scrivi|indica) (?:i )?\d+ giorni della settimana(?: in italiano)?,? un(?:o| giorno) per riga(?:,? nient'altro)?$/u,
  },
  {
    locale: "pt",
    plan: /^(?:dê|faça|crie|escreva|prepare)(?:-me)? (?:um |o )?plano (?:em|de|com) (?:exatamente )?\d+ passos numerados\b/u,
    days: /^(?:liste|enumere|escreva) (?:os )?\d+ dias da semana(?: em português)?,? um(?: dia)? por linha(?:,? nada mais)?$/u,
  },
  {
    locale: "zh",
    plan: /^(?:请)?(?:给出|写出|制定|列出|提供)(?:一个)?(?:包含|包括|分为|有)?(?:恰好)?\d+个?编号步骤的?计划/u,
    days: /^(?:请)?(?:用中文)?(?:列出|写出|列举)一周(?:中|的)?\d+天,?每行一(?:个|天)(?:,?(?:不要别的内容|不要其他内容|仅此而已))?$/u,
  },
];

const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase().replaceAll("’", "'");
const linesOf = (s: string) => normalize(s).split(/\r\n|[\r\n\u2028\u2029]/u).map(line => line.trim());

function planFormat(count: number): AnswerFormat {
  return {
    instruction: `Write exactly ${count} distinct steps, one per line. Number them consecutively from 1 to ${count} with a period and a space. No other lines.`,
    accepts(reply) {
      const lines = linesOf(reply).filter(Boolean); // blank lines between the steps are only layout
      if (lines.length !== count) return false;
      const seen = new Set<string>();
      for (const [i, line] of lines.entries()) {
        const step = /^(\d+)[.)、]\s*(.+)$/u.exec(line.replaceAll("**", ""));
        if (!step || step[1] !== String(i + 1) || /(?:^|\s)\d+[.)、](?!\d)/u.test(step[2])) return false;
        const text = step[2].replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        if (!/\p{L}.*\p{L}/u.test(text) || seen.has(text)) return false;
        seen.add(text);
      }
      return true;
    },
  };
}

function weekdayFormat(count: number, locale: string): AnswerFormat {
  const names = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const index = new Map<string, number>();
  for (let day = 1; day <= 7; day++) {
    const name = normalize(names.format(Date.UTC(2024, 0, day)));
    index.set(name, day);
    if (locale === "pt") index.set(name.replace(/-feira$/, ""), day);
    if (locale === "zh") {
      index.set(name.replace("星期", "周"), day);
      if (name === "星期日") { index.set("星期天", day); index.set("周天", day); }
    }
  }
  return {
    instruction: `Give exactly ${count} distinct day names in the requested language, one per line. No numbers, bullets or other text.`,
    accepts(reply) {
      const lines = linesOf(reply);
      return lines.length === count && lines.every(line => index.has(line)) && new Set(lines.map(line => index.get(line))).size === count;
    },
  };
}

export function answerFormat(request: string): AnswerFormat | null {
  if (!request || request.length > 500 || /[?？\r\n\u2028\u2029`"“”«»;；]/u.test(request)) return null;
  const text = normalize(request).replace(/\s+/gu, " ").replace(/[.!。]$/u, "");
  const numbers = text.match(/\d+/g);
  if (numbers?.length !== 1 || numbers[0].startsWith("0")) return null;
  const count = Number(numbers[0]);
  if (count < 2 || count > 30) return null;
  for (const rule of patterns) {
    const prompt = rule.locale === "zh" ? text.replaceAll(" ", "") : text;
    if (count <= 7 && rule.days.test(prompt)) return weekdayFormat(count, rule.locale);
    const head = rule.plan.exec(prompt);
    if (!head) continue;
    // A second output, an alternative or an external action needs normal interpretation.
    const tail = prompt.slice(head[0].length);
    if ((rule.locale === "it" || rule.locale === "es") && /\bo\b/u.test(tail)) return null;
    if (/\b(?:or|ou|oder|unless|sauf|mais|but|instead|sinon|then|puis|luego|dann|poi|depois|not|pas|nicht|non|não|send|envoie|publish|publie|optional|environ|approximately)\b/u.test(tail)) return null;
    if (/(?<!\p{L})(?:tableau|table|tabla|tabelle|tabella|tabela|json|csv|paragraphe|paragraph|résumé|summary|introduction|conclusion|ignore)(?!\p{L})/u.test(tail)) return null;
    // Details, explanations or sub-points do not fit on one line per step.
    if (/(?<!\p{L})(?:d[ée]tail|expli[cq]|expla|sous-|sub-?(?:p|s)|d[ée]velopp|descri|beschreib|detall|detalh|dettagl|erkl[äa]r|ausführ|unter(?:punkt|schritt)|spieg|sotto|bullet)/u.test(tail)) return null;
    if (/(?:详|细节|解释|说明|子步骤|要点)/u.test(tail)) return null;
    if (/(?:或者|如果|然后|发送|发布|大约|表格|总结)/u.test(tail)) return null;
    return planFormat(count);
  }
  return null;
}
