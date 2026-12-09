import type { Context, Hono } from "hono";
import { RateWindow } from "./hardening.js";
import { isOperator } from "./hosted.js";
import { keyQuotas } from "./keyquota.js";
import { byLocale, type LocaleTexts } from "./lang/index.js";
import { GroupError, modelGroups } from "./modelgroups.js";
import type { ModelGroupsList } from "./modelgrouptypes.js";
import { fail } from "./routeinput.js";
import type { Locale } from "./shared.js";
import type { UserRecord } from "./store.js";
import { usageKeys } from "./usagekeys.js";

/**
 * Routes of the named model groups (modelgroups.ts), the quota gauge per key (keyquota.ts) and the usage by key
 * (usagekeys.ts), behind the session:
 *   GET    /model-groups          the operator: every group (editable); anyone else: the groups they may choose
 *   PUT    /model-groups/:name    { rule, members[], free?, freeDefault? } — the operator only (403 otherwise)
 *   DELETE /model-groups/:name    the operator only
 *   GET    /model-quota           the gauges of the account's own keys (?fresh=1 reads them again, at most 6 a minute)
 *   GET    /usage/keys            this month's calls by model and key, and the model switches
 * A group holds model names only (no key, no account): seeing one reveals nothing of anyone.
 */
type E = { Variables: { user: UserRecord } };
const fresh = new RateWindow(6, 60_000);

