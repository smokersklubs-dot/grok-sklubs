import { PrimaryMissionBriefs } from "./PrimaryMissionBriefs";
import { MissionChip, SurfaceBody, SurfaceTabs, useConversationMissions, useSurface } from "./ConversationMission";
import { MuteMenuItems } from "./ChatMute";
import { ConversationsModal } from "./Conversations"; import { PinnedStrip } from "./MessagePinDelete";
import { useEffect, useRef, useState } from "react"; import { trackUnread } from "../lib/chatreading";
import { useT, type Key } from "../i18n";
import { operationalState } from "../lib/agentProfile";
import { IDLE_LIVE, useStore } from "../store";
import { accentStyle, companionAccent } from "../lib/colors";
import { botTitle } from "../lib/format";
import { BotAvatar } from "./Avatar";
import { CallBar } from "./CallBar";
import { CallHeadButton } from "./CallHeadButton";
import { Composer } from "./Composer";
import { ModelHealthBanner } from "./ModelHealth";
import { WorkContext } from "./WorkContext";
import { Icon } from "./Icon";
import { Transcript } from "./Transcript"; import { SideChatMenuItem } from "./SideChat"; import { EngineWarmupLine } from "./EngineWarmup"; import { SelfCheckHost, SelfCheckMenuItem } from "./BotSelfCheck"; import { PassageBar } from "./PassageComment"; import { ExportMenuItems } from "./ChatExport";
import { TaskLanes } from "./TaskLanes"; import { InboxHeadButton } from "./InboxView";
import { FindBar } from "./FindBar";
import { FilePreviewPanel } from "./SpendSkillsFiles";
import { PausedBadge, resumeWidest, setPaused } from "./Pause";
import { SharedBadge } from "./WorkspacesMailVoice";
import { IconButton, Menu, MenuItem, isMac, modKey } from "./ui";
import { ReadAloudChip, ReadAloudMenuItem, useReadAloud } from "./ListenControls";
import { ChatWallpaperDialog, ChatWallpaperLayer, useChatWallpaper } from "./ChatWallpaper";

