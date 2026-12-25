/**
 * The team network's stage (its own chunk, loaded by Network.tsx once the page has painted and the section comes
 * near): builds the NetworkEngine over the stage, starts it only while the stage is on screen and the tab shown, lays it
 * out again when the width changes, and is still under reduced motion. Decorative: hidden from screen readers (the
 * feed beside it says what happens, and the mission field is the keyboard way in).
 */
import { useEffect, useRef } from "react";
import { useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { availableMoods, companionLoopSrc, companionSrc, markCompanionLoopMissing, type CompanionMood } from "../character/companion";
import { MODELS, NET_IDS, NET_NAMES, ROLE, logoOf } from "./data";
import { NetworkEngine, type NetFeed, type NetTexts } from "./networkEngine";

const ROLES: Key[] = [ROLE.lead, ROLE.seo, ROLE.calls, ROLE.sales, ROLE.gems, ROLE.support, ROLE.books, ROLE.assistant, ROLE.watch, ROLE.leads, ROLE.social, ROLE.followups];
const n = (k: string, c: number) => Array.from({ length: c }, (_, i) => `${k}${i + 1}` as Key);

export default function NetworkStage({ onFeed, register }: { onFeed: (f: NetFeed) => void; register: (cascade: ((text: string) => void) | null) => void }) {
  const t = useT();
  const still = useReducedMotion();
  const stage = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const texts = useRef<NetTexts | null>(null);
  texts.current = {
    talk: n("lx.net.q", 14).map((q, i) => [t(q), t(`lx.net.a${i + 1}` as Key)]),
    greet: n("lx.net.g", 5).map((k) => t(k)),
    modelHi: (name) => t("lx.net.modelHi", { name }),
    ask: (model) => t("lx.net.ask", { name: model }),
    thanks: (model) => t("lx.net.thanks", { name: model }),
    modelReply: n("lx.net.mr", 3).map((k) => t(k)),
    idea: (name) => t("lx.net.idea", { name }),
    modelSend: n("lx.net.ms", 2).map((k) => t(k)),
    got: n("lx.net.got", 3).map((k) => t(k)),
    takers: n("lx.net.take", 3).map((k) => t(k)),
    gem: (score) => t("lx.net.gem", { n: score }),
    found: (name, score) => t("lx.net.found", { name, n: score }),
    mission: (text) => t("lx.net.mission", { text }),
    tag: (name, role, model) => `${name} · ${role} · ${model}`,
    roles: ROLES.map((k) => t(k)),
    poked: (name) => t("lx.net.poked", { name }),
    thinkWith: (name, model) => t("lx.net.thinkWith", { name, model }),
    shares: (name, text) => t("lx.net.shares", { name, text }),
  };
  const feed = useRef(onFeed);
  feed.current = onFeed;

  useEffect(() => {
    const el = stage.current, s = svg.current;
    if (!el || !s) return;
    const engine = new NetworkEngine(el, s, {
      bots: NET_IDS.map((id, i) => ({ id, name: NET_NAMES[i] })),
      models: MODELS.map((m) => ({ name: m.name, maker: m.maker, logo: logoOf(m), color: m.color })),
      texts: () => texts.current!,
      onFeed: (f) => feed.current(f),
      picture: (img, id, mood) => {
        const draw = (animate: boolean) => {
          const src = (px: 96 | 256) => animate ? companionLoopSrc(id, mood as CompanionMood, px) : companionSrc(id, px);
          img.onerror = animate ? () => { markCompanionLoopMissing(id, mood as CompanionMood); draw(false); } : null;
          img.srcset = `${src(96)} 96w, ${src(256)} 256w`;
          img.src = src(96);
        };
        img.dataset.mood = mood;
        if (still || !img.src) draw(false);
        if (!still) void availableMoods(id).then(moods => {
          if (img.isConnected && img.dataset.mood === mood) draw(moods.includes(mood as CompanionMood));
        });
        return companionSrc(id, 96);
      },
      still,
    });
    engine.layout();
    engine.seed();
    register((text) => engine.cascade(text));
    let onScreen = false;
    const sync = () => { if (onScreen && document.visibilityState === "visible") engine.start(); else engine.stop(); };
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => { onScreen = es.some((e) => e.isIntersecting); sync(); }, { rootMargin: "100px" }) : null;
    io?.observe(el);
    if (!io) { onScreen = true; sync(); }
    document.addEventListener("visibilitychange", sync);
    let wait = 0;
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
      window.clearTimeout(wait);
      wait = window.setTimeout(() => { if (Math.abs(el.getBoundingClientRect().width - engine.width) > 40) engine.layout(); }, 200);
    }) : null;
    ro?.observe(el);
    return () => { register(null); io?.disconnect(); ro?.disconnect(); window.clearTimeout(wait); document.removeEventListener("visibilitychange", sync); engine.destroy(); };
  }, [still, register]);

  return (
    <div ref={stage} className="lx-stage" data-ready="1" aria-hidden="true">
      <svg ref={svg} />
    </div>
  );
}
