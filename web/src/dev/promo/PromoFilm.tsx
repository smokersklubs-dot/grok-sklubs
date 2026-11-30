/**
 * The Sklubot promo film, made in code (dev only): ?dev=promo&mode=h|v|og&lang=fr|en[&t=12.5][&render=1]
 *
 *  - mode=h  1920×1080, mode=v  1080×1920 (vertical cut), mode=og  1200×630 (the Open Graph picture, a still);
 *  - poster=1  no caption line (the posters, scripts/promo/render.mjs --only poster);
 *  - t=…     freezes the film at that second (to look at a frame); without it the film plays in real time;
 *  - render=1  no clock of its own: scripts/promo/render.mjs calls window.__promo.seek(t) for every frame, with
 *    Playwright's fake clock driving the characters' own timers, so each frame is the same on every run.
 *
 * Built from the product itself: the real characters (Character.tsx, families Mascotte, Points and Muse, with the looks
 * of the real team templates), the real approval card (Cards.tsx) and photos of the real screens taken from the dev
 * gallery (scripts/promo/shots.mjs → /promo/shots/). Motion is a pure function of t (motion.ts). No audio track.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { setLocale } from "../../i18n";
import { applyTheme, useStore } from "../../store";
import type { Card, TeamFileLook } from "../../types";
import { Character, type CharacterState } from "../../components/Character";
import { CardView } from "../../components/Cards";
import { Icon, type IconName } from "../../components/Icon";
import { landingData } from "../landingFixtures";
import { fakeBot, GALLERY_BOT_ID } from "../fixtures";
import { COPY, END, S, type Copy, type FilmLang } from "./copy";
import { clamp, countUp, ease, easeInOutCubic, easeInOutSine, easeOutBack, easeOutExpo, life, lin, mix, rise, sceneStyle, wave } from "./motion";
import "./promo.css";

type Mode = "h" | "v" | "og";
const SIZE: Record<Mode, [number, number]> = { h: [1920, 1080], v: [1080, 1920], og: [1200, 630] };

/* ---------- The cast: first bots of the real team templates (server/templates/*.md) ---------- */
const TEMPLATE_BOTS = landingData(false).templates.flatMap((tp) => tp.bots);
const look = (name: string): { name: string; look: TeamFileLook } => {
  const b = TEMPLATE_BOTS.find((x) => x.name === name);
  if (!b) throw new Error(`no template bot ${name}`);
  return { name: b.name, look: b.look };
};
const CAST = { lou: look("Lou"), basile: look("Basile"), noe: look("Noé"), iris: look("Iris"), hector: look("Hector"), paloma: look("Paloma"), ernest: look("Ernest"), capucine: look("Capucine") };
type CastBot = (typeof CAST)[keyof typeof CAST];

function Bot({ b, size, state = "idle", level, style, className }: { b: CastBot; size: number; state?: CharacterState; level?: number; style?: CSSProperties; className?: string }) {
  return (
    <div className={`pf-bot ${className ?? ""}`} style={style}>
      <Character bot={{ shape: b.look.shape ?? "pebble", color: b.look.color ?? "indigo", name: b.name, character: b.look.character }} size={size} state={state} level={level} label={null} />
    </div>
  );
}

/** Kinetic words: each word rises out of a blur, one after the other; `accent` words take the brand colour. */
function Words({ t, words, start, end, stagger = 0.09, accent = [], className = "", dist = 46 }: { t: number; words: string[]; start: number; end?: number; stagger?: number; accent?: number[]; className?: string; dist?: number }) {
  return (
    <span className={`pf-words ${className}`}>
      {words.map((w, i) => (
        <span key={i} className={`pf-word ${accent.includes(i) ? "is-accent" : ""}`} style={rise(t, start + i * stagger, end, dist)}>{w}</span>
      ))}
    </span>
  );
}

