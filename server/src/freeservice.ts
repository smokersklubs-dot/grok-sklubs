import { byLocale } from "./lang/index.js";
import type { Locale, RowBody } from "./shared.js";
import { audit, now, settings, users } from "./store.js";

/**
 * External free services (Kilo without a key: freellmapi.ts; OpenRouter's free models on the server's key: freemodels.ts).
 * They may keep what they receive and reuse it, so an account must agree first, once, in words that say so: until then
 * they answer nothing for it — neither as the automatic backup of another model nor for lack of any other model. The
 * check sits where the request would leave (`requireFreeService`), so no path around it exists; the pickers and the
 * backups only read `freeServiceAccepted` to know what to offer. A model the account connected with its own key or its
 * own account is not concerned: that choice is made when connecting it.
 *
 * Each service is agreed to by its own name, the one the person read: agreeing to one opens no other. The date of each
 * agreement is kept with the account's reliability settings (store.ts), and both the agreement and its withdrawal are
 * written in its activity log. PUT /reliability { freeServiceAccepted: { Kilo: true | false, … } } (routes.ts).
 */
export type FreeServiceName = "Kilo" | "OpenRouter";
interface FreeService { name: FreeServiceName; offeredTo(userId: string): boolean }
const services: FreeService[] = [];
export const registerFreeService = (s: FreeService) => { services.push(s); };
/** The external free services this server offers to this account, agreed to or not. */
export const freeServicesFor = (userId: string): FreeServiceName[] => services.filter((s) => s.offeredTo(userId)).map((s) => s.name);
export const freeServiceAccepted = (userId: string, name: FreeServiceName): boolean => settings.reliability(userId).freeServicesAccepted[name] !== undefined;

/** Whether this is an answer to the question: known services, each true or false. */
export const isFreeServiceChoice = (v: unknown): v is Partial<Record<FreeServiceName, boolean>> =>
  !!v && typeof v === "object" && Object.entries(v).every(([name, yes]) => typeof yes === "boolean" && services.some((s) => s.name === name));
export function setFreeService(userId: string, choice: Partial<Record<FreeServiceName, boolean>>): void {
  for (const [name, accepted] of Object.entries(choice) as [FreeServiceName, boolean][]) {
    const { [name]: since, ...others } = settings.reliability(userId).freeServicesAccepted;
    if (accepted === (since !== undefined)) continue; // the date of the first agreement stays
    settings.saveReliability(userId, { freeServicesAccepted: accepted ? { ...others, [name]: now() } : others });
    audit(userId, "account", accepted ? `External free service ${name} accepted: it may keep and reuse messages` : `External free service ${name}: agreement withdrawn`);
  }
}

/** How the error below starts: a routine's log keeps only its words (agent/stopreason.ts, scheduler.ts). */
export const NO_AI_MODEL = "This account has no AI model it may use yet";
/** No model this account may use yet: the turn ends with the card below (hosted.ts isHostedStop reads the name). */
export class NoAiError extends Error {
  override readonly name = "HostedStopError";
  readonly reason = "no_ai" as const;
  constructor(readonly userId: string) { super(NO_AI_MODEL + ": connect a key or an account in Settings → Models."); }
}
export function requireFreeService(userId: string, name: FreeServiceName): void {
  if (!freeServiceAccepted(userId, name)) throw new NoAiError(userId);
}