const ONLY_OPERATOR: LocaleTexts<string> = {
  fr: "Seul l'opérateur de ce serveur peut modifier les groupes de modèles.", en: "Only the operator of this server can change model groups.",
  es: "Solo el operador de este servidor puede cambiar los grupos de modelos.", de: "Nur der Betreiber dieses Servers kann Modellgruppen ändern.",
  it: "Solo l'operatore di questo server può modificare i gruppi di modelli.", pt: "Só o operador deste servidor pode alterar os grupos de modelos.", zh: "只有本服务器的运营者可以修改模型组。",
  ja: "モデルグループを変更できるのは、このサーバーの運営者だけです。", ar: "مشغّل هذا الخادم وحده يستطيع تغيير مجموعات النماذج.", hi: "सिर्फ़ इस सर्वर का ऑपरेटर मॉडल ग्रुप बदल सकता है।",
};
const NOT_FOUND: LocaleTexts<string> = {
  fr: "Ce groupe n'existe pas.", en: "That group does not exist.", es: "Ese grupo no existe.", de: "Diese Gruppe gibt es nicht.",
  it: "Questo gruppo non esiste.", pt: "Esse grupo não existe.", zh: "该组不存在。",
  ja: "そのグループは存在しません。", ar: "هذه المجموعة غير موجودة.", hi: "यह ग्रुप मौजूद नहीं है।",
};
/** The errors of modelgroups.ts (English is the key). */
const ERRORS: Record<string, Partial<Record<Locale, string>>> = {
  "A group name is 1 to 40 lowercase letters, digits, dots, dashes or underscores (for example « gratuit-solide »).": {
    fr: "Le nom d'un groupe fait 1 à 40 caractères : minuscules, chiffres, points, tirets (par exemple « gratuit-solide »).",
    es: "El nombre de un grupo tiene de 1 a 40 caracteres: minúsculas, cifras, puntos o guiones (por ejemplo « gratuit-solide »).",
    de: "Ein Gruppenname hat 1 bis 40 Zeichen: Kleinbuchstaben, Ziffern, Punkte oder Bindestriche (zum Beispiel « gratuit-solide »).",
    it: "Il nome di un gruppo ha da 1 a 40 caratteri: minuscole, cifre, punti o trattini (per esempio « gratuit-solide »).",
    pt: "O nome de um grupo tem de 1 a 40 caracteres: minúsculas, algarismos, pontos ou hífens (por exemplo « gratuit-solide »).",
    zh: "组名为 1 到 40 个字符：小写字母、数字、点或连字符（例如「gratuit-solide」）。",
    ja: "グループ名は1〜40文字：小文字、数字、ドット、ハイフン（例：「gratuit-solide」）。",
    ar: "اسم المجموعة من 1 إلى 40 حرفًا: أحرف صغيرة أو أرقام أو نقاط أو شرطات (مثلًا « gratuit-solide »).",
    hi: "ग्रुप का नाम 1 से 40 अक्षरों का होता है: छोटे अक्षर, अंक, डॉट या डैश (जैसे « gratuit-solide »)।",
  },
  "Choose how the group picks its model: in order, taking turns, free first or cheapest first.": {
    fr: "Choisis comment le groupe prend son modèle : dans l'ordre, à tour de rôle, gratuit d'abord ou le moins cher d'abord.",
    es: "Elige cómo el grupo escoge su modelo: en orden, por turnos, gratis primero o el más barato primero.",
    de: "Wähle, wie die Gruppe ihr Modell nimmt: der Reihe nach, abwechselnd, kostenlose zuerst oder günstigste zuerst.",
    it: "Scegli come il gruppo prende il suo modello: in ordine, a turno, gratis prima o il più economico prima.",
    pt: "Escolha como o grupo escolhe o modelo: em ordem, revezando, grátis primeiro ou o mais barato primeiro.",
    zh: "选择组如何挑选模型：按顺序、轮流、免费优先或最便宜优先。",
    ja: "グループがモデルを選ぶ方法を選んでください：順番、交代、無料を優先、いちばん安いものを優先。",
    ar: "اختر كيف تختار المجموعة نموذجها: بالترتيب، أو بالتناوب، أو المجاني أولًا، أو الأرخص أولًا.",
    hi: "चुनें कि ग्रुप अपना मॉडल कैसे चुने: क्रम से, बारी-बारी, पहले फ़्री या पहले सबसे सस्ता।",
  },
  "Add at least one model to the group.": { fr: "Ajoute au moins un modèle au groupe.", es: "Añade al menos un modelo al grupo.", de: "Füge der Gruppe mindestens ein Modell hinzu.", it: "Aggiungi almeno un modello al gruppo.", pt: "Adicione pelo menos um modelo ao grupo.", zh: "请至少向组中添加一个模型。", ja: "グループにモデルを1つ以上追加してください。", ar: "أضف نموذجًا واحدًا على الأقل إلى المجموعة.", hi: "ग्रुप में कम से कम एक मॉडल जोड़ें।" },
  "A group holds at most 5 models.": { fr: "Un groupe contient au plus 5 modèles.", es: "Un grupo tiene como máximo 5 modelos.", de: "Eine Gruppe enthält höchstens 5 Modelle.", it: "Un gruppo contiene al massimo 5 modelli.", pt: "Um grupo tem no máximo 5 modelos.", zh: "一个组最多包含 5 个模型。", ja: "1つのグループに入れられるモデルは5つまでです。", ar: "تضم المجموعة 5 نماذج على الأكثر.", hi: "एक ग्रुप में ज़्यादा से ज़्यादा 5 मॉडल होते हैं।" },
  "A group holds models only (no group inside a group).": { fr: "Un groupe ne contient que des modèles (pas de groupe dans un groupe).", es: "Un grupo solo contiene modelos (ningún grupo dentro de otro).", de: "Eine Gruppe enthält nur Modelle (keine Gruppe in einer Gruppe).", it: "Un gruppo contiene solo modelli (nessun gruppo dentro un gruppo).", pt: "Um grupo só contém modelos (nenhum grupo dentro de outro).", zh: "组只能包含模型（组内不能再有组）。", ja: "グループに入れられるのはモデルだけです（グループの中にグループは入れられません）。", ar: "تضم المجموعة نماذج فقط (لا مجموعة داخل مجموعة).", hi: "ग्रुप में सिर्फ़ मॉडल होते हैं (ग्रुप के अंदर ग्रुप नहीं)।" },
  "A free group may only hold free models (openrouter/free or a « :free » model): never a paid one.": {
    fr: "Un groupe gratuit ne peut contenir que des modèles gratuits (openrouter/free ou un modèle « :free ») : jamais un modèle payant.",
    es: "Un grupo gratuito solo puede contener modelos gratuitos (openrouter/free o un modelo « :free »): nunca uno de pago.",
    de: "Eine kostenlose Gruppe darf nur kostenlose Modelle enthalten (openrouter/free oder ein « :free »-Modell): nie ein kostenpflichtiges.",
    it: "Un gruppo gratuito può contenere solo modelli gratuiti (openrouter/free o un modello « :free »): mai uno a pagamento.",
    pt: "Um grupo gratuito só pode conter modelos gratuitos (openrouter/free ou um modelo « :free »): nunca um pago.",
    zh: "免费组只能包含免费模型（openrouter/free 或「:free」模型）：绝不包含付费模型。",
    ja: "無料グループに入れられるのは無料モデル（openrouter/free または「:free」モデル）だけです。有料モデルは入れられません。",
    ar: "لا يمكن للمجموعة المجانية أن تضم إلا نماذج مجانية (openrouter/free أو نموذج « :free »): ولا نموذجًا مدفوعًا أبدًا.",
    hi: "फ़्री ग्रुप में सिर्फ़ फ़्री मॉडल हो सकते हैं (openrouter/free या « :free » मॉडल): कभी कोई पेड मॉडल नहीं।",
  },
  "Only a free group can be the free plan's default.": { fr: "Seul un groupe gratuit peut être le modèle par défaut de l'offre gratuite.", es: "Solo un grupo gratuito puede ser el predeterminado del plan gratuito.", de: "Nur eine kostenlose Gruppe kann der Standard des kostenlosen Tarifs sein.", it: "Solo un gruppo gratuito può essere il predefinito del piano gratuito.", pt: "Só um grupo gratuito pode ser o padrão do plano gratuito.", zh: "只有免费组才能作为免费套餐的默认模型。", ja: "無料プランのデフォルトにできるのは無料グループだけです。", ar: "المجموعة المجانية وحدها يمكن أن تكون الافتراضية في الخطة المجانية.", hi: "सिर्फ़ फ़्री ग्रुप ही फ़्री प्लान का डिफ़ॉल्ट हो सकता है।" },
  "At most 30 groups.": { fr: "30 groupes au plus.", es: "Como máximo 30 grupos.", de: "Höchstens 30 Gruppen.", it: "Al massimo 30 gruppi.", pt: "No máximo 30 grupos.", zh: "最多 30 个组。", ja: "グループは30個までです。", ar: "30 مجموعة على الأكثر.", hi: "ज़्यादा से ज़्यादा 30 ग्रुप।" },
};
const errText = (locale: Locale, english: string) => ERRORS[english]?.[locale] ?? english;

