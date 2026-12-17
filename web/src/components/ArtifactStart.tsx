import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { sendKeysFor } from "../../../mobile/shared/sendKey";
import { api, enc, errText } from "../api";
import { useLocale, useT } from "../i18n";
import { artifactTemplate, artifactTemplateIds } from "../lib/artifactTemplates";
import { appRows, type AppRow, type SharedInput } from "../lib/appManager";
import { listCreationCatalogue } from "../lib/workApi";
import { mayLeaveAllArtifacts } from "../lib/reactArtifact";
import { sortedBots, useStore } from "../store";
import type { Row } from "../types";
import { Icon } from "./Icon";
import { ErrorNote, Modal } from "./ui";

const phrase = (fr: string, en: string, es: string, de: string, it: string, pt: string, zh: string, ja: string, ar: string, hi: string) => ({ fr, en, es, de, it, pt, zh, ja, ar, hi });
const copy = {
  start: phrase("Créer", "Create", "Crear", "Erstellen", "Crea", "Criar", "创建", "作成", "إنشاء", "बनाएँ"),
  title: phrase("Nouvelle création", "New creation", "Nueva creación", "Neue Kreation", "Nuova creazione", "Nova criação", "新建作品", "新しい制作物", "إبداع جديد", "नई रचना"),
  template: phrase("Modèles privés", "Private templates", "Plantillas privadas", "Private Vorlagen", "Modelli privati", "Modelos privados", "私人模板", "非公開テンプレート", "قوالب خاصة", "निजी टेम्पलेट"),
  guided: phrase("Avec mon agent", "With my agent", "Con mi agente", "Mit meinem Agenten", "Con il mio agente", "Com o meu agente", "由我的智能体生成", "自分のエージェントと", "مع وكيلي", "मेरे एजेंट के साथ"),
  direct: phrase("Créer et ouvrir", "Create and open", "Crear y abrir", "Erstellen und öffnen", "Crea e apri", "Criar e abrir", "创建并打开", "作成して開く", "إنشاء وفتح", "बनाएँ और खोलें"),
  request: phrase("Crée un artefact privé", "Create a private artifact", "Crea un artefacto privado", "Erstelle ein privates Artefakt", "Crea un artefatto privato", "Cria um artefacto privado", "请创建一个私人作品", "非公開の成果物を作成してください", "أنشئ نتيجة خاصة", "एक निजी आर्टिफ़ैक्ट बनाओ"),
  brief: phrase("Décris le résultat souhaité", "Describe the result you want", "Describe el resultado deseado", "Beschreibe dein Ziel", "Descrivi il risultato desiderato", "Descreve o resultado desejado", "描述预期效果", "ほしい結果を説明してください", "صف النتيجة التي تريدها", "जो नतीजा चाहिए उसका वर्णन करें"),
  mine: phrase("À partir de mes applications", "From my apps", "A partir de mis aplicaciones", "Aus meinen Apps", "Dalle mie app", "A partir das minhas aplicações", "基于我的应用", "自分のアプリから", "من تطبيقاتي", "मेरे ऐप से"),
  shared: phrase("À partir des applications partagées avec moi", "From apps shared with me", "A partir de aplicaciones compartidas conmigo", "Aus mit mir geteilten Apps", "Dalle app condivise con me", "A partir de aplicações partilhadas comigo", "基于与我共享的应用", "共有されたアプリから", "من التطبيقات المشتركة معي", "मेरे साथ साझा किए गए ऐप से"),
  copyHint: phrase("Une copie privée du code est créée pour cet agent. Les données, les commentaires et les accès ne sont pas copiés.", "A private copy of the code is created for this agent. Data, comments and access are not copied.", "Se crea una copia privada del código para este agente. No se copian los datos, los comentarios ni los accesos.", "Für diesen Agenten wird eine private Kopie des Codes erstellt. Daten, Kommentare und Zugriffe werden nicht kopiert.", "Viene creata una copia privata del codice per questo agente. Dati, commenti e accessi non vengono copiati.", "É criada uma cópia privada do código para este agente. Os dados, comentários e acessos não são copiados.", "将为此智能体创建代码的私人副本。不会复制数据、评论和访问权限。", "このエージェント用にコードの非公開コピーを作成します。データ、コメント、アクセス権はコピーされません。", "تُنشأ نسخة خاصة من الشيفرة لهذا الوكيل. لا تُنسخ البيانات ولا التعليقات ولا صلاحيات الوصول.", "इस एजेंट के लिए कोड की एक निजी कॉपी बनाई जाती है। डेटा, टिप्पणियाँ और पहुँच कॉपी नहीं होतीं।"),
  send: phrase("Envoyer à l’agent", "Send to agent", "Enviar al agente", "An Agenten senden", "Invia all’agente", "Enviar ao agente", "发送给智能体", "エージェントに送る", "إرسال إلى الوكيل", "एजेंट को भेजें"),
};
const labels = {
  assistant: phrase("Assistant IA", "AI assistant", "Asistente de IA", "KI-Assistent", "Assistente IA", "Assistente de IA", "AI 助手", "AI アシスタント", "مساعد ذكاء اصطناعي", "AI असिस्टेंट"),
  counter: phrase("Compteur", "Counter", "Contador", "Zähler", "Contatore", "Contador", "计数器", "カウンター", "عدّاد", "काउंटर"),
  calculator: phrase("Calculatrice", "Calculator", "Calculadora", "Rechner", "Calcolatrice", "Calculadora", "计算器", "電卓", "آلة حاسبة", "कैलकुलेटर"),
  "task-board": phrase("Tableau de tâches", "Task board", "Tablero de tareas", "Aufgabentafel", "Bacheca attività", "Quadro de tarefas", "任务看板", "タスクボード", "لوحة مهام", "टास्क बोर्ड"),
  "contact-list": phrase("Carnet de contacts", "Contact list", "Contactos", "Kontakte", "Contatti", "Contactos", "联系人", "連絡先リスト", "قائمة جهات الاتصال", "संपर्क सूची"),
  whiteboard: phrase("Tableau blanc", "Whiteboard", "Pizarra", "Whiteboard", "Lavagna", "Quadro branco", "白板", "ホワイトボード", "سبورة بيضاء", "व्हाइटबोर्ड"),
  app: phrase("Mini-app React", "React mini-app", "Miniapp React", "React-Mini-App", "Mini app React", "Miniapp React", "React 小应用", "React ミニアプリ", "تطبيق React مصغّر", "React मिनी-ऐप"),
  presentation: phrase("Présentation", "Presentation", "Presentación", "Präsentation", "Presentazione", "Apresentação", "演示文稿", "プレゼンテーション", "عرض تقديمي", "प्रेज़ेंटेशन"),
  chart: phrase("Graphique interactif", "Interactive chart", "Gráfico interactivo", "Interaktives Diagramm", "Grafico interattivo", "Gráfico interativo", "交互式图表", "インタラクティブなグラフ", "رسم بياني تفاعلي", "इंटरैक्टिव चार्ट"),
  design: phrase("Design", "Design", "Diseño", "Design", "Design", "Design", "设计", "デザイン", "تصميم", "डिज़ाइन"),
  scene: phrase("Scène 3D", "3D scene", "Escena 3D", "3D-Szene", "Scena 3D", "Cena 3D", "3D 场景", "3D シーン", "مشهد ثلاثي الأبعاد", "3D दृश्य"),
  video: phrase("Vidéo", "Video", "Vídeo", "Video", "Video", "Vídeo", "视频", "動画", "فيديو", "वीडियो"),
};
const guided = ["app", "presentation", "chart", "whiteboard", "design", "scene", "video"] as const;

