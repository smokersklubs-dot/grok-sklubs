/**
 * Workflow Studio (WF02) — the template library, shared by the web editor (« Modèles ») and the AI composer
 * (workflow-composer.ts). A template is a graph without owner or id; `instantiate` makes it a draft for one owner, with
 * the chosen companion on every node that needs one. Titles and descriptions are i18n keys on the web
 * (`wf.tpl.<id>.title` / `.desc`); the French labels below are node labels the owner can rename.
 */
import { defaultConfig, nodeDef } from "./workflownodes.js";

export interface TemplateNode { id: string; type: string; label: string; config?: Record<string, unknown> }
export interface TemplateEdge { source: string; target: string; sourceHandle?: string }
export interface WorkflowTemplate { id: string; icon: string; name: string; nodes: TemplateNode[]; edges: TemplateEdge[] }

const chain = (...ids: string[]): TemplateEdge[] => ids.slice(1).map((id, i) => ({ source: ids[i]!, target: id }));

export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    id: "daily-post", icon: "social", name: "Post quotidien à 9 h",
    nodes: [
      { id: "trigger", type: "trigger.schedule", label: "Chaque jour à 9 h", config: { cron: "0 9 * * *", timezone: "Europe/Paris" } },
      { id: "write", type: "agent.ask", label: "Rédiger le post", config: { instructions: "Écris un post court et engageant pour les réseaux sociaux de la marque, avec un appel à l’action. Réponds avec le texte du post seulement.", maxTokens: 800 } },
      { id: "visual", type: "design.creation", label: "Préparer le visuel", config: { title: "Visuel du post du jour", brief: "{{nodes.write.text}}" } },
      { id: "check", type: "human.approval", label: "Validation", config: { message: "Valider le post du jour avant de créer le brouillon social ?\n\n{{nodes.write.text}}" } },
      { id: "social", type: "social.draft", label: "Brouillon Social Studio", config: { title: "Post du jour", text: "{{nodes.write.text}}", platforms: ["instagram", "linkedin"], altText: "" } },
      { id: "report", type: "report.summary", label: "Rapport", config: { title: "Post du jour prêt", body: "Brouillon social : {{nodes.social.draftId}} (non publié). Création : {{nodes.visual.slug}}." } },
    ],
    edges: chain("trigger", "write", "visual", "check", "social", "report"),
  },
  {
    id: "manual-check", icon: "approval", name: "Demande validée",
    nodes: [
      { id: "trigger", type: "trigger.manual", label: "Exécuter" },
      { id: "ask", type: "agent.ask", label: "Préparer la réponse", config: { instructions: "Résume en trois points ce que tu ferais pour : {{trigger.payload.request}}", maxTokens: 600 } },
      { id: "check", type: "human.approval", label: "Validation", config: { message: "Valider cette proposition ?\n\n{{nodes.ask.text}}" } },
      { id: "report", type: "report.summary", label: "Rapport", config: { title: "Proposition validée", body: "{{nodes.ask.text}}" } },
    ],
    edges: chain("trigger", "ask", "check", "report"),
  },
  {
    id: "mail-triage", icon: "trigger", name: "Tri des e-mails reçus",
    nodes: [
      { id: "trigger", type: "trigger.email", label: "E-mail reçu" },
      { id: "classify", type: "agent.ask", label: "Classer l’e-mail", config: { instructions: "Classe cet e-mail en un seul mot, « urgent » ou « normal ».\nSujet : {{trigger.payload.subject}}\n{{trigger.payload.text}}", maxTokens: 50 } },
      { id: "route", type: "logic.switch", label: "Urgent ?", config: { value: "{{nodes.classify.text}}", cases: ["urgent", "normal"] } },
      { id: "urgent", type: "agent.delegate", label: "Créer une tâche", config: { title: "E-mail urgent : {{trigger.payload.subject}}", description: "{{trigger.payload.text}}" } },
      { id: "report", type: "report.summary", label: "Rapport", config: { title: "E-mail trié", body: "{{trigger.payload.subject}} → {{nodes.classify.text}}" } },
    ],
    edges: [{ source: "trigger", target: "classify" }, { source: "classify", target: "route" }, { source: "route", target: "urgent", sourceHandle: "case_0" }, { source: "route", target: "report", sourceHandle: "case_1" }, { source: "route", target: "report", sourceHandle: "default" }, { source: "urgent", target: "report" }],
  },
  {
    id: "weekly-watch", icon: "report", name: "Veille hebdomadaire",
    nodes: [
      { id: "trigger", type: "trigger.schedule", label: "Chaque lundi à 8 h", config: { cron: "0 8 * * 1", timezone: "Europe/Paris" } },
      { id: "fetch", type: "data.http", label: "Lire la source", config: { method: "GET", url: "https://example.com/feed.json", timeoutSec: 20 } },
      { id: "summary", type: "agent.ask", label: "Résumer", config: { instructions: "Résume les nouveautés suivantes en cinq puces :\n{{nodes.fetch.body}}", maxTokens: 900 } },
      { id: "report", type: "report.summary", label: "Rapport", config: { title: "Veille de la semaine", body: "{{nodes.summary.text}}" } },
    ],
    edges: chain("trigger", "fetch", "summary", "report"),
  },
  {
    id: "file-intake", icon: "layers", name: "Nouveaux fichiers",
    nodes: [
      { id: "trigger", type: "trigger.file", label: "Nouveau fichier", config: { folder: "uploads/" } },
      { id: "each", type: "logic.loop", label: "Pour chaque fichier", config: { list: "{{trigger.payload.files}}", maxIterations: 10 } },
      { id: "describe", type: "agent.ask", label: "Décrire le fichier", config: { instructions: "Propose un nom clair et une ligne de description pour le fichier « {{item}} ».", maxTokens: 200 } },
      { id: "report", type: "report.summary", label: "Rapport", config: { title: "Fichiers reçus", body: "{{trigger.payload.count}} fichier(s) traités." } },
    ],
    edges: [{ source: "trigger", target: "each" }, { source: "each", target: "describe", sourceHandle: "each" }, { source: "each", target: "report", sourceHandle: "done" }],
  },
  {
    id: "webhook-reply", icon: "apps", name: "Webhook → réponse validée",
    nodes: [
      { id: "trigger", type: "trigger.webhook", label: "Webhook reçu" },
      { id: "check", type: "logic.condition", label: "Message présent ?", config: { left: "{{trigger.payload.message}}", op: "notEmpty" } },
      { id: "answer", type: "agent.ask", label: "Rédiger la réponse", config: { instructions: "Rédige une réponse polie à : {{trigger.payload.message}}", maxTokens: 600 } },
      { id: "approve", type: "human.approval", label: "Validation", config: { message: "Envoyer cette réponse ?\n\n{{nodes.answer.text}}" } },
      { id: "report", type: "report.summary", label: "Rapport", config: { title: "Réponse prête", body: "{{nodes.answer.text}}" } },
    ],
    edges: [{ source: "trigger", target: "check" }, { source: "check", target: "answer", sourceHandle: "true" }, { source: "answer", target: "approve" }, { source: "approve", target: "report" }, { source: "check", target: "report", sourceHandle: "false" }],
  },
];

export const templateById = (id: string) => WORKFLOW_TEMPLATES.find((t) => t.id === id);

/** A template as a draft graph of one owner: typed nodes with their default config, the companion filled in. */
export function instantiateTemplate(t: WorkflowTemplate, o: { id: string; ownerId: string; botId?: string; name?: string }) {
  const NEEDS_BOT = new Set(["agent.ask", "agent.delegate", "design.creation", "trigger.email", "trigger.file"]);
  const nodes = t.nodes.map((n) => {
    const def = nodeDef(n.type)!;
    const config: Record<string, unknown> = { ...defaultConfig(n.type), ...structuredClone(n.config ?? {}) };
    if (NEEDS_BOT.has(n.type) && o.botId && !config.botId) config.botId = o.botId;
    return { id: n.id, kind: def.category, type: n.type, label: n.label, config };
  });
  const edges = t.edges.map((e, i) => ({ id: `e${i + 1}_${e.source}_${e.target}`.slice(0, 80), source: e.source, target: e.target, ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}) }));
  return { id: o.id, ownerId: o.ownerId, version: 1 as const, status: "draft" as const, name: (o.name ?? t.name).slice(0, 120), nodes, edges };
}
