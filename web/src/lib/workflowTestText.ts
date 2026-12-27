export const WORKFLOW_TEST_TEXT = {
  fr: {
    button: "Tester sans envoi", label: "Test d'atelier", hint: "Teste la logique avec les données fournies et les réponses épinglées. Aucun appel de service, aucune demande de validation réelle. Les résultats restent dans cet aperçu.",
    live: "Exécution réelle", liveHint: "Les appels non épinglés seront réellement exécutés. Les validations restent actives.",
    input: "Entrée du bloc", output: "Sortie du bloc", simulated: "Validation simulée", outcome: "Résultat du test",
    target: "Le test s'arrête au bloc choisi, sans exécuter les suivants. Si une réponse manque, épingle un échantillon dans les paramètres du bloc.",
    close: "Fermer le test"
  },
  en: {
    button: "Test without sending", label: "Studio test", hint: "Test the logic with sample input and pinned responses. No service call or real approval request. Results stay in this preview.",
    live: "Live run", liveHint: "Unpinned calls will really run. Approvals remain active.",
    input: "Block input", output: "Block output", simulated: "Simulated approval", outcome: "Test result",
    target: "The test stops at the selected block without running later steps. If a response is missing, pin a sample in the block settings.",
    close: "Close test"
  }
};
