import type { Hono } from "hono";
import { z } from "zod";
import { serveControlMcp } from "./botmcp.js";
import { config } from "./config.js";
import { connectors } from "./connectors.js";
import { CrmError, sklubsCrm } from "./sklubs-crm.js";
import { privateCrmDraft } from "./sklubs-crm-operations.js";
import { collectCrmNews, crmNewsCounts, crmNewsCursor, crmNewsFields } from "./sklubs-crm-events.js";
import type { UserRecord } from "./store.js";
import { refusalText } from "./apierrors.js";

type Env = { Variables: { user: UserRecord } };
const path = "/api/v1/sklubs-crm/mcp";
const text = (max: number, min = 1) => z.string().trim().min(min).max(max);
const uuid = z.uuid();
const money = z.string().regex(/^(?:0|[1-9]\d{0,10})(?:[.,]\d{1,2})?$/).transform(v => v.replace(",", "."));
const kinds = {
  client_receipt: "Paiement client", factory_payment: "Paiement usine", freight_payment: "Paiement transport",
  profit_share: "Versement de bénéfice", advance_repayment: "Remboursement d’avance", client_refund: "Remboursement client",
  other_expense: "Autres frais",
} as const;
const deskLink = (route: string) => new URL(route, config.publicUrl).href;
const crm = sklubsCrm.mcpRequest;
type ToolEnv = { user: UserRecord; signal: AbortSignal };
type Result = Record<string, unknown>;

function tool<T extends z.ZodType>(
  name: string, description: string, schema: T, readOnly: boolean,
  run: (args: z.output<T>, env: ToolEnv) => Promise<Result>,
) {
  return {
    name, description, scope: null, inputSchema: z.toJSONSchema(schema, { io: "input" }),
    annotations: { readOnlyHint: readOnly, destructiveHint: false, idempotentHint: readOnly, openWorldHint: false },
    run: (args: unknown, env: ToolEnv) => run(schema.parse(args), env),
  };
}

function projectName(record: unknown, id: string) {
  const project = z.object({ id: uuid, title: z.string(), reference: z.string().nullish() }).parse(record);
  if (project.id !== id) throw new Error("Projet différent du dossier demandé.");
  return [project.reference, project.title].filter(Boolean).join(" · ");
}