export function ChatView() {
  const bot = useStore((s) => (s.selectedId ? s.bots[s.selectedId] : undefined));
  const accountId = useStore(s => s.user?.id);
  const thread = useStore((s) => (s.selectedId ? s.threads[s.selectedId] : undefined));
  const live = useStore((s) => (s.selectedId ? s.live[s.selectedId] : undefined)) ?? IDLE_LIVE;
  const headState = operationalState({ pause: bot?.pause, live });
  const detailsOpen = useStore((s) => s.detailsOpen);
  const recording = useStore((s) => (s.selectedId ? s.recordings[s.selectedId] : null));
  const { toggleDetails, openViewer, openBotSettings, resetConversation, showToast, setMobileNav, openModal, openFind } = useStore.getState();
  const finding = useStore((s) => !!s.find && s.find.botId === s.selectedId);
  const [menu, setMenu] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [convs, setConvs] = useState(false); // L146 « Conversations » (Conversations.tsx)
  const t = useT();
  const wallpaper = useChatWallpaper(bot?.id ?? "", thread?.generation ?? bot?.generation ?? 0);
  const missions = useConversationMissions(bot, thread?.generation ?? bot?.generation ?? 0);
  const [surface, setSurface] = useSurface(bot?.id ?? "", missions.length > 0);
  useReadAloud(bot, thread); useEffect(() => trackUnread(useStore.subscribe), []); // L147 « NOUVEAU »
  useEffect(() => { setMenu(false); setConfirmNew(false); setConvs(false); }, [bot?.id]);

  const draftScope = bot ? JSON.stringify([accountId, bot.id, thread?.generation ?? bot.generation]) : "";
  const [typingScope, setTypingScope] = useState("");
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setTypingScope("");
    return () => { if (typingTimer.current) clearTimeout(typingTimer.current); };
  }, [draftScope, surface]);
  const clearTyping = () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    setTypingScope("");
  };
  useEffect(() => {
    const cancel = () => {
      if (!document.hidden) return;
      if (typingTimer.current) clearTimeout(typingTimer.current);
      setTypingScope("");
    };
    document.addEventListener("visibilitychange", cancel);
    return () => document.removeEventListener("visibilitychange", cancel);
  }, []);
  if (!bot) {
    return (
      <section className="main">
        <header className="chat-head">
          <IconButton icon="menu" label={t("common.openMenu")} className="only-mobile" onClick={() => setMobileNav(true)} />
          <span className="chat-head-right">
            <IconButton icon="command" label={t("palette.open")} onClick={() => openModal({ kind: "search" })} />
          </span>
        </header>
        <div className="chat-empty">
          <h2>{t("chat.noBot")}</h2>
          <p>{t("chat.noBotHint")}</p>
          <button type="button" className="btn btn-small" onClick={() => openModal({ kind: "templates" })}><Icon name="star" size={14} /> {t("tpl.open")}</button>
        </div>
      </section>
    );
  }

  const tint = companionAccent(bot); // « Compagnons »: the chat's accent from the companion's colour (lib/colors.ts)
  const close = () => {
    setMenu(false);
    setConfirmNew(false);
  };

  return (
    <section className={`main chat ${tint?.className ?? ""}${wallpaper.value.kind !== "none" && surface === "discussion" ? " has-wallpaper" : ""}`} data-chat-bot={bot.id}
      onInputCapture={e => {
        if (!(e.target instanceof HTMLTextAreaElement) || !e.target.hasAttribute("data-companion-compose")) return;
        if (typingTimer.current) clearTimeout(typingTimer.current);
        setTypingScope(draftScope);
        typingTimer.current = setTimeout(clearTyping, 1200);
      }}
      onBlurCapture={e => { if (e.target instanceof HTMLTextAreaElement && e.target.hasAttribute("data-companion-compose")) clearTyping(); }}
      onSubmitCapture={clearTyping} style={{ ...accentStyle(bot.color, bot.character?.customColor), ...tint?.style }} aria-label={t("chat.with", { name: bot.name })}>
      {surface === "discussion" && <ChatWallpaperLayer key={wallpaper.value.kind} value={wallpaper.value} active />}
      <header className="chat-head">
        <IconButton icon="menu" label={t("common.openMenu")} className="only-mobile" onClick={() => setMobileNav(true)} />
        <div className="menu-wrap chat-head-center">
          <button type="button" className="bot-pill" onClick={() => (menu ? close() : setMenu(true))} aria-haspopup="menu" aria-expanded={menu}>
            <BotAvatar bot={bot} size={24} badge named liveFace typing={typingScope === draftScope} />
            <span className="truncate">{botTitle(bot)}</span>
            <PausedBadge bot={bot} />
            <Icon name="chevronDown" size={14} />
          </button>
          {/* Pixel Close V1 (mockups-claude-design/07-conversations.png): where the agent is, beside its name — its real
              state (lib/agentProfile.ts operationalState), never a made-up « online »; « En pause » is already in the pill. */}
          {bot.kind === "agent" && headState !== "paused" && <span className={`chat-head-state is-${headState}`}><span className="chat-head-dot" aria-hidden="true" />{t(`command.state.${headState}` as Key)}</span>}
          <Menu open={menu} onClose={close} align="center" label={t("chat.actions", { name: bot.name })}>
            <MenuItem
              icon="panel"
              hint={isMac ? "⌘⇧," : "Ctrl+Shift+,"}
              onClick={() => {
                close();
                toggleDetails();
              }}
            >
              {t(detailsOpen ? "chat.hideDetails" : "chat.showDetails")}
            </MenuItem>
            {wallpaper.available && <MenuItem icon="image" onClick={() => {close();wallpaper.show();}}>{wallpaper.labels[0]}</MenuItem>}
            {bot.kind !== "room" && !bot.access && (
              <MenuItem
                icon="monitor"
                onClick={() => {
                  close();
                  openViewer(bot.id);
                }}
              >
                {t("chat.openComputer")}
              </MenuItem>
            )}
            {!bot.access && <MenuItem
              icon="edit"
              danger={confirmNew}
              onClick={() => {
                if (!confirmNew) {
                  setConfirmNew(true);
                  return;
                }
                close();
                resetConversation(bot.id).then(
                  () => showToast(t("chat.started")),
                  (e: unknown) => showToast(e instanceof Error ? e.message : t("chat.startFailed")),
                );
              }}
            >
              {t(confirmNew ? "chat.confirmNew" : "chat.newConversation")}
            </MenuItem>}
            {!bot.access && <MenuItem icon="history" onClick={() => { close(); setConvs(true); }}>{t("c7.conv.menu")}</MenuItem>}<SideChatMenuItem onDone={close} />{/* L146 */}<SelfCheckMenuItem bot={bot} onDone={close} />{/* L153 */}
            <ReadAloudMenuItem bot={bot} onDone={close} />
            <MuteMenuItems bot={bot} onDone={close} />
            <MenuItem
              icon="search"
              onClick={() => {
                close();
                openFind(bot.id);
              }}
            >
              {t("find.inChat")}
            </MenuItem><ExportMenuItems bot={bot} onDone={close} />
            {!bot.access && bot.kind === "agent" && (
              bot.pause
                ? <MenuItem icon="play" onClick={() => { close(); void resumeWidest(bot); }}>{t(bot.pause.by === "all" ? "pause.resumeAll" : bot.pause.by === "section" ? "pause.resumeSection" : "pause.resumeBot")}</MenuItem>
                : <MenuItem icon="pause" onClick={() => { close(); void setPaused({ kind: "bot", bot }, true); }}>{t("pause.pauseBot")}</MenuItem>
            )}
            {!bot.access && <MenuItem
              icon="settings"
              onClick={() => {
                close();
                openBotSettings(bot.id);
              }}
            >
              {t("chat.botSettings")}
            </MenuItem>}
          </Menu>
        </div>
        <span className="chat-head-right">
          <InboxHeadButton />{/* « À valider » on a phone, while something waits */}
          <SharedBadge bot={bot} />
          {bot.kind === "agent" && !bot.access && <TaskLanes bot={bot} live={live} />}
          <ReadAloudChip bot={bot} />
          <CallHeadButton bot={bot} />
          {recording && recording.status !== "error" && (
            <button type="button" className="rec-chip" onClick={() => openViewer(bot.id, { control: true })} title={t("teach.openViewer")}>
              <span className={recording.status === "recording" ? "rec-dot" : "rec-dot is-still"} aria-hidden="true" />
              {t(recording.status === "recording" ? "teach.rec" : recording.status === "processing" ? "teach.processingShort" : "teach.reviewShort")}
            </button>
          )}
          {wallpaper.available && <IconButton icon="image" label={wallpaper.labels[0]} className="chat-wallpaper-btn" active={wallpaper.value.kind !== "none"} onClick={wallpaper.show} />}
          <IconButton icon="command" label={t("palette.open")} title={`${t("palette.open")} (${modKey}K)`} onClick={() => openModal({ kind: "search" })} />
          {!detailsOpen && <IconButton icon="panel" label={t("chat.showDetails")} onClick={() => toggleDetails(true)} />}
        </span>
      </header>
      {bot.kind === "agent" && !bot.access && <WorkContext key={bot.id + ":" + bot.model} bot={bot} />}
      <MissionChip missions={missions} />
      {bot.kind==="agent"&&bot.primary&&!bot.access&&<PrimaryMissionBriefs key={bot.id} botId={bot.id}/>}
      {finding && <FindBar key={bot.id} botId={bot.id} />}
      <PinnedStrip rows={thread?.rows ?? []} />
      {convs && <ConversationsModal bot={bot} onClose={() => setConvs(false)} />}<SelfCheckHost />
      {missions.length > 0 && <SurfaceTabs surface={surface} onChange={setSurface} results={missions[0]?.creationCount ?? 0} />}
      <div className={`chat-body-row chat-discussion${wallpaper.value.kind !== "none" ? " has-wallpaper" : ""}`} hidden={surface !== "discussion"}>
        <Transcript bot={bot} thread={thread} live={live} /><PassageBar bot={bot} />
        <FilePreviewPanel />
      </div>
      {surface !== "discussion" && missions[0] && <SurfaceBody surface={surface} mission={missions[0]} />}
      <CallBar botId={bot.id} />
      {bot.access && !bot.access.canTalk ? (
        <div className="composer-readonly" role="note"><Icon name="eye" size={15} /> {t("ws.readOnly", { owner: bot.access.ownerName })}</div>
      ) : <>{bot.kind === "agent" && !bot.access && <ModelHealthBanner key={bot.id + ":" + bot.model} bot={bot} />}{!bot.access && <EngineWarmupLine key={"w" + bot.id + ":" + bot.model} bot={bot} />/* L145 */}<Composer key={`${bot.id}:${bot.generation}`} bot={bot} live={live} /></>}
      {wallpaper.open && <ChatWallpaperDialog key={JSON.stringify(wallpaper.identity)} identity={wallpaper.identity} onClose={wallpaper.close} onSave={wallpaper.save} onPreview={wallpaper.preview}/>}
    </section>
  );
}
