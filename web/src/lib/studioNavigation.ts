/** Pure native studio agent selection; never a source of authorization. */
type Agent={id:string;kind:string;access?:unknown;primary?:boolean};
export function studioAgents<T extends Agent>(bots:Record<string,T>):T[]{
 return Object.values(bots).filter(b=>b.kind==="agent"&&!b.access);
}
export function studioAgent<T extends Agent>(bots:Record<string,T>,chosen:string|null,selected:string|null):T|undefined{
 const own=studioAgents(bots);
 return own.find(b=>b.id===chosen)??own.find(b=>b.id===selected)??own.find(b=>b.primary)??own[0];
}
/** The selected agent must still belong to this session when an action is pressed. */
export function studioTarget<T extends Agent>(bots:Record<string,T>,id:string|null,expectedAccount:string,currentAccount:string|null):T|null{
 if(!id||!expectedAccount||expectedAccount!==currentAccount||!Object.hasOwn(bots,id))return null;
 const bot=bots[id];return bot.id===id&&bot.kind==="agent"&&!bot.access?bot:null;
}

type CorrectionAgent = Agent & { generation: number };
type CorrectionState = {
 user: { id: string } | null; bots: Record<string, CorrectionAgent>;
 selectedId: string | null; view: string;
 drafts: Record<string, string>; uploads: Record<string, readonly unknown[]>;
 selectBot(id: string): void; setDraft(id: string, text: string): void; focusComposer(): void;
};
/** Opens the normal chat, never sends a message. The current conversation must still be the one selected
 * at the click; an unsent localStorage draft counts just like a visible draft or attachment. */
export function openStudioCorrectionDraft(
 getState: () => CorrectionState, account: string, id: string, draft: string,
 hasKeptDraft: (account: string, bot: string, generation: number) => boolean,
): "prepared" | "preserved" | "blocked" {
 const before=getState(),bot=studioTarget(before.bots,id,account,before.user?.id??null);
 if(!bot||!draft.trim())return "blocked";
 const generation=bot.generation;
 before.selectBot(id);
 const after=getState(),current=studioTarget(after.bots,id,account,after.user?.id??null);
 if(!current||current.generation!==generation||after.view!=="chat"||after.selectedId!==id)return "blocked";
 let kept:boolean;
 try{kept=hasKeptDraft(account,id,generation);}catch{return "blocked";}
 if(kept||(after.drafts[id]?.length??0)>0||(after.uploads[id]?.length??0)>0){after.focusComposer();return "preserved";}
 after.setDraft(id,draft);
 after.focusComposer();
 return "prepared";
}

