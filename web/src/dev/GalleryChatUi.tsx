/**
 * Gallery « chatui » (section=chatui): the chat-and-interface batch on the real components, with the fake API (chatUiGet,
 * chatUiPost). The chat itself (pills, To / Cc on a card, the 👍 and new-note lines, « / », a kept draft) is shown on
 * section=chat (shots-chatui.mjs plays rows into it).
 *   view=convs     one conversation by hand: share (read-only link), archive, delete (ConversationActions.tsx)
 *   view=parallel  a second conversation of the same bot beside the first (ParallelChat.tsx; 1 100 px and wider)
 *   view=memory    the notes counter and several notes at once (MemoryBulk.tsx)
 *   view=journal   « Demander au journal » with an answer (JournalWhy.tsx)
 *   view=doctor    the Doctor with « Corriger » on the safe lines (DoctorSection.tsx)
 *   view=screen    the four screen problems (ScreenProblemView.tsx)
 *   view=error     a part that fails to draw, the rest of the page working (ErrorBoundary.tsx)
 */
import { useEffect, useState } from "react";
import { useStore } from "../store";
import type { Bot, Memory, Row } from "../types";
import { ConversationsModal } from "../components/Conversations";
import { ChatView } from "../components/ChatView";
import { Sidebar } from "../components/Sidebar";
import { SideChat } from "../components/SideChat";
import { MemoryCounter, useMemorySelection } from "../components/MemoryBulk";
import { JournalAsk } from "../components/JournalWhy";
import { DoctorSection } from "../components/DoctorSection";
import { ScreenProblemView } from "../components/ScreenProblemView";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { GRID_MIN_WIDTH, layoutClass, SIDE_MIN_WIDTH, useSideChat } from "../lib/sidechat";
import { chatRows, GALLERY_BOT_ID, NOW, type FixtureOptions } from "./fixtures";
import { chatBot } from "./GalleryChat";

const F = (o: FixtureOptions, fr: string, en: string) => (o.lang === "fr" ? fr : en);
const PARENT = 9001;

function Broken(): never { throw new Error("gallery: a part that cannot be drawn"); }

