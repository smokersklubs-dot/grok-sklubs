/**
 * The gallery's « app » page (section=app): the real signed-in shell — destinations sidebar (rail on a tablet, bottom bar
 * and « Plus » on a phone), Accueil and its tabs, Conversations, Missions, Créations, Connaissances, Agents,
 * Applications — on the « Centre de commandement » team (commandFixtures.ts), the Today report and a conversation, so
 * the redesign (docs/experience/MISE-EN-OEUVRE.md) can be looked at and photographed at 390, 768 and 1440 px.
 *
 *   ?dev=gallery&section=app&embed=1               Accueil
 *   &view=conversations|agents|apps|knowledge|missions|creations|decisions|command|today   another screen
 *   &mission=demo_mis_pack, &creation=demo_cre_pack   a mission's or a création's page (sample data, workFixtures.ts)
 *   &settings=general                              Réglages open on a section
 *   &plus=1                                        (phone) the « Plus » sheet open
 *   &offline=1                                     the connection to the server lost
 *   &ui=ar                                         the interface in Arabic (right to left)
 */
import { useEffect, useState } from "react";
import { Shell } from "../App";
import { useStore } from "../store";
import type { AppSection } from "../store";
import { chatRows, GALLERY_BOT_ID, NOW, type FixtureOptions } from "./fixtures";
import { commandFixture, commandStoreState } from "./commandFixtures";
import { galleryFile, workFixture, workGet } from "./workFixtures"; // lot B: sample missions and créations
import { setGalleryFileSource } from "../lib/missionView";

const MIN = 60_000;
const JUNO = "cmd_juno";

/** The few answers the shell needs that the shared fake server does not give (models, voice, telephony, tools…). */
function installAppApi(o: FixtureOptions): void {
  const inner = window.fetch.bind(window);
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  const work = workFixture(o);
  setGalleryFileSource(galleryFile);
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
    const path = url.pathname.slice(4);
    if ((init?.method ?? "GET").toUpperCase() === "GET" && url.pathname.startsWith("/api/")) {
      if (path === "/models") return json({ models: [{ ref: "claude-code:sonnet", provider: "claude-code", model: "sonnet", kind: "subscription", engine: "claude-code" }, { ref: "openrouter:google/gemini-2.5-flash", provider: "openrouter", model: "google/gemini-2.5-flash", kind: "api" }] });
      if (path === "/voice") return json({ status: { mode: "server", stt: "whisper-cpp", tts: "piper", reason: "" }, settings: {} });
      if (path === "/telephony") return json({ twilio: { connected: false }, numbers: [], whatsapp: { connected: false } });
      if (path === "/push") return json({ publicKey: "gallery", devices: [], settings: {} });
      { const w = workGet(work, path, url.searchParams); if (w) return json(w); } // Missions and Créations (workFixtures.ts)
      if (path === "/tasks") return json({ tasks: [
        { id: "t1", botId: "cmd_atlas", title: L("Article de blog : guide des tailles", "Blog post: size guide"), state: "needs_input", note: L("Attend ton accord pour publier", "Waiting for your OK to publish"), createdAt: NOW - 3 * 60 * MIN, updatedAt: NOW - 6 * MIN },
        { id: "t2", botId: JUNO, title: L("Trouver trois fournisseurs d'emballages moins chers", "Find three cheaper packaging suppliers"), state: "working", note: "", createdAt: NOW - 2 * 60 * MIN, updatedAt: NOW - MIN },
        { id: "t3", botId: "cmd_nova", title: L("12 visuels pour Instagram", "12 visuals for Instagram"), state: "done", note: "", createdAt: NOW - 6 * 60 * MIN, updatedAt: NOW - 5 * 60 * MIN },
      ] });
      if (path === "/livedocs") return json({ docs: [] });
      if (path === "/connectors") return json({ connectors: useStore.getState().connectors ?? [] });
      if (path === "/native") return json(useStore.getState().native ?? { apps: [], vendors: [], accounts: [] });
      // The Today report and « Décisions » name the gallery's own bot: here it is Juno of the command team.
      if (path === "/today" || path === "/inbox") {
        const text = await (await inner(input, init)).text();
        return new Response(text.split(GALLERY_BOT_ID).join(JUNO), { status: 200, headers: { "Content-Type": "application/json" } });
      }
    }
    return inner(input, init);
  };
}

export function GalleryApp({ o }: { o: FixtureOptions }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    installAppApi(o);
    const p = new URLSearchParams(location.search);
    const team = commandStoreState(commandFixture({ ...o, empty: false }));
    const live = team.live;
    // The command team's bots, completed with what an open conversation reads (voice, tools, generation).
    const bots = Object.fromEntries(Object.entries(team.bots).map(([id, b]) => [id, { ...b, voice: { lang: "auto" } }]));
    const rows = chatRows(o).map((r) => ({ ...r, botId: JUNO }));
    useStore.setState({
      user: { id: "gallery-user", email: "lea@example.com", name: "Léa", locale: o.lang },
      boot: "ready", bots, live, selectedId: JUNO, detailsOpen: false, online: p.get("offline") !== "1", sentinel: true,
      threads: { [JUNO]: { generation: 1, rows, loaded: true, loading: false, loadingEarlier: false, hasMore: false, error: null } },
      computer: { kind: "linux", browser: true, desktops: [{ botId: JUNO, open: true, url: null, lastUsedAt: NOW - MIN }, { botId: "cmd_atlas", open: true, url: null, lastUsedAt: NOW - 6 * MIN }], maxDesktops: 5 },
      connectors: [
        { id: "c_github", name: "GitHub", url: "https://api.githubcopilot.com/mcp/", hasToken: true, auth: "oauth", status: "ready", error: null, tools: [] },
        { id: "c_notion", name: "Notion", url: "https://mcp.notion.com/mcp", hasToken: false, auth: "oauth", status: "needs_auth", error: null, tools: [] },
        { id: "c_linear", name: "Linear", url: "https://mcp.linear.app/sse", hasToken: true, auth: "token", status: "error", error: "502", errorStatus: 502, tools: [] },
      ],
      native: { apps: [], vendors: [], accounts: [{ id: "na_gmail", app: "gmail", label: "", name: "Gmail — lea@example.com", identity: "lea@example.com", status: "ready", error: null, createdAt: NOW - 30 * 24 * 60 * MIN }] },
      imageGeneration: true, video: { provider: null, higgsfield: false },
    } as never);
    const settings = p.get("settings");
    if (settings) useStore.getState().openAppSettings(settings as AppSection);
    setReady(true);
    if (p.get("plus") === "1") window.setTimeout(() => document.querySelector<HTMLButtonElement>('.phone-bar [data-dest="more"]')?.click(), 300);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return ready ? <Shell /> : null;
}