type CorrectionCopy={label:string;description:string;preserved:string;blocked:string;draft:string};
const correctionCopies:Record<string,CorrectionCopy>={
 fr:{label:"Corriger un problème",description:"Préparer une correction avec tests et preuves.",preserved:"Ton brouillon existant est conservé.",blocked:"La conversation a changé. Réessaie.",draft:"Problème à corriger : [décris le résultat observé, le résultat attendu et le projet concerné].\n1. Lis les règles du dépôt et travaille dans une branche ou copie isolée sans toucher à la branche principale.\n2. Reproduis le défaut par le parcours réel avec un test qui échoue pour la bonne raison.\n3. Corrige seulement la cause, puis relance ce test et les contrôles voisins. Ouvre l’interface si elle a changé.\n4. Fournis les fichiers modifiés, le résultat des commandes, le test avant/après et les limites non vérifiées.\nNe fusionne, ne publie et ne déploie rien sans mon accord. Si un test réel est impossible, indique pourquoi."},
 en:{label:"Fix a problem",description:"Prepare a correction with tests and evidence.",preserved:"Your existing draft was kept.",blocked:"The conversation changed. Try again.",draft:"Problem to fix: [describe the observed result, expected result and project].\n1. Read the repository rules and work in an isolated branch or working copy without touching the main branch.\n2. Reproduce the problem through the real entry point with a test that fails for the right reason.\n3. Fix only the cause, then rerun that test and related checks. Open the interface if it changed.\n4. Provide changed files, command results, before/after test evidence and unverified limits.\nDo not merge, publish or deploy without my approval. If a real test is impossible, explain why."},
 zh:{label:"修复问题",description:"准备有测试和证据的修复任务。",preserved:"已保留现有草稿。",blocked:"对话已切换，请重试。",draft:"待修复的问题：[描述实际结果、预期结果和相关项目]。\n1. 阅读代码库规则，在独立分支或工作副本中操作，不修改主分支。\n2. 从实际使用入口复现问题，先验证对应测试确实失败。\n3. 只修复根因，重新运行该测试和相关检查。如果界面有改动，打开实际界面验证。\n4. 提供修改文件、命令结果、修复前后测试证据及未验证的限制。\n未经我同意，不得合并、发布或部署。无法进行真实测试时说明原因。"},
 es:{label:"Corregir un problema",description:"Preparar una corrección con pruebas y evidencias.",preserved:"Se conservó tu borrador.",blocked:"La conversación cambió. Inténtalo de nuevo.",draft:"Problema a corregir: [describe el resultado observado, el esperado y el proyecto].\n1. Lee las reglas del repositorio y trabaja en una copia o rama aislada, sin tocar la principal.\n2. Reproduce el fallo por la vía real con una prueba que falle por la causa correcta.\n3. Corrige solo la causa, repite la prueba y las comprobaciones relacionadas. Abre la interfaz si cambió.\n4. Entrega archivos modificados, resultados de comandos, pruebas antes/después y límites no verificados.\nNo fusiones, publiques ni despliegues sin mi aprobación. Explica las pruebas reales que no puedas realizar."},
 de:{label:"Problem beheben",description:"Eine Korrektur mit Tests und Nachweisen vorbereiten.",preserved:"Dein vorhandener Entwurf bleibt erhalten.",blocked:"Die Unterhaltung hat sich geändert. Versuche es erneut.",draft:"Zu behebendes Problem: [beschreibe beobachtetes und erwartetes Ergebnis sowie das Projekt].\n1. Lies die Repository-Regeln und arbeite in einem isolierten Branch oder einer Arbeitskopie, nicht im Hauptbranch.\n2. Reproduziere den Fehler am tatsächlichen Einstiegspunkt mit einem Test, der aus dem richtigen Grund fehlschlägt.\n3. Behebe nur die Ursache, wiederhole den Test und verwandte Prüfungen. Öffne die Oberfläche, falls sie geändert wurde.\n4. Liefere geänderte Dateien, Befehlsresultate, Vorher-/Nachher-Tests und ungeprüfte Grenzen.\nOhne meine Zustimmung nicht zusammenführen, veröffentlichen oder bereitstellen. Erkläre nicht durchführbare reale Tests."},
 it:{label:"Correggere un problema",description:"Preparare una correzione con test e prove.",preserved:"La tua bozza è stata conservata.",blocked:"La conversazione è cambiata. Riprova.",draft:"Problema da correggere: [descrivi il risultato osservato, quello atteso e il progetto].\n1. Leggi le regole del repository e lavora in un ramo o una copia isolata, senza toccare il ramo principale.\n2. Riproduci il difetto dal percorso reale con un test che fallisca per la ragione giusta.\n3. Correggi solo la causa e ripeti il test e i controlli correlati. Apri l’interfaccia se è cambiata.\n4. Fornisci file modificati, risultati dei comandi, prove prima/dopo e limiti non verificati.\nNon unire, pubblicare o distribuire senza la mia approvazione. Spiega perché non puoi svolgere eventuali test reali."},
 pt:{label:"Corrigir um problema",description:"Preparar uma correção com testes e evidências.",preserved:"Seu rascunho existente foi mantido.",blocked:"A conversa mudou. Tente novamente.",draft:"Problema a corrigir: [descreva o resultado observado, o esperado e o projeto].\n1. Leia as regras do repositório e use uma ramificação ou cópia isolada, sem alterar a principal.\n2. Reproduza a falha pelo caminho real com um teste que falhe pelo motivo correto.\n3. Corrija somente a causa e repita o teste e as verificações relacionadas. Abra a interface se ela mudou.\n4. Entregue arquivos alterados, resultados dos comandos, evidências antes/depois e limites não verificados.\nNão mescle, publique ou implante sem minha aprovação. Explique os testes reais que não puder realizar."},
 ja:{label:"問題を修正する",description:"テストと証拠のある修正依頼を準備します。",preserved:"既存の下書きを保存しました。",blocked:"会話が切り替わりました。もう一度お試しください。",draft:"修正する問題：[実際の結果、期待する結果、対象プロジェクトを記述]。\n1. リポジトリの規則を読み、メインブランチを変更せず、独立したブランチまたは作業コピーで作業する。\n2. 実際の入口から問題を再現し、正しい理由で失敗するテストを先に確認する。\n3. 原因だけを修正し、そのテストと関連する検査を再実行する。画面を変更した場合は実際に開いて確認する。\n4. 変更ファイル、コマンド結果、修正前後のテスト証拠、未検証事項を示す。\n私の承認なしにマージ、公開、デプロイしないこと。実際のテストができない理由を説明すること。"},
 ar:{label:"إصلاح مشكلة",description:"إعداد إصلاح مع اختبارات وأدلة.",preserved:"تم الاحتفاظ بمسودتك الحالية.",blocked:"تغيّرت المحادثة. حاول مرة أخرى.",draft:"المشكلة المطلوب إصلاحها: [صف النتيجة الفعلية والمتوقعة والمشروع].\n1. اقرأ قواعد المستودع واعمل في فرع أو نسخة معزولة دون تعديل الفرع الرئيسي.\n2. أعد إنتاج المشكلة عبر المسار الحقيقي باختبار يفشل للسبب الصحيح.\n3. أصلح السبب فقط وأعد الاختبار والفحوصات ذات الصلة. افتح الواجهة إذا تغيّرت.\n4. قدّم الملفات المعدّلة ونتائج الأوامر وأدلة الاختبار قبل الإصلاح وبعده وما لم يتم التحقق منه.\nلا تدمج أو تنشر أو تنفّذ النشر دون موافقتي. اشرح سبب تعذر أي اختبار حقيقي."},
 hi:{label:"समस्या ठीक करें",description:"परीक्षण और प्रमाण सहित सुधार तैयार करें।",preserved:"आपका मौजूदा मसौदा सुरक्षित है।",blocked:"बातचीत बदल गई है। फिर प्रयास करें।",draft:"ठीक की जाने वाली समस्या: [वास्तविक परिणाम, अपेक्षित परिणाम और परियोजना बताएं]।\n1. रिपॉज़िटरी के नियम पढ़ें और मुख्य शाखा बदले बिना अलग शाखा या कार्य प्रति में काम करें।\n2. वास्तविक प्रवेश बिंदु से समस्या दोहराएं और सही कारण से विफल होने वाला परीक्षण पहले चलाएं।\n3. केवल मूल कारण ठीक करें, फिर परीक्षण तथा संबंधित जाँचें दोहराएं। इंटरफ़ेस बदला हो तो उसे खोलकर जाँचें।\n4. बदली फ़ाइलें, कमांड के परिणाम, सुधार से पहले और बाद के परीक्षण प्रमाण तथा अप्रमाणित सीमाएँ दें।\nमेरी अनुमति बिना मर्ज, प्रकाशित या डिप्लॉय न करें। वास्तविक परीक्षण असंभव हो तो कारण बताएं।"},
};
export const studioCorrectionCopy=(locale:string):CorrectionCopy=>Object.hasOwn(correctionCopies,locale)?correctionCopies[locale]:correctionCopies.en;