const tools = [
  tool("crm_chercher", "Recherche dans le CRM un client, un projet, un devis, une commande, un fournisseur, une conversation, un document ou une tâche. Les détails s’ouvrent dans un lien privé.",
    z.object({ terme: text(160, 2), type: z.enum(["brands","contacts","projects","quotes","sales_orders","suppliers","conversations","documents","payment_records","tasks"]).optional() }).strict(),
    true, async ({ terme, type }, { user, signal }) => {
      const query = new URLSearchParams({ q: terme, limit: "15" });
      if (type) query.set("category", type);
      const parsed = z.object({ items: z.array(z.object({ id: uuid, category: z.string(), label: z.string().nullish() })), nextOffset: z.number().nullable() })
        .parse(await crm(user, "search?" + query, signal));
      const résultats = parsed.items.map(r => [r.category, r.label ?? r.id] as [string, string]);
      return { nombre: résultats.length, résultats: parsed.items.map(({ id, category }) => ({ id, category })),
        lien_privé: privateCrmDraft(user, "Résultats CRM", résultats.length ? résultats : [["Recherche", "Aucun résultat"]]) };
    }),
  tool("crm_demande_preparer", "Prépare une demande client, rattachée à un client existant, pour validation humaine.",
    z.object({ client: text(160, 2), demande: text(2000, 3) }).strict(), false, async ({ client, demande }, { user, signal }) => {
      const id = await sklubsCrm.findClient(user, client, signal);
      const receipt = await sklubsCrm.propose(user, id, demande, signal);
      return { statut: "en attente", reçu: deskLink(sklubsCrm.linkToVerifiedClient(user, id, receipt)), validation: deskLink("/api/crm/approvals") };
    }),
  tool("crm_validations_ouvrir", "Ouvre dans Sklubot les demandes client en attente et leur validation humaine.", z.object({}).strict(), true,
    async (_args, { user }) => { sklubsCrm.approvalsOrigin(user); return { lien_privé: deskLink("/api/crm/approvals") }; }),
  tool("crm_estimations_lister", "Liste les estimations de coût d’un projet existant. Utiliser uniquement approvedVersionId pour préparer un devis.",
    z.object({ projet: uuid }).strict(), true, async ({ projet }, { user, signal }) => {
      const query = new URLSearchParams({ projectId: projet, limit: "25" });
      const seen = await crm(user, "read/records/estimates?" + query, signal);
      const result = z.object({ items: z.array(z.object({ id: uuid, approved_version_id: uuid.nullish(), status: z.string() })) }).parse(seen);
      return { estimations: result.items.map(item => ({ id: item.id, approvedVersionId: item.approved_version_id, statut: item.status })) };
    }),
  tool("crm_devis_creer", "Prépare un devis client brouillon à partir des estimations approuvées du même projet. Le clic humain enregistre le devis dans le CRM.",
    z.object({ projet: uuid, estimations_approuvées: z.array(uuid).min(1).max(10), référence: text(160),
      conditions: text(2000, 3), destinataire: text(160).optional(), tva_points_de_base: z.number().int().min(0).max(10000) }).strict(),
    false, async (args, { user, signal }) => {
      const ids = [...new Set(args.estimations_approuvées)];
      const [project, ...estimates] = await Promise.all([
        crm(user, "read/records/projects/" + args.projet, signal),
        ...ids.map(id => crm(user, "read/records/estimate_versions/" + id, signal)),
      ]);
      const label = projectName(project, args.projet);
      const versions = z.array(z.object({ project_id: uuid, currency: z.string(), proposed_revenue: z.coerce.string() })).parse(estimates);
      if (versions.some(version => version.project_id !== args.projet || version.currency !== versions[0]?.currency)) {
        throw new Error("Les coûts approuvés doivent relever du projet et de la même devise.");
      }
      const fields: [string, string][] = [["Projet", label], ["Référence", args.référence], ["Destinataire", args.destinataire ?? "Client du dossier"],
        ["Conditions", args.conditions], ["TVA", (args.tva_points_de_base / 100) + " %"],
        ["Estimations de vente HT", versions.map(v => v.proposed_revenue + " " + v.currency.trim()).join("\n")]];
      const lien_privé = privateCrmDraft(user, "Créer un devis brouillon", fields, { kind: "quote_create", payload: {
        estimateVersionIds: ids, reference: args.référence, recipientName: args.destinataire, taxBasisPoints: args.tva_points_de_base, conditions: args.conditions,
      } });
      return { statut: "confirmation humaine requise", lien_privé };
    }),
  tool("crm_devis_modifier", "Prépare une nouvelle version d’un devis non accepté. Demander le motif, et seulement les valeurs explicitement fournies.",
    z.object({ devis: uuid, motif: text(2000, 3), prix_unitaire: money.optional(), conditions: text(2000, 3).optional(),
      destinataire: text(160).optional(), tva_points_de_base: z.number().int().min(0).max(10000).optional() }).strict(),
    false, async (args, { user, signal }) => {
      if ([args.prix_unitaire, args.conditions, args.destinataire, args.tva_points_de_base].every(v => v === undefined)) {
        throw new Error("Précise au moins un champ à modifier.");
      }
      const quote = z.object({ project_id: uuid, reference: z.string(), version: z.number().int().positive(), status: z.string() })
        .parse(await crm(user, "read/records/quotes/" + args.devis, signal));
      if (!["draft", "sent", "negotiation"].includes(quote.status)) throw new Error("Ce devis est clos. Crée un nouveau devis pour le remplacer.");
      const project = projectName(await crm(user, "read/records/projects/" + quote.project_id, signal), quote.project_id);
      const fields: [string, string][] = [["Projet", project], ["Devis", quote.reference], ["Version actuelle", String(quote.version)], ["Motif", args.motif]];
      if (args.prix_unitaire !== undefined) fields.push(["Nouveau prix unitaire", args.prix_unitaire]);
      if (args.destinataire !== undefined) fields.push(["Nouveau destinataire", args.destinataire]);
      if (args.conditions !== undefined) fields.push(["Nouvelles conditions", args.conditions]);
      if (args.tva_points_de_base !== undefined) fields.push(["Nouvelle TVA", (args.tva_points_de_base / 100) + " %"]);
      return { statut: "confirmation humaine requise", lien_privé: privateCrmDraft(user, "Réviser un devis", fields, {
        kind: "quote_revise", quoteId: args.devis, payload: { version: quote.version, reason: args.motif,
          unitPrice: args.prix_unitaire, conditions: args.conditions, recipientName: args.destinataire, taxBasisPoints: args.tva_points_de_base },
      }) };
    }),
  tool("crm_mouvement_preparer", "Prépare une écriture déclarative du grand livre sur un dossier, pour confirmation humaine. N’envoie pas d’argent. Requiert les valeurs fournies ou vérifiées. Un remboursement client cite l’affectation du paiement d’origine.",
    z.object({ projet: uuid, nature: z.enum(Object.keys(kinds) as (keyof typeof kinds)[]), montant: money, devise: z.enum(["EUR","USD","CNY"]), émetteur: text(120),
      destinataire: text(120), date: z.iso.date(), motif: text(300, 3), preuve_ou_source: text(1200, 3), référence: text(160).optional(),
      affectation_remboursée: uuid.optional() }).strict(), false, async (args, { user, signal }) => {
      if (!(Number(args.montant) > 0) || args.date > new Date().toISOString().slice(0, 10) ||
        args.émetteur.toLowerCase() === args.destinataire.toLowerCase()) throw new Error("Vérifie le montant, la date et les parties.");
      if ((args.nature === "client_refund") !== !!args.affectation_remboursée) throw new Error("Le remboursement client exige l’affectation d’origine.");
      const project = projectName(await crm(user, "read/records/projects/" + args.projet, signal), args.projet);
      const state = args.nature === "client_receipt" || args.nature === "client_refund" ? "received" : "sent";
      const fields: [string, string][] = [["Dossier", project], ["Nature", kinds[args.nature]], ["Montant", args.montant + " " + args.devise],
        ["Émetteur", args.émetteur], ["Destinataire", args.destinataire], ["Date réelle", args.date], ["Motif", args.motif],
        ["Source", args.preuve_ou_source], ["Impact", "Le grand livre recalcule les totaux de ce dossier et du client selon la nature du mouvement."]];
      if (args.référence) fields.push(["Référence", args.référence]);
      if (args.affectation_remboursée) fields.push(["Affectation remboursée", args.affectation_remboursée]);
      return { statut: "confirmation humaine requise", lien_privé: privateCrmDraft(user, "Inscrire un mouvement dans le grand livre", fields, {
        kind: "money_record", payload: { amount: args.montant, currency: args.devise, sender: args.émetteur,
          recipient: args.destinataire, occurredOn: args.date, state, reference: args.référence, source: args.preuve_ou_source,
          allocations: [{ projectId: args.projet, kind: args.nature, amount: args.montant, purpose: args.motif, reversesAllocationId: args.affectation_remboursée }] },
      }) };
    }),
  tool("crm_totaux_lire", "Ouvre les totaux officiels du grand livre et, si demandé, ceux d’un projet ou d’un client. Les chiffres restent dans Sklubot.",
    z.object({ projet: uuid.optional(), client: text(160).optional() }).strict(), true,
    async ({ projet, client }, { user, signal }) => {
      const ledger = z.object({
        received: z.string(), used: z.string(), remainingToReceive: z.string(), receivedComplete: z.boolean(),
        byProject: z.array(z.object({ projectId: uuid, reference: z.string(), client: z.string(), received: z.string().nullable(), spent: z.string() })),
        byClient: z.array(z.object({ client: z.string(), received: z.string() })),
      }).parse(await crm(user, "read/money/ledger", signal));
      const fields: [string, string][] = [["Total reçu HT", ledger.received + " €"], ["Total utilisé", ledger.used + " €"],
        ["Reste à recevoir", ledger.remainingToReceive + " €"]];
      if (!ledger.receivedComplete) fields.push(["Données incomplètes", "Certaines écritures n’ont pas encore de conversion ou de détail HT."]);
      if (projet) {
        const row = ledger.byProject.find(item => item.projectId === projet);
        if (!row) throw new Error("Dossier absent du grand livre.");
        fields.push(["Dossier", row.reference + " · " + row.client], ["Reçu HT pour ce dossier", row.received ? row.received + " €" : "Non calculé"], ["Dépenses du dossier", row.spent + " €"]);
      }
      if (client) {
        const matches = ledger.byClient.filter(item => item.client.toLowerCase() === client.toLowerCase());
        for (const row of matches) fields.push(["Reçu HT · " + row.client, row.received + " €"]);
        if (!matches.length) fields.push(["Client", "Aucun encaissement trouvé sous ce nom exact."]);
      }
      return { lien_privé: privateCrmDraft(user, "Totaux du grand livre CRM", fields) };
    }),
  tool("crm_nouvelles_lire", "Lit ce qui s’est passé dans le CRM depuis la dernière lecture : demandes client, propositions acceptées ou refusées, étapes de projet, argent, e-mails reçus, colis, tâches. Donne le nombre par type et un lien privé avec le détail. À utiliser pour un point ou un rapport, ou dans une routine. « relire_depuis » relit à partir d’un numéro sans rien oublier.",
    z.object({ relire_depuis: z.number().int().min(0).optional() }).strict(), true, async ({ relire_depuis }, { user, signal }) => {
      const after = relire_depuis ?? crmNewsCursor.get(user.id);
      let read;
      try { read = await collectCrmNews(user, after, signal, crm); }
      catch (error) {
        if (error instanceof CrmError && error.status === 403) return { statut: "jeton refusé", message: "Le CRM refuse le jeton de ce compte (absent, faux ou révoqué). Rien n’a été lu : préviens Lemexx pour le renouveler." };
        throw error;
      }
      if (!read.events.length) { crmNewsCursor.set(user.id, read.next); return { nombre: 0, statut: "à jour", dernier_numéro: read.next }; }
      const lien_privé = privateCrmDraft(user, "Nouvelles du CRM", crmNewsFields(read.events, user.locale));
      crmNewsCursor.set(user.id, read.next); // only once the page exists: a failure above leaves the news unread
      return { nombre: read.events.length, par_type: crmNewsCounts(read.events), dernier_numéro: read.next, reste_à_lire: read.more,
        références: read.events.slice(-50).map(e => ({ numéro: e.id, type: e.kind, client: e.brandId ?? undefined, projet: e.projectId ?? undefined })), lien_privé };
    }),
  tool("crm_conversation_fils", "Liste les fils d’une conversation du CRM avant de choisir celui à lire.", z.object({ conversation: uuid }).strict(), true,
    async ({ conversation }, { user, signal }) => {
      const raw = await crm(user, "read/chat/conversations/" + conversation + "/threads", signal);
      const result = z.object({ threads: z.array(z.object({ id: uuid, title: z.string(), archived_at: z.string().nullish() })) }).parse(raw);
      const threads = result.threads.filter(thread => !thread.archived_at).slice(0, 25);
      return { fils: threads.map(({ id }) => ({ id })), nombre: threads.length,
        lien_privé: privateCrmDraft(user, "Fils de la conversation CRM", threads.map(thread => [thread.title, thread.id])) };
    }),
  tool("crm_conversation_lire", "Ouvre les messages d’un fil déjà enregistré dans le CRM. Pour une boîte mail Gmail ou Outlook, utiliser son application connectée.",
    z.object({ fil: uuid }).strict(), true, async ({ fil }, { user, signal }) => {
      const raw = await crm(user, "read/chat/threads/" + fil + "/messages?limit=20", signal);
      const messages = z.object({ items: z.array(z.record(z.string(), z.unknown())) }).parse(raw).items;
      const fields: [string, string][] = messages.map(message =>
        [String(message.created_at ?? message.sent_at ?? "Message"), String(message.body ?? message.text ?? message.content ?? "").slice(0, 5000)]);
      return { nombre: messages.length, lien_privé: privateCrmDraft(user, "Messages du CRM", fields) };
    }),
];