export function GalleryChatUi({ o }: { o: FixtureOptions }) {
  const view = new URLSearchParams(location.search).get("view") ?? "convs";
  const bot = chatBot(o);
  useEffect(() => {
    const base = chatRows(o);
    const extra: Row[] = view === "parallel" ? [
      { botId: bot.id, generation: 1, seq: PARENT, rev: 1, createdAt: NOW - 600_000, body: { kind: "message", role: "user", text: F(o, o.long ? "Prépare le bilan trimestriel complet des ventes par région, avec les graphiques et une note pour la banque" : "Prépare le bilan trimestriel", o.long ? "Prepare the full quarterly sales report by region, with charts and a note for the bank" : "Prepare the quarterly report") } },
      { botId: bot.id, generation: 1, seq: PARENT + 1, thread: PARENT, rev: 1, createdAt: NOW - 500_000, body: { kind: "message", role: "assistant", text: F(o, "Je commence par les ventes de septembre. Je te montre un premier tableau dans quelques minutes.", "I start with September's sales. I will show you a first table in a few minutes.") } },
    ] as Row[] : [];
    useStore.setState({
      // Drafts and sends belong to the signed-in account (lib/draftkeep.ts): the gallery is signed in as one person.
      user: { id: "gallery-user", email: "lea@example.com", name: "Léa", locale: "fr" },
      bots: { [bot.id]: bot }, selectedId: bot.id, view: "chat", detailsOpen: false, boot: "ready",
      threads: { [bot.id]: { generation: 1, rows: [...base, ...extra], loaded: true, loading: false, loadingEarlier: false, hasMore: false, error: null } },
      live: { [bot.id]: view === "parallel" ? { running: true, activity: { kind: "thinking", since: NOW - 30_000 }, awaiting: null, startedAt: NOW - 30_000, queued: 0, thread: PARENT, tasks: [{ thread: 0, running: false, activity: null, awaiting: null, startedAt: null }, { thread: PARENT, running: true, activity: { kind: "browsing", since: NOW - 30_000 }, awaiting: null, startedAt: NOW - 30_000 }] } : { running: false, activity: null, awaiting: null, startedAt: null, queued: 0 } },
    } as never);
    if (view === "parallel") useSideChat.getState().set([`${bot.id}~${PARENT}`, `${bot.id}~new`]);
    return () => useSideChat.getState().set([]);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = useStore((s) => !!s.threads[GALLERY_BOT_ID]);
  if (!ready) return null;
  if (view === "parallel") {
    // As App.tsx does (lib/sidechat.ts): nothing beside under 1 100 px, one column to 1 400 px, then the 2×2 grid.
    const w = window.innerWidth;
    const side = w < SIDE_MIN_WIDTH ? [] : w < GRID_MIN_WIDTH ? [`${bot.id}~${PARENT}`] : [`${bot.id}~${PARENT}`, `${bot.id}~new`];
    return (
      <div className={`shell gallery-app ${layoutClass(side.length)}`}>
        <Sidebar /><ChatView />{side.map((id) => <SideChat key={id} botId={id} />)}
      </div>
    );
  }
  if (view === "convs") return <ConversationsModal bot={bot} onClose={() => undefined} />;
  if (view === "memory") return <MemoryPreview bot={bot} o={o} />;
  if (view === "journal") return <div className="gallery-page is-auto settings-pane"><JournalAsk /></div>;
  if (view === "doctor") return <div className="gallery-page is-auto settings-pane"><DoctorSection /></div>;
  if (view === "screen") return (
    <div className="gallery-page is-auto viewer-gallery" style={{ background: "#111214", display: "grid", gap: 12, padding: 12 }}>
      {(["password", "expired", "asleep", "unreachable"] as const).map((p) => <ScreenProblemView key={p} problem={p} name={bot.name} onWake={() => undefined} onRetry={() => undefined} />)}
    </div>
  );
  return (
    <div className="gallery-page is-auto">
      <p>{F(o, "Le reste de la page marche toujours :", "The rest of the page still works:")} <button type="button" className="btn btn-small">OK</button></p>
      <ErrorBoundary area="gallery"><Broken /></ErrorBoundary>
      <ErrorBoundary area="gallery-compact" compact><Broken /></ErrorBoundary>
    </div>
  );
}

function MemoryPreview({ bot, o }: { bot: Bot; o: FixtureOptions }) {
  const texts = [F(o, "Préfère les réunions le matin", "Prefers meetings in the morning"), F(o, "Travaille avec Camille sur les devis", "Works with Camille on quotes"), o.long ? F(o, "Une note très longue pour voir si elle passe bien à la ligne sur un téléphone de 390 pixels sans jamais déborder de l'écran", "A very long note to check that it wraps on a 390 px phone without ever running off the screen") : F(o, "Aime le thé vert", "Likes green tea"), F(o, "Boutique de vélos à Nantes", "Bike shop in Nantes")];
  const [list] = useState<Memory[]>(() => texts.map((text, i) => ({ id: `mem_g${i}`, botId: bot.id, text, source: "chat", createdAt: NOW - i * 86_400_000, status: "active", quote: "", category: null, confidence: "once", confirmedAt: null, lastUsedAt: null })));
  const sel = useMemorySelection(bot, list);
  return (
    <div className="gallery-page is-auto settings-pane">
      <MemoryCounter bot={bot} total={212} />
      {sel.bar}
      <ul className="list">{list.map((m) => <li key={m.id} className="list-row is-card">{sel.box(m)}<div className="list-row-text"><span className="memory-text">{m.text}</span></div></li>)}</ul>
    </div>
  );
}

/** GET answers of the fake API for this section (undefined: not ours). */
export function chatUiGet(path: string, o: FixtureOptions): unknown {
  if (/^\/bots\/[^/]+\/conversations$/.test(path)) return { folders: [F(o, "Clients", "Clients")], conversations: [
    { generation: 3, title: F(o, "Devis de la salle de bains", "Bathroom quote"), autoTitle: true, pinned: false, folder: "", model: "", automatic: false, messages: 12, startedAt: NOW - 3600_000, lastAt: NOW - 600_000, current: true },
    { generation: 2, title: o.long ? F(o, "Bilan trimestriel complet des ventes par région avec les graphiques pour la banque", "Full quarterly sales report by region with charts for the bank") : F(o, "Bilan trimestriel", "Quarterly report"), autoTitle: true, pinned: true, folder: "Clients", model: "", automatic: false, messages: 40, startedAt: NOW - 5 * 86_400_000, lastAt: NOW - 4 * 86_400_000, current: false },
    { generation: 1, title: F(o, "Point du matin", "Morning brief"), autoTitle: true, pinned: false, folder: "", model: "", automatic: true, messages: 3, startedAt: NOW - 9 * 86_400_000, lastAt: NOW - 9 * 86_400_000, current: false },
  ] };
  if (/^\/bots\/[^/]+\/conversation-shares$/.test(path)) return { shares: [{ id: "cs_g1", generation: 2, url: "https://bots.example.test/api/conv-share/exemple", createdAt: NOW - 86_400_000, expiresAt: NOW + 6 * 86_400_000, revoked: false }] };
  if (path === "/doctor/fixes") return { safe: ["fs.data_dir.perms_readable", "fs.database.perms_world_readable", "fs.env.perms_group_readable"] };
  if (path === "/doctor") return { install: true, node: "v22.13.0", findings: [
    { checkId: "fs.database.perms_world_readable", severity: "critical", title: "doctor.fs.databaseWorldReadable", detail: "doctor.fs.fileReadable.detail", remediation: "chmod 600 sklubot.db", scope: "install" },
    { checkId: "auth.session_secret", severity: "critical", title: "doctor.secret", detail: "doctor.secret.detail", remediation: "openssl rand -hex 32", scope: "install" },
    { checkId: "fs.data_dir.perms_readable", severity: "warn", title: "doctor.fs.dataReadable", detail: "doctor.fs.dataReadable.detail", remediation: "chmod 700 <data>", scope: "install" },
    { checkId: "account.two_factor", severity: "ok", title: "doctor.twoFactor.ok", detail: "", scope: "account" },
  ], build: { version: "0.1.0", commit: "40b4f2a9c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6", builtAt: "2026-11-30T07:24:00.000Z" } };
  return undefined;
}
export function chatUiPost(path: string, o: FixtureOptions): unknown {
  if (path === "/journal/ask") return { answer: {
    question: "", period: "week", bot: "Léa", decision: null, kinds: ["mail"], words: [], matched: o.long ? 18 : 3, byDecision: { approval: 2, denied: 1 },
    cited: [
      { id: 481, at: NOW - 3600_000, botName: "Léa", label: F(o, "Envoyer un e-mail à Camille", "Send an e-mail to Camille"), tool: "gmail_main__mail_send", decision: "approval", quote: "", reason: "" },
      { id: 476, at: NOW - 26 * 3600_000, botName: "Léa", label: o.long ? F(o, "Envoyer un e-mail à camille.martin-dupont@une-adresse-tres-longue.example.com", "Send an e-mail to camille.martin-dupont@a-very-long-address.example.com") : F(o, "Envoyer un e-mail à Bob", "Send an e-mail to Bob"), tool: "gmail_main__mail_send", decision: "denied", quote: "", reason: "" },
      { id: 470, at: NOW - 50 * 3600_000, botName: "Léa", label: F(o, "Envoyer le devis", "Send the quote"), tool: "bot_email_send", decision: "approval", quote: F(o, "envoie le devis à Ana", "send the quote to Ana"), reason: "" },
    ],
  } };
  if (/^\/bots\/[^/]+\/conversations\/\d+\/shares$/.test(path)) return { share: { id: "cs_g2", generation: 2, url: "https://bots.example.test/api/conv-share/Zx8kq2Lm9PvN4rT1yU6wB3cD7eF0gH5j", createdAt: NOW, expiresAt: NOW + 7 * 86_400_000, revoked: false }, shares: [{ id: "cs_g2", generation: 2, url: "https://bots.example.test/api/conv-share/Zx8kq2Lm9PvN4rT1yU6wB3cD7eF0gH5j", createdAt: NOW, expiresAt: NOW + 7 * 86_400_000, revoked: false }, { id: "cs_g1", generation: 2, url: "https://bots.example.test/api/conv-share/exemple", createdAt: NOW - 86_400_000, expiresAt: NOW + 6 * 86_400_000, revoked: false }] };
  return undefined;
}
