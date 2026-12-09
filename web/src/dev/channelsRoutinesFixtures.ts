/**
 * Fake answers for the channels and routines batch (fakeApi.ts): a routine's result destination and its last run's
 * checklist (RoutineDelivery.tsx), the « Nouvelle routine » preview (NewWork.tsx), Slack « Tester la connexion »
 * (SlackTest.tsx) and « Renvoyer ».
 */
import type { FixtureOptions } from "./fixtures";

type S = FixtureOptions & { empty?: boolean };

export function channelsRoutinesGet(path: string, s: S): unknown {
  const fr = s.lang === "fr";
  if (/^\/routines\/[^/]+\/delivery$/.test(path)) return {
    dest: s.empty ? "thread" : "group", target: s.empty ? "" : "grp_2", readOnly: !s.empty,
    choices: { telegram: true, slack: true, discord: false, matrix: false, signal: true, groups: [{ id: "grp_2", label: s.long ? "#general-annonces-de-l-atelier-et-de-la-logistique (slack)" : "#general (slack)" }], webhooks: s.empty ? [] : [{ id: "owh_1", label: "hooks.example.com" }] },
  };
  if (/^\/bots\/[^/]+\/routines\/live$/.test(path)) return { live: s.empty ? [] : [{ routineId: "rtn_gallery_nod", steps: 4, caption: null, activity: null, since: Date.now() - 120_000, awaiting: fr ? "ton accord pour envoyer l'e-mail" : "your approval to send the email", thread: 12 }] };
  if (/^\/routines\/[^/]+\/checklist$/.test(path)) return s.empty ? { parts: null, last: null } : {
    parts: ["a", "b", "c"],
    last: { runId: "run_1", updatedAt: Date.now() - 3600_000, items: [
      { part: fr ? "Lire les nouvelles du secteur" : "Read the industry's news", status: "done", note: fr ? "1. 14 articles lus" : "1. 14 articles read" },
      { part: s.long ? (fr ? "Envoyer le résumé par e-mail à toute l'équipe commerciale et logistique, avec les liens vers chaque source" : "Email the summary to the whole sales and logistics team, with links to each source") : (fr ? "Envoyer le résumé par e-mail" : "Email the summary"), status: "blocked", note: fr ? "2. lire et préparer seulement : brouillon prêt" : "2. read and prepare only: draft ready" },
      { part: fr ? "Préparer le message Slack" : "Draft the Slack message", status: "skipped", note: fr ? "3. rien de neuf pour l'équipe" : "3. nothing new for the team" },
    ] },
  };
  return undefined;
}

export function channelsRoutinesPost(path: string, s: S): unknown {
  const fr = s.lang === "fr";
  if (/^\/bots\/[^/]+\/channels\/slack\/test$/.test(path)) return { ok: false, appToken: "ok", missing: [{ scope: "reactions:write", why: fr ? "mettre les petits signes d'état sur tes messages" : "put the small status signs on your messages", optional: false }],
    message: fr ? "La connexion marche, mais Slack ne donne pas ces autorisations au bot : reactions:write (mettre les petits signes d'état sur tes messages). Ajoute-les dans OAuth & Permissions → Bot Token Scopes, puis réinstalle l'appli." : "The connection works, but Slack does not give the bot these permissions: reactions:write (put the small status signs on your messages). Add them under OAuth & Permissions → Bot Token Scopes, then reinstall the app." };
  if (/^\/bots\/[^/]+\/new-work\/preview$/.test(path)) return { kind: "routine", reason: fr ? "Ça revient à heures fixes : une routine." : "It runs again at set times: a routine." };
  if (/^\/bots\/[^/]+\/new-work$/.test(path)) return { kind: "routine" };
  if (/^\/routines\/[^/]+\/delivery$/.test(path)) return channelsRoutinesGet(path, s);
  if (/^\/bots\/[^/]+\/resend\/[^/]+$/.test(path)) return { ok: true };
  return undefined;
}