export const freeServiceTexts: Record<Locale, { noAi: string; offer: string; note: string }> = {
  fr: {
    noAi: "Ce bot n’a pas encore d’IA qu’il puisse utiliser. Connecte ta clé ou ton compte IA dans Réglages → Modèles.",
    offer: "Tu peux aussi accepter le service gratuit externe ({names}) : il peut garder tes messages et les réutiliser, alors n’y mets rien de personnel ni de confidentiel.",
    note: "Service gratuit externe : il faut d’abord ton accord (Réglages → Modèles).",
  },
  en: {
    noAi: "This bot has no AI it may use yet. Connect your key or your AI account in Settings → Models.",
    offer: "You can also accept the external free service ({names}): it may keep your messages and reuse them, so put nothing personal or confidential in it.",
    note: "External free service: it needs your agreement first (Settings → Models).",
  },
  es: {
    noAi: "Este bot aún no tiene una IA que pueda usar. Conecta tu clave o tu cuenta de IA en Ajustes → Modelos.",
    offer: "También puedes aceptar el servicio gratuito externo ({names}): puede guardar tus mensajes y reutilizarlos, así que no pongas nada personal ni confidencial.",
    note: "Servicio gratuito externo: primero necesita tu acuerdo (Ajustes → Modelos).",
  },
  de: {
    noAi: "Dieser Bot hat noch keine KI, die er nutzen darf. Verbinde deinen Schlüssel oder dein KI-Konto unter Einstellungen → Modelle.",
    offer: "Du kannst auch dem externen kostenlosen Dienst ({names}) zustimmen: Er darf deine Nachrichten speichern und weiterverwenden, gib dort also nichts Persönliches oder Vertrauliches ein.",
    note: "Externer kostenloser Dienst: Er braucht zuerst deine Zustimmung (Einstellungen → Modelle).",
  },
  it: {
    noAi: "Questo bot non ha ancora un’IA che possa usare. Collega la tua chiave o il tuo account IA in Impostazioni → Modelli.",
    offer: "Puoi anche accettare il servizio gratuito esterno ({names}): può conservare i tuoi messaggi e riutilizzarli, quindi non inserire nulla di personale o riservato.",
    note: "Servizio gratuito esterno: serve prima il tuo consenso (Impostazioni → Modelli).",
  },
  pt: {
    noAi: "Este bot ainda não tem uma IA que possa usar. Conecte sua chave ou sua conta de IA em Configurações → Modelos.",
    offer: "Você também pode aceitar o serviço gratuito externo ({names}): ele pode guardar suas mensagens e reutilizá-las, então não coloque nada pessoal nem confidencial.",
    note: "Serviço gratuito externo: primeiro precisa do seu acordo (Configurações → Modelos).",
  },
  zh: {
    noAi: "这个机器人还没有可用的 AI。请在“设置 → 模型”中连接你的密钥或 AI 账户。",
    offer: "你也可以同意使用外部免费服务（{names}）：它可能会保存并再次使用你的消息，所以不要输入任何个人或机密内容。",
    note: "外部免费服务：需要先征得你的同意（设置 → 模型）。",
  },
  ja: {
    noAi: "このボットには、まだ使える AI がありません。「設定 → モデル」で自分のキーか AI アカウントをつないでください。",
    offer: "外部の無料サービス（{names}）の利用に同意することもできます。メッセージが保存され、再利用されることがあるので、個人的な内容や機密の内容は書かないでください。",
    note: "外部の無料サービス：先にあなたの同意が必要です（設定 → モデル）。",
  },
  ar: {
    noAi: "ليس لدى هذا البوت بعدُ ذكاء اصطناعي يمكنه استخدامه. اربط مفتاحك أو حساب الذكاء الاصطناعي الخاص بك في الإعدادات ← النماذج.",
    offer: "يمكنك أيضًا الموافقة على الخدمة المجانية الخارجية ({names}): قد تحتفظ برسائلك وتعيد استخدامها، فلا تضع فيها أي شيء شخصي أو سري.",
    note: "خدمة مجانية خارجية: تحتاج أولًا إلى موافقتك (الإعدادات ← النماذج).",
  },
  hi: {
    noAi: "इस बॉट के पास अभी ऐसा कोई AI नहीं है जिसे वह इस्तेमाल कर सके। सेटिंग्स → मॉडल में अपनी की या अपना AI अकाउंट जोड़ें।",
    offer: "आप बाहरी फ़्री सेवा ({names}) के लिए सहमति भी दे सकते हैं: वह आपके मैसेज रख सकती है और दोबारा इस्तेमाल कर सकती है, इसलिए उसमें कुछ भी निजी या गोपनीय न लिखें।",
    note: "बाहरी फ़्री सेवा: पहले आपकी सहमति चाहिए (सेटिंग्स → मॉडल)।",
  },
};
export const freeServiceNote = (locale: Locale | string | undefined) => byLocale(locale as Locale, freeServiceTexts).note;
export const noAiText = (locale: Locale | string | undefined) => byLocale(locale as Locale, freeServiceTexts).noAi;

/** The sentence that offers the external free services on a card, and which ones it names; null: none here, or all agreed to. */
export function freeServiceOffer(userId: string): { text: string; names: FreeServiceName[] } | null {
  const names = freeServicesFor(userId).filter((name) => !freeServiceAccepted(userId, name));
  return names.length ? { text: byLocale(users.localeOf(userId), freeServiceTexts).offer.replace("{names}", names.join(", ")), names } : null;
}

/** The card of a turn that found no AI for this account: connect one, or agree to the external free service. */
export function noAiNotice(userId: string, contactUrl?: string): RowBody {
  const offer = freeServiceOffer(userId);
  const text = noAiText(users.localeOf(userId));
  return { kind: "notice", tone: "warn", text: offer ? `${text} ${offer.text}` : text, action: { kind: "plan", reason: "no_ai", ...(offer ? { freeServices: offer.names } : {}), contactUrl } };
}