const refusal = (message: string) => ({ isError: true, content: [{ type: "text" as const, text: message }] });

export function registerCrmMcpPublic(api: Hono<Env>) {
  api.on(["GET", "POST", "DELETE"], "/v1/sklubs-crm/mcp", async c => {
    const origin = c.req.header("origin");
    if (origin && origin !== new URL(config.publicUrl).origin) return c.json({ error: refusalText(c, "Origin refused") }, 403);
    const user = sklubsCrm.connectorUser(c.req.header("authorization"));
    if (!user) return c.json({ error: refusalText(c, "CRM credential required") }, 401, { "www-authenticate": "Bearer", "cache-control": "no-store" });
    if (c.req.method !== "POST") return c.body(null, 405, { allow: "POST" });
    return serveControlMcp(c, "sklubs-crm", tools, async (name, args, signal) => {
      const selected = tools.find(item => item.name === name);
      if (!selected) return refusal("Action CRM inconnue.");
      try {
        const output = await selected.run(args, { user, signal });
        return { content: [{ type: "text", text: JSON.stringify(output) }] };
      } catch (error) {
        if (error instanceof z.ZodError) return refusal("Paramètres manquants ou invalides. Vérifie " + error.issues.map(issue => issue.path.join(".")).filter(Boolean).join(", ") + ".");
        if (error instanceof CrmError) return refusal("Le CRM a refusé la demande ou le dossier est inaccessible. Vérifie la référence et les droits.");
        return refusal("La préparation a échoué. Vérifie les informations ou réessaie si le CRM est indisponible.");
      }
    });
  });
}

export function registerCrmMcpConnect(api: Hono<Env>) {
  api.get("/crm/mcp/status", c => {
    try { sklubsCrm.checkAccess(c.get("user")); return c.json({ available: true }, 200, { "cache-control": "no-store" }); }
    catch { return c.json({ available: false }, 200, { "cache-control": "no-store" }); }
  });
  api.post("/crm/mcp/connect", async c => {
    try { return c.json({ connector: await connectCrmMcp(c.get("user")) }); }
    catch (error) {
      if (error instanceof CrmError) return c.json({ error: refusalText(c, "CRM connector unavailable for this account.") }, error.status);
      return c.json({ error: refusalText(c, "The CRM MCP connection failed.") }, 502);
    }
  });
}

export async function connectCrmMcp(user: UserRecord) {
  const token = sklubsCrm.connectorToken(user);
  const url = deskLink(path);
  const existing = connectors.list(user.id).find(connector => connector.url === url);
  return existing ?? connectors.add(user.id, "SKLUBS CRM", url, { token });
}