/** The burned-in captions (the narration of a film without sound). */
function Captions({ t, c }: { t: number; c: Copy }) {
  const cur = c.captions.find(([a, b]) => t >= a - 0.05 && t <= b + 0.05);
  if (!cur) return null;
  const [a, b, text] = cur;
  const o = life(t, a, b, 0.3, 0.3);
  return <div className="pf-cap" style={{ opacity: o }}><span>{text}</span></div>;
}

/** The "S" mark of the app icon (web/public/icon.svg), its stroke drawn by `draw` (0–1). */
function Mark({ size, draw = 1 }: { size: number; draw?: number }) {
  return (
    <svg className="pf-mark" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <rect x="24" y="24" width="464" height="464" rx="132" fill="#e2552d" />
      <path fill="none" stroke="#fff" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - draw}
        d="M330 186c-14-30-40-46-76-46-46 0-78 24-78 58 0 36 30 48 80 58 52 10 84 24 84 62 0 36-34 62-84 62-40 0-70-18-84-50" />
    </svg>
  );
}

/** A soft cursor that glides between points [time, x, y] and presses at `clicks`. */
function Cursor({ t, path, clicks = [] }: { t: number; path: [number, number, number][]; clicks?: number[] }) {
  if (t < path[0][0] - 0.3 || t > path[path.length - 1][0] + 1.0) return null;
  let x = path[0][1], y = path[0][2];
  for (let i = 1; i < path.length; i++) {
    const [ta, xa, ya] = path[i - 1], [tb, xb, yb] = path[i];
    if (t >= tb) { x = xb; y = yb; continue; }
    if (t > ta) { const p = easeInOutCubic(lin(t, ta, tb)); x = mix(xa, xb, p); y = mix(ya, yb, p); }
    break;
  }
  const press = clicks.reduce((m, c) => Math.max(m, 1 - Math.abs(t - c) / 0.16), 0);
  const ripple = clicks.map((c) => lin(t, c, c + 0.6)).find((p) => p > 0 && p < 1) ?? 0;
  const o = Math.min(ease(t, path[0][0] - 0.3, path[0][0]), 1 - ease(t, path[path.length - 1][0] + 0.55, path[path.length - 1][0] + 1.0));
  return (
    <div className="pf-cursor" style={{ transform: `translate3d(${x}px, ${y}px, 0)`, opacity: o }}>
      {ripple > 0 && <span className="pf-ripple" style={{ transform: `scale(${mix(0.4, 2.4, easeOutExpo(ripple))})`, opacity: 1 - ripple }} />}
      <svg width="34" height="34" viewBox="0 0 24 24" style={{ transform: `scale(${1 - press * 0.18})` }} aria-hidden="true"><path d="M5 3l14 8-6.2 1.6L10 19z" fill="#fff" stroke="#17181b" strokeWidth="1.4" strokeLinejoin="round" /></svg>
    </div>
  );
}

/* ---------- Backdrop: deep ink with two slow glows (ember and indigo) ---------- */
function Backdrop({ t, w, h }: { t: number; w: number; h: number }) {
  const gx = w * (0.3 + 0.08 * Math.sin(t * 0.21)), gy = h * (0.35 + 0.06 * Math.cos(t * 0.17));
  const bx = w * (0.74 + 0.06 * Math.cos(t * 0.19)), by = h * (0.66 + 0.07 * Math.sin(t * 0.23));
  const warm = 0.55 + 0.25 * easeInOutSine(clamp((t - 44) / 4)) - 0.2 * ease(t, 0, 2.5) * (1 - ease(t, 3, 6));
  return (
    <div className="pf-bg" aria-hidden="true">
      <div className="pf-glow is-ember" style={{ left: gx, top: gy, opacity: warm }} />
      <div className="pf-glow is-indigo" style={{ left: bx, top: by }} />
      <div className="pf-vignette" />
    </div>
  );
}

/* ---------- Scenes ---------- */
type P = { t: number; c: Copy; v: boolean; w: number; h: number };

