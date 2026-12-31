const TEXT = {
  fr: ["Ajouter un nœud", "Rechercher des nœuds", "Entrées", "Étapes", "Flux", "Ressource", "Sortie", "Sélectionner", "Déplacer le canevas", "Fermer l’inspecteur", "Inspecteur", "Tous les workflows", "Exécutions", "Non raccordé", "Aucun nœud trouvé", "Prompt", "LLM", "Image", "Vidéo", "Ranger les nœuds", "Rechercher dans le workflow"],
  en: ["Add node", "Search nodes", "Inputs", "Steps", "Flow", "Resource", "Output", "Select", "Pan canvas", "Close inspector", "Inspector", "All workflows", "Executions", "Not connected", "No nodes found", "Prompt", "LLM", "Image", "Video", "Arrange nodes", "Find in workflow"],
  de: ["Knoten hinzufügen", "Knoten suchen", "Eingaben", "Schritte", "Ablauf", "Ressource", "Ausgabe", "Auswählen", "Leinwand verschieben", "Inspektor schließen", "Inspektor", "Alle Workflows", "Ausführungen", "Nicht verbunden", "Keine Knoten gefunden", "Prompt", "LLM", "Bild", "Video", "Knoten anordnen", "Im Workflow suchen"],
  es: ["Añadir nodo", "Buscar nodos", "Entradas", "Pasos", "Flujo", "Recurso", "Salida", "Seleccionar", "Mover lienzo", "Cerrar inspector", "Inspector", "Todos los flujos", "Ejecuciones", "Sin conectar", "Sin nodos", "Prompt", "LLM", "Imagen", "Vídeo", "Ordenar nodos", "Buscar en el flujo"],
  it: ["Aggiungi nodo", "Cerca nodi", "Ingressi", "Passaggi", "Flusso", "Risorsa", "Uscita", "Seleziona", "Sposta tela", "Chiudi ispettore", "Ispettore", "Tutti i flussi", "Esecuzioni", "Non collegato", "Nessun nodo", "Prompt", "LLM", "Immagine", "Video", "Disponi nodi", "Cerca nel flusso"],
  pt: ["Adicionar nó", "Pesquisar nós", "Entradas", "Etapas", "Fluxo", "Recurso", "Saída", "Selecionar", "Mover tela", "Fechar inspetor", "Inspetor", "Todos os fluxos", "Execuções", "Não conectado", "Sem nós", "Prompt", "LLM", "Imagem", "Vídeo", "Organizar nós", "Pesquisar no fluxo"],
  zh: ["添加节点", "搜索节点", "输入", "步骤", "流程", "资源", "输出", "选择", "平移画布", "关闭检查器", "检查器", "所有工作流", "执行记录", "未连接", "未找到节点", "提示词", "LLM", "图片", "视频", "整理节点", "在工作流中搜索"],
  ja: ["ノード追加", "ノード検索", "入力", "手順", "フロー", "リソース", "出力", "選択", "キャンバス移動", "インスペクターを閉じる", "インスペクター", "全ワークフロー", "実行履歴", "未接続", "ノードなし", "プロンプト", "LLM", "画像", "動画", "ノードを整列", "ワークフロー内を検索"],
  ar: ["إضافة عقدة", "بحث العقد", "مدخلات", "خطوات", "التدفق", "مورد", "مخرج", "تحديد", "تحريك اللوحة", "إغلاق المفتش", "المفتش", "كل التدفقات", "التنفيذات", "غير متصل", "لا توجد عقد", "موجه", "LLM", "صورة", "فيديو", "ترتيب العقد", "البحث في سير العمل"],
  hi: ["नोड जोड़ें", "नोड खोजें", "इनपुट", "चरण", "प्रवाह", "संसाधन", "आउटपुट", "चुनें", "कैनवास खिसकाएँ", "निरीक्षक बंद करें", "निरीक्षक", "सभी वर्कफ़्लो", "निष्पादन", "कनेक्ट नहीं है", "कोई नोड नहीं", "प्रॉम्प्ट", "LLM", "छवि", "वीडियो", "नोड व्यवस्थित करें", "वर्कफ़्लो में खोजें"],
} as const;
export function workspaceText(locale: string) {
  const [add, search, inputs, steps, flow, resource, output, select, pan, closeInspector, inspector, all, executions, unavailable, empty, prompt, llm, image, video, arrange, find] = TEXT[locale.split("-")[0] as keyof typeof TEXT] ?? TEXT.en;
  return {add,search,inputs,steps,flow,resource,output,select,pan,closeInspector,inspector,all,executions,unavailable,empty,prompt,llm,image,video,arrange,find};
}
