import { useLocale } from "../i18n";
import type { ReliabilitySettings } from "../types";

const WORDS = {
  en: ["Default for new companions", "Use the main companion's model", "Applies only to new companions. Choosing a model does not connect an account or start a paid request.", "The selected model is no longer available. New companions use the previous default unless you choose another model."] ,
  fr: ["Modèle par défaut des nouveaux compagnons", "Modèle du compagnon principal", "S'applique aux nouveaux compagnons uniquement. Ce choix ne connecte aucun compte et ne lance aucune requête payante.", "Le modèle choisi est indisponible. Les nouveaux compagnons utilisent le réglage précédent, sauf si tu choisis un autre modèle."],
  es: ["Modelo predeterminado para compañeros nuevos", "Modelo del compañero principal", "Solo se aplica a compañeros nuevos. Elegir un modelo no conecta una cuenta ni inicia una solicitud de pago.", "El modelo elegido ya no está disponible. Los nuevos compañeros usan el ajuste anterior salvo que elijas otro modelo."],
  de: ["Standardmodell für neue Begleiter", "Modell des Hauptbegleiters", "Gilt nur für neue Begleiter. Die Auswahl verbindet kein Konto und startet keine kostenpflichtige Anfrage.", "Das gewählte Modell ist nicht mehr verfügbar. Neue Begleiter nutzen die bisherige Einstellung, wenn du kein anderes Modell wählst."],
  it: ["Modello predefinito per i nuovi compagni", "Modello del compagno principale", "Vale solo per i nuovi compagni. La scelta non collega un account né avvia una richiesta a pagamento.", "Il modello scelto non è più disponibile. I nuovi compagni usano l'impostazione precedente se non scegli un altro modello."],
  pt: ["Modelo padrão para novos companheiros", "Modelo do companheiro principal", "Aplica-se apenas aos novos companheiros. A escolha não conecta uma conta nem inicia um pedido pago.", "O modelo escolhido já não está disponível. Os novos companheiros usam a configuração anterior, salvo se escolheres outro modelo."],
  zh: ["新伙伴的默认模型", "使用主伙伴的模型", "仅适用于新伙伴。选择模型不会连接账户或发起付费请求。", "所选模型已不可用。除非选择其他模型，否则新伙伴将使用原有默认设置。"],
  ja: ["新しいコンパニオンの既定モデル", "メインコンパニオンのモデルを使用", "新しいコンパニオンにのみ適用されます。モデルを選んでもアカウントの接続や有料リクエストは行われません。", "選択したモデルは利用できなくなりました。別のモデルを選ばない限り、以前の既定設定が使われます。"],
  ar: ["النموذج الافتراضي للرفاق الجدد", "نموذج الرفيق الرئيسي", "ينطبق هذا على الرفاق الجدد فقط. اختيار النموذج لا يربط حسابًا ولا يبدأ طلبًا مدفوعًا.", "النموذج المختار غير متاح. يستخدم الرفاق الجدد الإعداد السابق ما لم تختر نموذجًا آخر."],
  hi: ["नए साथियों के लिए डिफ़ॉल्ट मॉडल", "मुख्य साथी का मॉडल", "केवल नए साथियों पर लागू होता है। मॉडल चुनने से कोई खाता नहीं जुड़ता और सशुल्क अनुरोध शुरू नहीं होता।", "चुना गया मॉडल अब उपलब्ध नहीं है। दूसरा मॉडल न चुनने पर नए साथी पिछली सेटिंग इस्तेमाल करेंगे।"],
};
export function useNewCompanionModelWords() { return WORDS[useLocale()] ?? WORDS.en; }
export function NewCompanionModelField({ view, disabled, onChange }: { view: NonNullable<ReliabilitySettings["newBotDefault"]>; disabled: boolean; onChange: (ref: string) => void }) {
  const [title, inherit, hint, warning] = useNewCompanionModelWords();
  return <div className="field"><label className="field"><span className="field-label">{title}</span><select className="input" value={view.selected} disabled={disabled} onChange={e => onChange(e.target.value)}><option value="">{inherit}</option>{view.unavailable && <option value={view.selected} disabled>{view.selected}</option>}{view.options.map(m => <option key={m.ref} value={m.ref}>{m.provider} · {m.model}</option>)}</select></label><p className="muted small">{hint}</p>{view.unavailable && <p role="status" className="muted small">{warning}</p>}</div>;
}
