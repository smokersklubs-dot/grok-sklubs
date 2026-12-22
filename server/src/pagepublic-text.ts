import type { Locale } from "./clientshared/locales.js";

/** The texts around a public page and of its report form (pagepublic.ts), in every language of Sklubot. */
export interface PagePublicText {
  by: string; report: string; away: string; title: string; lead: string; why: string; scam: string; illegal: string; hurtful: string; rights: string; other: string;
  note: string; contact: string; kept: string; send: string; thanks: string; thanksMore: string; gone: string;
}
export const PAGE_PUBLIC_TEXT: Record<Locale, PagePublicText> = {
  fr: {
    by: "Page créée par un utilisateur", report: "Signaler", away: "Cette page veut ouvrir un autre site :", title: "Signaler une page", lead: "Page concernée : « {title} ». Elle a été créée par un utilisateur du service, pas par le service lui-même.",
    why: "Choisis ce qui ne va pas", scam: "Tromperie : elle se fait passer pour quelqu'un, ou demande un mot de passe ou un paiement", illegal: "Contenu illégal", hurtful: "Haine, menaces ou harcèlement", rights: "Mes droits ou ma vie privée", other: "Autre chose",
    note: "Précisions (facultatif)", contact: "Ton adresse e-mail, si tu veux une réponse (facultatif)", kept: "Seule l'équipe qui gère le service lit ce message. Il est effacé au plus tard après 12 mois.", send: "Envoyer le signalement",
    thanks: "Merci, ton signalement est envoyé", thanksMore: "L'équipe qui gère le service va l'examiner.", gone: "Cette page n'est plus partagée.",
  },
  en: {
    by: "Page made by a user", report: "Report", away: "This page wants to open another site:", title: "Report a page", lead: "The page: “{title}”. It was made by a user of the service, not by the service itself.",
    why: "Choose what is wrong", scam: "Deception: it pretends to be someone else, or asks for a password or a payment", illegal: "Illegal content", hurtful: "Hate, threats or harassment", rights: "My rights or my privacy", other: "Something else",
    note: "Details (optional)", contact: "Your e-mail address, if you want an answer (optional)", kept: "Only the team that runs the service reads this message. It is deleted after 12 months at the latest.", send: "Send the report",
    thanks: "Thank you, your report was sent", thanksMore: "The team that runs the service will look at it.", gone: "This page is no longer shared.",
  },
  es: {
    by: "Página creada por un usuario", report: "Denunciar", away: "Esta página quiere abrir otro sitio:", title: "Denunciar una página", lead: "Página en cuestión: «{title}». La creó un usuario del servicio, no el propio servicio.",
    why: "Elige qué ocurre", scam: "Engaño: se hace pasar por alguien, o pide una contraseña o un pago", illegal: "Contenido ilegal", hurtful: "Odio, amenazas o acoso", rights: "Mis derechos o mi privacidad", other: "Otra cosa",
    note: "Detalles (opcional)", contact: "Tu dirección de correo, si quieres una respuesta (opcional)", kept: "Solo el equipo que gestiona el servicio lee este mensaje. Se borra como máximo a los 12 meses.", send: "Enviar la denuncia",
    thanks: "Gracias, tu denuncia se ha enviado", thanksMore: "El equipo que gestiona el servicio la examinará.", gone: "Esta página ya no se comparte.",
  },
  de: {
    by: "Seite von einem Nutzer erstellt", report: "Melden", away: "Diese Seite möchte eine andere Website öffnen:", title: "Eine Seite melden", lead: "Betroffene Seite: „{title}“. Sie wurde von einem Nutzer des Dienstes erstellt, nicht vom Dienst selbst.",
    why: "Wähle, was nicht stimmt", scam: "Täuschung: Sie gibt sich als jemand anderes aus oder verlangt ein Passwort oder eine Zahlung", illegal: "Illegaler Inhalt", hurtful: "Hass, Drohungen oder Belästigung", rights: "Meine Rechte oder meine Privatsphäre", other: "Etwas anderes",
    note: "Einzelheiten (optional)", contact: "Deine E-Mail-Adresse, falls du eine Antwort möchtest (optional)", kept: "Nur das Team, das den Dienst betreibt, liest diese Nachricht. Sie wird spätestens nach 12 Monaten gelöscht.", send: "Meldung senden",
    thanks: "Danke, deine Meldung wurde gesendet", thanksMore: "Das Team, das den Dienst betreibt, sieht sie sich an.", gone: "Diese Seite wird nicht mehr geteilt.",
  },
  it: {
    by: "Pagina creata da un utente", report: "Segnala", away: "Questa pagina vuole aprire un altro sito:", title: "Segnala una pagina", lead: "Pagina in questione: «{title}». È stata creata da un utente del servizio, non dal servizio stesso.",
    why: "Scegli che cosa non va", scam: "Inganno: si spaccia per qualcun altro, o chiede una password o un pagamento", illegal: "Contenuto illegale", hurtful: "Odio, minacce o molestie", rights: "I miei diritti o la mia privacy", other: "Altro",
    note: "Dettagli (facoltativo)", contact: "Il tuo indirizzo e-mail, se vuoi una risposta (facoltativo)", kept: "Solo il team che gestisce il servizio legge questo messaggio. Viene cancellato al più tardi dopo 12 mesi.", send: "Invia la segnalazione",
    thanks: "Grazie, la tua segnalazione è stata inviata", thanksMore: "Il team che gestisce il servizio la esaminerà.", gone: "Questa pagina non è più condivisa.",
  },
  pt: {
    by: "Página criada por um usuário", report: "Denunciar", away: "Esta página quer abrir outro site:", title: "Denunciar uma página", lead: "Página em questão: “{title}”. Ela foi criada por um usuário do serviço, não pelo próprio serviço.",
    why: "Escolha o que está errado", scam: "Fraude: ela se faz passar por alguém, ou pede uma senha ou um pagamento", illegal: "Conteúdo ilegal", hurtful: "Ódio, ameaças ou assédio", rights: "Meus direitos ou minha privacidade", other: "Outra coisa",
    note: "Detalhes (opcional)", contact: "Seu endereço de e-mail, se quiser uma resposta (opcional)", kept: "Só a equipe que gerencia o serviço lê esta mensagem. Ela é apagada no máximo após 12 meses.", send: "Enviar a denúncia",
    thanks: "Obrigado, sua denúncia foi enviada", thanksMore: "A equipe que gerencia o serviço vai analisá-la.", gone: "Esta página não é mais compartilhada.",
  },
  zh: {
    by: "此页面由用户创建", report: "举报", away: "此页面想打开另一个网站：", title: "举报页面", lead: "相关页面：“{title}”。它由本服务的一位用户创建，并非由服务本身创建。",
    why: "请选择问题所在", scam: "欺骗：冒充他人，或索要密码或付款", illegal: "违法内容", hurtful: "仇恨、威胁或骚扰", rights: "我的权利或隐私", other: "其他问题",
    note: "详细说明（可选）", contact: "你的邮箱地址，如需回复（可选）", kept: "只有运营本服务的团队会阅读此消息。最迟 12 个月后删除。", send: "发送举报",
    thanks: "谢谢，你的举报已发送", thanksMore: "运营本服务的团队会进行审查。", gone: "此页面已不再共享。",
  },
  ja: {
    by: "ユーザーが作成したページ", report: "報告", away: "このページは別のサイトを開こうとしています：", title: "ページを報告", lead: "対象のページ：「{title}」。このページはサービスのユーザーが作成したもので、サービス自体が作成したものではありません。",
    why: "問題の内容を選んでください", scam: "詐欺：他者になりすましている、またはパスワードや支払いを求めている", illegal: "違法な内容", hurtful: "憎悪、脅迫、嫌がらせ", rights: "自分の権利またはプライバシー", other: "その他",
    note: "詳細（任意）", contact: "返信を希望する場合のメールアドレス（任意）", kept: "このメッセージを読むのはサービスを運営するチームだけです。遅くとも 12 か月後に削除されます。", send: "報告を送信",
    thanks: "ありがとうございます。報告を送信しました", thanksMore: "サービスを運営するチームが確認します。", gone: "このページはもう共有されていません。",
  },
  ar: {
    by: "صفحة أنشأها مستخدم", report: "إبلاغ", away: "تريد هذه الصفحة فتح موقع آخر:", title: "الإبلاغ عن صفحة", lead: "الصفحة المعنية: «{title}». أنشأها أحد مستخدمي الخدمة، وليس الخدمة نفسها.",
    why: "اختر المشكلة", scam: "خداع: تنتحل صفة شخص أو جهة، أو تطلب كلمة مرور أو دفعًا", illegal: "محتوى غير قانوني", hurtful: "كراهية أو تهديدات أو مضايقة", rights: "حقوقي أو خصوصيتي", other: "شيء آخر",
    note: "تفاصيل (اختياري)", contact: "عنوان بريدك الإلكتروني إن أردت ردًا (اختياري)", kept: "لا يقرأ هذه الرسالة سوى الفريق الذي يدير الخدمة. تُحذف بعد 12 شهرًا على أبعد تقدير.", send: "إرسال البلاغ",
    thanks: "شكرًا، تم إرسال بلاغك", thanksMore: "سيراجعه الفريق الذي يدير الخدمة.", gone: "لم تعد هذه الصفحة مشتركة.",
  },
  hi: {
    by: "यह पेज एक उपयोगकर्ता ने बनाया है", report: "रिपोर्ट करें", away: "यह पेज दूसरी साइट खोलना चाहता है:", title: "पेज की रिपोर्ट करें", lead: "संबंधित पेज: “{title}”। इसे सेवा के एक उपयोगकर्ता ने बनाया है, सेवा ने नहीं।",
    why: "क्या गलत है, चुनें", scam: "धोखा: यह किसी और का रूप लेता है, या पासवर्ड या भुगतान माँगता है", illegal: "गैरकानूनी सामग्री", hurtful: "नफ़रत, धमकी या उत्पीड़न", rights: "मेरे अधिकार या मेरी निजता", other: "कुछ और",
    note: "विवरण (वैकल्पिक)", contact: "जवाब चाहिए तो आपका ई-मेल पता (वैकल्पिक)", kept: "यह संदेश सिर्फ़ सेवा चलाने वाली टीम पढ़ती है। इसे ज़्यादा से ज़्यादा 12 महीने बाद मिटा दिया जाता है।", send: "रिपोर्ट भेजें",
    thanks: "धन्यवाद, आपकी रिपोर्ट भेज दी गई", thanksMore: "सेवा चलाने वाली टीम इसे देखेगी।", gone: "यह पेज अब साझा नहीं है।",
  },
};