function Intro({ t, c, v }: P) {
  const [a, b] = S.intro;
  const state: CharacterState = t < 1.9 ? "sleeping" : t < 3.4 ? "listening" : "happy";
  const lift = ease(t, 0.2, 1.6, easeOutExpo);
  return (
    <section className="pf-scene pf-intro" style={sceneStyle(t, a - 0.5, b, 0.5)}>
      <div className="pf-intro-lines">
        <p className="pf-h1 is-soft"><Words t={t} words={c.intro1} start={0.35} end={2.75} stagger={0.1} /></p>
        <p className="pf-h1"><Words t={t} words={c.intro2} start={2.85} stagger={0.12} accent={[c.intro2.length - 1]} /></p>
      </div>
      <Bot b={CAST.lou} size={v ? 300 : 250} state={state} className="pf-intro-bot" style={{ opacity: lift, transform: `translateY(${(1 - lift) * 60}px)` }} />
    </section>
  );
}

const TEAM: { b: CastBot; job: [string, string] }[] = [
  { b: CAST.paloma, job: ["Assistante", "Assistant"] },
  { b: CAST.hector, job: ["Prospection", "Sales"] },
  { b: CAST.noe, job: ["Référencement", "SEO"] },
  { b: CAST.lou, job: ["Réseaux sociaux", "Social media"] },
  { b: CAST.iris, job: ["Contenus", "Writing"] },
  { b: CAST.basile, job: ["Service client", "Support"] },
];
const CYCLE: CharacterState[] = ["listening", "thinking", "working", "happy"];

