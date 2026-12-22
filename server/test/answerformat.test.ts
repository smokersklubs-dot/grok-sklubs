import assert from "node:assert/strict";
import { test } from "node:test";
import { answerFormat } from "../src/agent/answerformat.js";

test("explicit numbered plans are checked in seven languages without using the subject as an instruction", () => {
  const requests = [
    "Prépare-moi un plan en exactement 3 étapes numérotées pour le dossier Rose.",
    "Give me a 3-step numbered plan for the Rose project.",
    "Prepara un plan de 3 pasos numerados para Rose.",
    "Erstelle einen Plan mit genau 3 nummerierten Schritten für Rose.",
    "Crea un piano in 3 passaggi numerati per Rose.",
    "Dê um plano em 3 passos numerados para o projeto Rose.",
    "请给出一个包含 3 个编号步骤的计划，用于项目 Rose。",
  ];
  for (const request of requests) {
    const format = answerFormat(request);
    assert.ok(format, request);
    assert.match(format.instruction, /exactly 3/);
    assert.doesNotMatch(format.instruction, /Rose/i);
    assert.ok(format.accepts("1. Research\r\n2) Prototype\r\n**3.** Test"));
    assert.ok(format.accepts("１、调查\n２、设计\n３、测试"));
    assert.ok(format.accepts("1. Research\n\n2. Prototype\r\n \r\n3. Test\n"), "blank lines between the steps are only layout");
    for (const bad of [
      "3. Test", "1. Design\n3. Test\n4. Release", "1. Research\n2. Test\n2. Publish",
      "1. Test\n2. TEST!\n3. Publish", "1. Design\n2. ** **\n3. Test",
      "1. Design\n2. Test\n3. Publish 4. Report", "1. Design\n2. Test\n3. Publish\n4. Report",
    ]) assert.equal(format.accepts(bad), false, bad);
  }
});

test("the number comes from the current request and may change between turns", () => {
  const steps = ["Analyse", "Conception", "Calcul", "Validation", "Livraison", "Bilan"];
  const lines = steps.map((text, i) => (i + 1) + ". " + text);
  for (const count of [2, 5, 6]) {
    const format = answerFormat("Donne un plan numéroté en " + count + " étapes pour déménager.");
    assert.ok(format);
    assert.ok(format.accepts(lines.slice(0, count).join("\n")));
    assert.equal(format.accepts(lines.join("\n")), count === 6);
  }
});

test("a request for details, explanations or sub-points keeps the model's own layout", () => {
  for (const request of [
    "Fais-moi un plan numéroté en 3 étapes, avec le détail de chaque étape.", "Donne un plan en 3 étapes numérotées et explique chacune.",
    "Prépare un plan en 4 étapes numérotées avec des sous-points.", "Rédige un plan en 3 étapes numérotées, avec une courte description.",
    "Give me a 3-step numbered plan with details for each step.", "Write a plan with 3 numbered steps and explain each one.",
    "Create a numbered plan with 3 steps, with sub-points.", "Prepara un plan de 3 pasos numerados con detalles.",
    "Crea un plan de 3 pasos numerados y explica cada paso.", "Erstelle einen Plan mit 3 nummerierten Schritten und erkläre jeden Schritt.",
    "Erstelle einen Plan mit 3 nummerierten Schritten mit Unterpunkten.", "Crea un piano in 3 passaggi numerati con i dettagli.",
    "Scrivi un piano in 3 passi numerati e spiega ogni passo.", "Crie um plano em 3 passos numerados com detalhes.",
    "Crie um plano em 3 passos numerados e explique cada passo.", "请给出一个包含3个编号步骤的计划，并详细说明。",
  ]) assert.equal(answerFormat(request), null, request);
});

test("weekday names are distinct and in the requested language, one per line", () => {
  const requests = [
    ["Liste les 3 jours de la semaine en français, un par ligne, rien d’autre.", "mardi mercredi samedi"],
    ["List 3 days of the week in English, one per line, nothing else.", "Tuesday Wednesday Sunday"],
    ["Enumera 3 días de la semana en español, uno por línea, nada más.", "martes miércoles sábado"],
    ["Nenne die 3 Wochentage auf Deutsch, einen pro Zeile, sonst nichts.", "Dienstag Mittwoch Samstag"],
    ["Elenca 3 giorni della settimana in italiano, uno per riga, nient'altro.", "martedì mercoledì sabato"],
    ["Liste 3 dias da semana em português, um por linha, nada mais.", "terça-feira quarta-feira sábado"],
    ["用中文列出一周的 3 天，每行一个，不要别的内容。", "周二 星期三 星期天"],
  ];
  for (const [request, expected] of requests) {
    const format = answerFormat(request);
    assert.ok(format, request);
    const names = expected.split(" ");
    const lines = names.join("\n");
    assert.ok(format.accepts(lines));
    assert.ok(!format.instruction.includes(names[0]));
    for (const bad of [
      expected, names.join(", "), lines + "\nOK", "- " + lines, lines.replace(names[1], names[0].toUpperCase()),
      lines.replace(names[0], "OK"), lines.replace(names[1], ""), names.slice(0, 2).join("\n"),
    ]) assert.equal(format.accepts(bad), false, bad);
  }
  assert.equal(answerFormat("列出一周的2天，每行一个。")?.accepts("星期日\n周天"), false);
  assert.equal(answerFormat("Liste 2 dias da semana, um por linha.")?.accepts("segunda\nsegunda-feira"), false);
});

test("ordinary text, questions, quoted instructions and ambiguous constraints are left alone", () => {
  for (const request of [
    "", "J’ai préparé un plan en 3 étapes numérotées.", "Prépare un plan en quelques étapes numérotées.",
    "Explique pourquoi un plan en 4 étapes numérotées serait utile.", "Donne un plan en 3 étapes.",
    "Donne un plan en 3 étapes numérotées ?", "Donne un plan en 3 étapes numérotées ou plus.",
    "Donne un plan en 3 étapes numérotées puis envoie-le.", "Traduis « Liste 3 jours de la semaine, un par ligne ».",
    "Donne un plan en 3 étapes numérotées avec un résumé.", "Give me a 5-step numbered plan as a table.",
    "Tell me about a 3-step numbered plan.", "List 4 days of the week.", "Create a numbered plan with 3 to 5 steps.",
    "List 8 days of the week, one per line.", "Liste les 4 prochains jours, un par ligne.",
    "Nenne 3 Wochentage pro Projekt.", "请用中文解释一周的7天，每行一个。",
  ]) assert.equal(answerFormat(request), null, request);
});
