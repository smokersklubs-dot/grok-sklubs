/** Prepare an editable brief. This helper never starts a job or changes repository state. */
export function developerBriefLabels(locale: string) {
  const language = locale.toLowerCase().split("-")[0];
  const labels: Record<string, [string, string, string]> = {
    fr: ["Préparer une correction", "Ouvre un brouillon avec les preuves à produire, sans l’envoyer.", "Termine le brouillon ouvert avant de préparer une correction."],
    en: ["Prepare a fix", "Open a draft with the evidence to collect, without sending it.", "Finish the open draft before preparing a fix."],
    de: ["Korrektur vorbereiten", "Öffnet einen Entwurf mit den nötigen Nachweisen, ohne ihn zu senden.", "Schließe zuerst den offenen Entwurf ab."],
    es: ["Preparar una corrección", "Abre un borrador con las pruebas necesarias, sin enviarlo.", "Termina primero el borrador abierto."],
    it: ["Preparare una correzione", "Apre una bozza con le verifiche necessarie, senza inviarla.", "Completa prima la bozza aperta."],
    pt: ["Preparar uma correção", "Abre um rascunho com as verificações necessárias, sem enviar.", "Conclua primeiro o rascunho aberto."],
    zh: ["准备修复", "打开草稿并列出所需验证，不会自动发送。", "请先完成当前草稿。"],
    ja: ["修正を準備", "必要な検証を記した下書きを開きます。自動送信はしません。", "先に編集中の下書きを完了してください。"],
    ar: ["تحضير إصلاح", "يفتح مسودة بالاختبارات المطلوبة دون إرسالها.", "أكمل المسودة المفتوحة أولًا."],
    hi: ["सुधार तैयार करें", "जाँचों की सूची वाला ड्राफ़्ट खोलें, बिना भेजे।", "पहले खुले ड्राफ़्ट को पूरा करें।"],
  };
  return labels[language] ?? labels.en;
}

export const hasDeveloperDraft = (value: string | undefined) => !!value?.trim();

export function buildDeveloperBrief(locale: string): string {
  if (locale.toLowerCase().split("-")[0] === "fr") return [
    "Dépôt et problème à corriger : [à compléter avant l’envoi]",
    "Travaille uniquement sur mon dépôt autorisé, dans une copie isolée. Lis les règles du dépôt et note le commit de départ.",
    "Reproduis le problème avec un test ciblé et donne son résultat avant modification. Si c’est impossible, explique pourquoi.",
    "Applique la plus petite correction utile. Relance le même test et les tests autour. Pour une interface, ouvre l’écran local et exerce le vrai parcours.",
    "Fais relire les changements risqués et distingue code écrit, preuves vérifiées et contrôles non exécutés.",
    "Prépare le diff et les preuves. Ne publie rien, ne fusionne rien et ne déploie rien sans accord explicite.",
  ].join("\n\n");
  return [
    "Repository and problem to fix: [fill in before sending]",
    "Reply in my language. Work only on my authorized repository in an isolated checkout. Read its rules and record the starting commit.",
    "Reproduce the problem with a targeted test and report its result before editing. Explain why if this is not possible.",
    "Make the smallest useful fix. Rerun the same test and relevant regression checks. For UI changes, open the local screen and exercise the real path.",
    "Review risky changes. Separate written code, verified evidence, and checks not run.",
    "Prepare the diff and evidence. Do not publish, merge, or deploy without explicit approval.",
  ].join("\n\n");
}