function Team({ t, c, v }: P) {
  const [a, b] = S.team;
  const en = c === COPY.en;
  return (
    <section className="pf-scene pf-team" style={sceneStyle(t, a, b)}>
      <div className="pf-team-head">
        <p className="pf-wordmark" style={rise(t, a + 0.15, b, 50, 0.9)}>{c.teamTitle}</p>
        <p className="pf-h2" style={rise(t, a + 0.45, b, 30)}>{c.teamSub}</p>
      </div>
      <div className="pf-team-row">
        {TEAM.map(({ b: bot, job }, i) => {
          const p = ease(t, a + 0.55 + i * 0.13, a + 1.25 + i * 0.13, easeOutBack);
          const state = t < a + 1.6 + i * 0.13 ? "happy" : CYCLE[Math.floor((t - a) / 1.3 + i) % CYCLE.length];
          const bob = Math.sin((t + i * 0.7) * 1.6) * 6;
          return (
            <div key={bot.name} className="pf-member" style={{ opacity: clamp(p * 1.4), transform: `translateY(${(1 - p) * 120 + bob}px) scale(${mix(0.6, 1, p)})` }}>
              <Bot b={bot} size={v ? 230 : 220} state={state} />
              <p className="pf-member-name">{bot.name}</p>
              <p className="pf-chip">{job[en ? 1 : 0]}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Window({ title, live, children, className = "", style }: { title: string; live?: boolean; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={`pf-window ${className}`} style={style}>
      <div className="pf-window-bar"><span className="pf-window-dots"><i /><i /><i /></span><span className="pf-window-title">{title}</span>{live && <span className="pf-live"><i />LIVE</span>}</div>
      <div className="pf-window-body">{children}</div>
    </div>
  );
}

function Chat({ t, c, v }: P) {
  const [a, b] = S.chat;
  const typed = c.chatAsk.slice(0, Math.floor(c.chatAsk.length * lin(t, a + 0.9, a + 2.6)));
  const sent = t >= a + 2.9;
  const replyP = ease(t, a + 4.3, a + 4.9);
  const cam = easeInOutSine(lin(t, a, b));
  const lou: CharacterState = !sent ? "listening" : t < a + 4.3 ? "thinking" : t < a + 5.6 ? "speaking" : "happy";
  return (
    <section className="pf-scene pf-chat" style={sceneStyle(t, a, b)}>
      <div className="pf-side">
        <p className="pf-h1 is-md"><Words t={t} words={c.chatTitle} start={a + 0.2} end={b} stagger={0.1} accent={[2, 3, 4, 5].slice(0, c.chatTitle.length - 2)} /></p>
      </div>
      <div className="pf-stage-3d">
        <Window title="Sklubot" className="pf-chat-window" style={{ transform: `perspective(2200px) rotateY(${mix(v ? 0 : -9, v ? 0 : -3, cam)}deg) rotateX(${mix(4, 1, cam)}deg) translateY(${mix(30, -10, cam)}px)`, opacity: ease(t, a + 0.1, a + 0.8) }}>
          <img className="pf-shot" src="/promo/shots/chat-light.webp" alt="" style={{ transform: `scale(${mix(1.0, 1.16, cam)}) translate(${mix(0, -4, cam)}%, ${mix(0, -3, cam)}%)` }} />
        </Window>
        <div className="pf-convo" style={{ opacity: ease(t, a + 0.6, a + 1.1), transform: `translateY(${(1 - ease(t, a + 0.6, a + 1.2, easeOutExpo)) * 40}px)` }}>
          {sent && <div className="pf-bubble is-me" style={rise(t, a + 2.9, Infinity, 24, 0.5)}>{c.chatAsk}</div>}
          {sent && (
            <div className="pf-reply" style={rise(t, a + 3.2, Infinity, 24, 0.5)}>
              <Bot b={CAST.lou} size={74} state={lou} />
              <div className="pf-bubble is-bot">
                {replyP < 0.05 ? <span className="pf-dots"><i style={{ opacity: 0.35 + 0.65 * Math.abs(Math.sin(t * 5)) }} /><i style={{ opacity: 0.35 + 0.65 * Math.abs(Math.sin(t * 5 - 0.8)) }} /><i style={{ opacity: 0.35 + 0.65 * Math.abs(Math.sin(t * 5 - 1.6)) }} /></span>
                  : <span style={{ opacity: replyP }}>{c.chatReply}</span>}
              </div>
            </div>
          )}
          <div className="pf-composer">
            <Icon name="plus" size={22} />
            <span className={typed ? "" : "is-placeholder"}>{sent ? "" : typed}{!sent && Math.floor(t * 2.2) % 2 === 0 && <i className="pf-caret" />}</span>
            <span className={`pf-send ${typed.length === c.chatAsk.length && !sent ? "is-ready" : ""}`}><Icon name="arrowUp" size={20} /></span>
          </div>
        </div>
      </div>
    </section>
  );
}

function Computer({ t, c, v }: P) {
  const [a, b] = S.computer;
  const open = ease(t, a + 0.3, a + 1.3, easeOutExpo);
  const url = c.pcUrl.slice(0, Math.floor(c.pcUrl.length * lin(t, a + 1.3, a + 2.0)));
  const block = (k: number) => rise(t, a + 2.2 + k * 0.32, Infinity, 26, 0.6);
  const bars = [0.42, 0.6, 0.53, 0.86];
  const progress = lin(t, a + 1.4, a + 6.6);
  const W = v ? 940 : 1180, H = v ? 860 : 720;
  return (
    <section className="pf-scene pf-pc" style={sceneStyle(t, a, b)}>
      <div className="pf-side">
        <p className="pf-h1 is-md"><Words t={t} words={c.pcTitle} start={a + 0.2} end={b} stagger={0.1} accent={[c.pcTitle.length - 1]} /></p>
        <p className="pf-h3" style={rise(t, a + 0.8, b, 24)}>{c.pcSub}</p>
        <div className="pf-task" style={rise(t, a + 1.2, b, 24)}>
          <Bot b={CAST.lou} size={88} state={progress < 1 ? "working" : "happy"} />
          <div><p>{c.pcTask}</p><span className="pf-bar"><i style={{ width: `${Math.round(progress * 100)}%` }} /></span></div>
        </div>
      </div>
      <Window title={c.pcWindow} live className="pf-pc-window" style={{ width: W, height: H, opacity: clamp(open * 1.5), transform: `perspective(2400px) rotateY(${v ? 0 : mix(-14, -5, open)}deg) scale(${mix(0.55, 1, open)})` }}>
        <div className="pf-desk">
          <div className="pf-browser">
            <div className="pf-urlbar"><Icon name="lock" size={15} /><span>{url}</span></div>
            <div className="pf-page">
              <h3 style={block(0)}>{c.pcPage}</h3>
              <p className="pf-page-sub" style={block(1)}>{c.pcPageSub}</p>
              <div className="pf-kpis">
                {c.pcK.map(([label, n], i) => (
                  <div key={label} className="pf-kpi" style={block(2 + i * 0.6)}><b>{countUp(t, a + 2.9 + i * 0.2, a + 4.2 + i * 0.2, n).toLocaleString(c === COPY.en ? "en-GB" : "fr-FR")}</b><span>{label}</span></div>
                ))}
              </div>
              <div className="pf-chart" style={block(4)}>
                {bars.map((hgt, i) => <i key={i} style={{ height: `${hgt * 100 * ease(t, a + 3.9 + i * 0.18, a + 5.0 + i * 0.18, easeOutExpo)}%` }} />)}
              </div>
            </div>
          </div>
          <div className="pf-dock">
            {(["globe", "terminal", "folder"] as IconName[]).map((n, i) => <span key={n} className={i === 0 ? "is-on" : ""}><Icon name={n} size={20} /></span>)}
          </div>
        </div>
      </Window>
      <Cursor t={t} path={v ? [[a + 2.0, 620, 1080], [a + 3.4, 380, 1260], [a + 5.2, 700, 1420], [a + 6.8, 560, 1240]] : [[a + 2.0, 1500, 360], [a + 3.4, 1100, 560], [a + 5.2, 1440, 760], [a + 6.8, 1260, 520]]} clicks={[a + 3.5, a + 5.3]} />
    </section>
  );
}

function Call({ t, c, v }: P) {
  const [a, b] = S.call;
  const answered = t >= a + 2.1;
  const secs = Math.max(0, Math.floor(t - (a + 2.1)));
  const speak = t >= a + 2.5 && t < a + 5.3;
  const level = speak ? clamp(0.35 + 0.55 * Math.abs(wave(t, 2.3))) : 0;
  return (
    <section className="pf-scene pf-call" style={sceneStyle(t, a, b)}>
      <div className="pf-side">
        <p className="pf-h1 is-md"><Words t={t} words={c.callTitle} start={a + 0.2} end={b} stagger={0.12} accent={[c.callTitle.length - 1]} /></p>
      </div>
      <div className="pf-callcard" style={{ opacity: ease(t, a + 0.3, a + 0.9), transform: `translateY(${(1 - ease(t, a + 0.3, a + 1.1, easeOutExpo)) * 60}px)` }}>
        <div className="pf-call-ring">
          {!answered && [0, 1, 2].map((k) => { const p = ((t - a) * 0.9 + k / 3) % 1; return <span key={k} style={{ transform: `scale(${mix(0.8, 1.9, p)})`, opacity: (1 - p) * 0.5 }} />; })}
          <Bot b={CAST.basile} size={v ? 260 : 230} state={speak ? "speaking" : answered ? "listening" : "happy"} level={level} />
        </div>
        <p className="pf-call-who">{answered ? c.callLive : c.callWho}</p>
        <p className="pf-call-time">{answered ? `00:0${Math.min(9, secs)}` : "Sklubot"}</p>
        <div className="pf-wave" aria-hidden="true">
          {Array.from({ length: 28 }, (_, i) => <i key={i} style={{ height: `${8 + (speak ? 52 * clamp(Math.abs(wave(t * 1.7 + i * 0.13, 1.1, i)) * level * 1.4) : 4)}px` }} />)}
        </div>
        <p className="pf-call-line" style={rise(t, a + 2.7, Infinity, 20)}>{c.callLine}</p>
        <div className="pf-call-actions">
          {answered ? <span className="pf-round is-end"><Icon name="phoneOff" size={26} /></span>
            : <span className="pf-round is-end" style={{ transform: `scale(${1 + 0.05 * Math.sin(t * 9)})` }}><Icon name="phoneOff" size={26} /></span>}
        </div>
      </div>
    </section>
  );
}

const PAY_CARD = (fr: boolean, status: "pending" | "allowed"): Card => ({
  type: "approval", approvalId: `promo_pay_${status}`, status,
  title: fr ? "Payer la facture « Hébergement décembre » : 29 €" : "Pay the “December hosting” invoice: €29",
  detail: fr ? "Montant : 29,00 €\nBénéficiaire : ton hébergeur\nRéférence : FAC-2026-12" : "Amount: €29.00\nPayee: your hosting provider\nReference: INV-2026-12",
  tool: "pay_invoice", source: fr ? "Paiement" : "Payment",
  irreversible: true, irreversibleReason: fr ? "Un paiement envoyé ne se reprend pas." : "A payment cannot be taken back.",
  once: true, outcome: status === "allowed" ? "done" : undefined,
} as Card);

function Safe({ t, c, v }: P) {
  const [a, b] = S.safe;
  const fr = c === COPY.fr;
  const click = a + 3.3;
  const ref = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<[number, number] | null>(null);
  // The cursor aims at the card's real "Autoriser une fois" button (measured once the card is laid out).
  useLayoutEffect(() => {
    if (target || !ref.current || pin < 1) return;
    const btn = ref.current.querySelector<HTMLElement>(".btn-accent");
    const stage = ref.current.closest<HTMLElement>(".pf");
    if (!btn || !stage) return;
    const r = btn.getBoundingClientRect(), s = stage.getBoundingClientRect();
    setTarget([r.left - s.left + r.width * 0.55, r.top - s.top + r.height * 0.55]);
  });
  const done = t >= click + 0.15;
  const pin = ease(t, a + 0.4, a + 1.2, easeOutExpo);
  return (
    <section className="pf-scene pf-safe" style={sceneStyle(t, a, b)}>
      <div className="pf-side">
        <p className="pf-h1 is-md"><Words t={t} words={c.safeTitle} start={a + 0.2} end={b} stagger={0.08} accent={[1]} /></p>
        <p className="pf-h3" style={rise(t, a + 0.9, b, 24)}>{c.safeSub}</p>
        <div className="pf-askbot" style={rise(t, a + 1.1, b, 24)}>
          <Bot b={CAST.hector} size={96} state={done ? "happy" : "waiting"} />
          <div className="pf-icons">{(["lock", "send", "trash"] as IconName[]).map((n) => <span key={n}><Icon name={n} size={22} /></span>)}</div>
        </div>
      </div>
      <div ref={ref} className="pf-card-wrap" style={{ opacity: pin, transform: `translateY(${(1 - pin) * 50}px) scale(${v ? 1.55 : 1.5})` }}>
        <CardView card={PAY_CARD(fr, done ? "allowed" : "pending")} botId={GALLERY_BOT_ID} seq={1} />
      </div>
      {target && <Cursor t={t} path={[[a + 1.6, target[0] + (v ? 220 : 320), target[1] + 260], [click - 0.05, target[0], target[1]]]} clicks={[click]} />}
    </section>
  );
}

const WALL = ["command-light", "today-dark", "board-light", "routine-dark", "meeting-light", "today-light", "command-dark", "board-dark"];
function Wall({ t, c, v }: P) {
  const [a, b] = S.wall;
  const p = easeInOutSine(lin(t, a - 0.5, b + 0.5));
  return (
    <section className="pf-scene pf-wall" style={sceneStyle(t, a, b)}>
      <div className="pf-wall-plane" style={{ transform: `perspective(2600px) rotateX(${v ? 18 : 22}deg) rotateZ(${v ? -12 : -9}deg) translate3d(${mix(v ? 200 : 180, v ? -900 : -620, p)}px, ${mix(60, -60, p)}px, 0)` }}>
        {WALL.map((s, i) => (
          <figure key={s} className="pf-tile" style={{ opacity: ease(t, a + 0.1 + (i % 4) * 0.12, a + 0.8 + (i % 4) * 0.12) }}>
            <img src={`/promo/shots/${s}.webp`} alt="" />
          </figure>
        ))}
      </div>
      <div className="pf-wall-shade" />
      <div className="pf-wall-copy">
        <p className="pf-h1 is-md"><Words t={t} words={c.wallTitle} start={a + 0.4} end={b} stagger={0.1} accent={[c.wallTitle.length - 1]} /></p>
        <p className="pf-h3" style={rise(t, a + 0.9, b, 24)}>{c.wallSub}</p>
        <p className="pf-note" style={rise(t, a + 1.2, b, 16)}>{c.wallNote}</p>
      </div>
    </section>
  );
}

function Free({ t, c, v }: P) {
  const [a, b] = S.free;
  const icons: IconName[] = ["user", "star", "monitor"];
  return (
    <section className="pf-scene pf-free" style={sceneStyle(t, a, b)}>
      <Bot b={CAST.paloma} size={v ? 220 : 210} state="happy" className="pf-peek is-left" style={{ transform: `translateX(${(1 - ease(t, a + 0.3, a + 1.2, easeOutBack)) * -260}px) rotate(${6 * Math.sin(t * 2)}deg)` }} />
      <Bot b={CAST.ernest} size={v ? 200 : 190} state="euphoric" className="pf-peek is-right" style={{ transform: `translateX(${(1 - ease(t, a + 0.5, a + 1.4, easeOutBack)) * 260}px) rotate(${-6 * Math.sin(t * 2 + 1)}deg)` }} />
      <p className="pf-h1"><Words t={t} words={c.freeTitle} start={a + 0.15} end={b} stagger={0.12} accent={[c.freeTitle.length - 1]} /></p>
      <div className="pf-chips">
        {c.freeChips.map((x, i) => <span key={x} className="pf-chip is-big" style={rise(t, a + 0.9 + i * 0.2, b, 24)}><Icon name={icons[i]} size={22} />{x}</span>)}
      </div>
      <p className="pf-note is-free" style={rise(t, a + 1.8, b, 14)}>{c.freeNote}</p>
    </section>
  );
}

function End({ t, c, v }: P) {
  const [a] = S.end;
  const m = ease(t, a + 0.1, a + 1.0, easeOutBack);
  const row = [CAST.paloma, CAST.noe, CAST.lou, CAST.iris, CAST.basile];
  return (
    <section className="pf-scene pf-end" style={{ opacity: ease(t, a - 0.35, a + 0.35) }}>
      <div className="pf-end-brand" style={{ transform: `scale(${mix(0.7, 1, m)})`, opacity: clamp(m * 1.5) }}>
        <Mark size={v ? 150 : 132} draw={ease(t, a + 0.4, a + 1.4, easeInOutCubic)} />
        <span className="pf-end-name">Sklubot</span>
      </div>
      <p className="pf-h2" style={rise(t, a + 0.9, Infinity, 24)}>{c.endTag}</p>
      <p className="pf-url" style={rise(t, a + 1.3, Infinity, 20)}>{c.url}</p>
      <p className="pf-where" style={rise(t, a + 1.6, Infinity, 16)}>{c.endWhere}</p>
      <div className="pf-end-row">
        {row.map((bot, i) => {
          const p = ease(t, a + 1.5 + i * 0.1, a + 2.2 + i * 0.1, easeOutBack);
          return <Bot key={bot.name} b={bot} size={v ? 150 : 118} state="happy" style={{ opacity: clamp(p * 1.5), transform: `translateY(${(1 - p) * 80 + Math.sin(t * 2.4 + i) * 5}px)` }} />;
        })}
      </div>
    </section>
  );
}

/** The Open Graph picture (1200×630): the brand, the promise, the cast, the address. */
function OgCard({ c }: { c: Copy }) {
  const row = [CAST.paloma, CAST.hector, CAST.noe, CAST.lou, CAST.iris, CAST.basile];
  return (
    <section className="pf-scene pf-og">
      <div className="pf-og-copy">
        <div className="pf-end-brand"><Mark size={84} /><span className="pf-end-name">Sklubot</span></div>
        <p className="pf-og-h">{c.teamSub}</p>
        <p className="pf-og-sub">{c === COPY.fr ? "Ils discutent, utilisent leur propre ordinateur, construisent des pages et te répondent à voix haute." : "They chat, use their own computer, build pages and talk with you out loud."}</p>
        <p className="pf-url">{c.url}</p>
      </div>
      <div className="pf-og-cast">{row.map((b, i) => <Bot key={b.name} b={b} size={i % 2 ? 128 : 150} state={i === 3 ? "happy" : "idle"} />)}</div>
    </section>
  );
}

const SCENES: [readonly [number, number], (p: P) => ReactNode][] = [
  [S.intro, (p) => <Intro {...p} />], [S.team, (p) => <Team {...p} />], [S.chat, (p) => <Chat {...p} />], [S.computer, (p) => <Computer {...p} />],
  [S.call, (p) => <Call {...p} />], [S.safe, (p) => <Safe {...p} />], [S.wall, (p) => <Wall {...p} />], [S.free, (p) => <Free {...p} />], [S.end, (p) => <End {...p} />],
];

declare global { interface Window { __promo?: { duration: number; seek: (t: number) => void; ready: boolean } } }

function Film({ mode, lang, start, render, captions }: { mode: Mode; lang: FilmLang; start: number | null; render: boolean; captions: boolean }) {
  const [t, setT] = useState(start ?? 0);
  const [w, h] = SIZE[mode];
  const c = COPY[lang];
  useEffect(() => {
    window.__promo = { duration: END, ready: true, seek: (x: number) => flushSync(() => setT(x)) };
    if (render || start !== null || mode === "og") return;
    let raf = 0;
    const t0 = performance.now();
    const loop = () => { setT(((performance.now() - t0) / 1000) % END); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [render, start, mode]);
  const v = mode === "v";
  const props: P = { t, c, v, w, h };
  return (
    <div className={`pf pf-${mode}`} style={{ width: w, height: h }} lang={lang}>
      <Backdrop t={mode === "og" ? 50 : t} w={w} h={h} />
      {mode === "og" ? <OgCard c={c} /> : SCENES.map(([[a, b], render], i) => (t >= a - 0.6 && t <= b + 0.6 ? <div key={i}>{render(props)}</div> : null))}
      {mode !== "og" && captions && <Captions t={t} c={c} />}
    </div>
  );
}

export function mountPromo(root: HTMLElement): void {
  const p = new URLSearchParams(location.search);
  const mode = (["h", "v", "og"].includes(p.get("mode") ?? "") ? p.get("mode") : "h") as Mode;
  const lang: FilmLang = p.get("lang") === "en" ? "en" : "fr";
  const start = p.has("t") ? Number(p.get("t")) : null;
  document.title = "Sklubot — film (dev)";
  document.documentElement.classList.add("pf-root");
  applyTheme("dark");
  void setLocale(lang);
  // The approval card reads its bot from the store.
  useStore.setState({ bots: { [GALLERY_BOT_ID]: fakeBot({ lang, long: false }, { name: "Hector" }) } });
  createRoot(root).render(<Film mode={mode} lang={lang} start={start} render={p.get("render") === "1"} captions={p.get("poster") !== "1"} />);
}