export function registerModelGroupRoutes(api: Hono<E>) {
  const user = (c: Context<E>) => c.get("user");
  const list = (u: UserRecord): ModelGroupsList => (isOperator(u.id) ? { editable: true, groups: modelGroups.all() } : { editable: false, groups: modelGroups.offeredTo(u.id) });
  const operatorOnly = (u: UserRecord) => { if (!isOperator(u.id)) fail(403, byLocale(u.locale, ONLY_OPERATOR)); };

  api.get("/model-groups", (c) => c.json(list(user(c))));
  api.put("/model-groups/:name", async (c) => {
    const u = user(c);
    operatorOnly(u);
    const b = await c.req.json().catch(() => ({}));
    try { modelGroups.save(c.req.param("name"), b && typeof b === "object" ? b : {}, u.id); }
    catch (err) { if (err instanceof GroupError) fail(err.status, errText(u.locale, err.message)); throw err; }
    return c.json(list(u));
  });
  api.delete("/model-groups/:name", (c) => {
    const u = user(c);
    operatorOnly(u);
    if (!modelGroups.remove(c.req.param("name"), u.id)) fail(404, byLocale(u.locale, NOT_FOUND));
    return c.json(list(u));
  });
  api.get("/model-quota", async (c) => {
    const u = user(c);
    const again = c.req.query("fresh") === "1" && !fresh.over(u.id);
    return c.json({ keys: await keyQuotas(u.id, again) });
  });
  api.get("/usage/keys", (c) => c.json(usageKeys(user(c).id)));
}