export function ArtifactStart({ onDocs }: { onDocs: () => void }) {
  const t = useT(), locale = useLocale();
  const account = useStore(s => s.user?.id);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="btn" onClick={onDocs}><Icon name="file" size={15} />{t("creations.openDocs")}</button>
    <button type="button" className="btn btn-primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Icon name="plus" size={15} />{copy.start[locale]}
    </button>
    {open && account && <StartDialog key={account} account={account} close={() => setOpen(false)} />}
  </>;
}

function StartDialog({ account, close }: { account: string; close: () => void }) {
  const t = useT(), locale = useLocale(), id = useId();
  const bots = useStore(s => s.bots);
  const selected = useStore(s => s.selectedId);
  const agents = sortedBots(bots).filter(bot => bot.kind === "agent" && !bot.access);
  const [botId, setBotId] = useState(() => agents.find(a => a.id === selected)?.id ?? agents[0]?.id ?? "");
  const [choice, setChoice] = useState<string>("starter:" + artifactTemplateIds[0]);
  const [brief, setBrief] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  // ART-14: the person's own apps and those shared with them, reusable as templates (a private copy of the code).
  const [apps, setApps] = useState<AppRow[]>([]);
  useEffect(() => {
    let live = true;
    Promise.all([
      listCreationCatalogue({ kind: "artifact", period: "all", offset: 0, limit: 100 }, account),
      api<{ artifacts: SharedInput[] }>("GET", "/artifact-invitations?limit=100", undefined, undefined, account),
    ]).then(([created, shared]) => { if (live) setApps(appRows(created.creations, Array.isArray(shared?.artifacts) ? shared.artifacts : [], null)); }, () => undefined);
    return () => { live = false; };
  }, [account]);
  const source = apps.find(a => choice === "copy:" + a.token);
  const bot = agents.find(a => a.id === botId);
  const starter = artifactTemplateIds.find(k => choice === "starter:" + k);
  const studio = guided.find(k => k === choice);
  const request = studio ? `${copy.request[locale]} · ${labels[studio][locale]}` : "";
  const ready = !!bot && (!!starter || !!source || (!!studio && !!brief.trim())) && !busy;
  const submit = async () => {
    if (!ready || !bot || lock.current || useStore.getState().user?.id !== account) return;
    if (!mayLeaveAllArtifacts(() => void submit())) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const current = () => {
        const s = useStore.getState();
        return s.user?.id === account && s.view === "docs" && s.bots[botId]?.generation === bot.generation;
      };
      if (!current()) return;
      if (source) {
        const made = await api<{ token: string; botId: string; title: string }>("POST", `/pages/${enc(source.token)}/duplicate`, { botId }, undefined, account);
        if (!current()) return;
        useStore.getState().selectBot(made.botId);
        if (useStore.getState().selectedId === made.botId) useStore.getState().showArtifact({ botId: made.botId, token: made.token, title: made.title });
      } else if (starter) {
        const title = labels[starter][locale];
        const { token } = await api<{ token: string }>("POST", `/bots/${enc(botId)}/artifacts/starter`,
          { title, project: artifactTemplate(starter) }, undefined, account);
        if (!current()) return;
        useStore.getState().selectBot(botId);
        if (useStore.getState().selectedId === botId) useStore.getState().showArtifact({ botId, token, title });
      } else {
        const text = request + "\n" + brief.trim();
        const keys = sendKeysFor("artifact-start:" + botId);
        const { row } = await api<{ row: Row }>("POST", `/bots/${enc(botId)}/messages`,
          { text, clientKey: keys.keyFor(text) }, undefined, account);
        keys.done();
        if (!current()) return;
        useStore.getState().addRows(botId, [row]);
        useStore.getState().selectBot(botId);
      }
      close();
    } catch (e) { setError(errText(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  return createPortal(
    <Modal title={copy.title[locale]} onClose={() => { if (!busy) close(); }}>
      <div className="modal-body">
        <div className="field">
          <label className="field-label" htmlFor={id + "agent"}>{t("missions.filter.agent")}</label>
          <select className="input" id={id + "agent"} value={botId} disabled={busy} onChange={e => setBotId(e.target.value)}>
            {!bot && <option value="">{t(agents.length ? "common.removedBot" : "apps.page.noAgent")}</option>}
            {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={id + "type"}>{t("creations.filter.kind")}</label>
          <select className="input" id={id + "type"} value={choice} disabled={busy} onChange={e => { setChoice(e.target.value); setError(""); }}>
            <optgroup label={copy.template[locale]}>
              {artifactTemplateIds.map(k => <option key={k} value={"starter:" + k}>{labels[k][locale]}</option>)}
            </optgroup>
            {apps.some(a => a.source === "created") && <optgroup label={copy.mine[locale]}>
              {apps.filter(a => a.source === "created").map(a => <option key={a.token} value={"copy:" + a.token}>{a.title}</option>)}
            </optgroup>}
            {apps.some(a => a.source === "shared") && <optgroup label={copy.shared[locale]}>
              {apps.filter(a => a.source === "shared").map(a => <option key={a.token} value={"copy:" + a.token}>{a.title}</option>)}
            </optgroup>}
            <optgroup label={copy.guided[locale]}>
              {guided.map(k => <option key={k} value={k}>{labels[k][locale]}</option>)}
            </optgroup>
          </select>
        </div>
        {source && <p className="field-hint">{copy.copyHint[locale]}</p>}
        {studio && <div className="field">
          <label className="field-label" htmlFor={id + "brief"}>{request}</label>
          <textarea className="input" rows={4} id={id + "brief"} value={brief} placeholder={copy.brief[locale]}
            maxLength={4000} disabled={busy} onChange={e => setBrief(e.target.value)} />
        </div>}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
      <div className="modal-foot">
        <button type="button" className="btn" onClick={close} disabled={busy}>{t("common.cancel")}</button>
        <button type="button" className="btn btn-primary" disabled={!ready} aria-busy={busy} onClick={() => void submit()}>
          {busy ? "…" : starter || source ? copy.direct[locale] : copy.send[locale]}
        </button>
      </div>
    </Modal>, document.body);
}
