/**
 * « Regarde-les travailler »: a big player and the ten scene thumbnails (animated illustrations, said so). The player
 * loads its video only once on screen, plays it muted and inline, moves on to the next scene at the end, and pauses off
 * screen or in a hidden tab; the scene's three steps appear one by one over it. Under reduced motion nothing starts by
 * itself: the poster shows, with the player's controls, and the steps are listed at once.
 */
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { CAST, SCENES, SCENE_FACE, type Scene } from "./data";
import { Companion, Heading, VIDEO_BASE, useInView, usePageVisible, useTimers } from "./kit";

const face = (s: Scene) => CAST[s.who ?? SCENE_FACE[s.name]];

export function VideoWall() {
  const t = useT();
  const reduced = useReducedMotion();
  const video = useRef<HTMLVideoElement>(null);
  const seen = useInView(video, { margin: "200px" });
  const shown = usePageVisible();
  const timers = useTimers();
  const [at, setAt] = useState(0);
  const [steps, setSteps] = useState(0);
  const [progress, setProgress] = useState(0);
  const scene = SCENES[at];
  const who = scene.who ? CAST[scene.who].name : t(scene.whoKey!);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (seen && v.getAttribute("src") !== `${VIDEO_BASE}/${scene.name}.mp4`) { v.src = `${VIDEO_BASE}/${scene.name}.mp4`; setProgress(0); }
    if (seen && shown && !reduced) void v.play().catch(() => undefined);
    else v.pause();
  }, [at, seen, shown, reduced, scene.name]);
  useEffect(() => {
    timers.clear();
    if (reduced) { setSteps(3); return; }
    setSteps(0);
    if (!seen) return;
    [0, 1, 2].forEach((k) => timers.later(() => setSteps(k + 1), 700 + k * 1300));
  }, [at, seen, reduced, timers]);

  return (
    <section id="action" className="lx-sec is-flush" aria-labelledby="lx-action-t">
      <div className="lx-wrap">
        <Heading id="lx-action-t" eyebrow={t("lx.vid.eyebrow")} title={t("lx.vid.title")} grad={t("lx.vid.grad")} lead={t("lx.vid.lead")} />
        <div className="lx-vw ln-reveal">
          <div className="lx-vmain">
            <video ref={video} muted playsInline preload="none" poster={`${VIDEO_BASE}/${scene.name}.jpg`} controls={reduced}
              aria-label={t("lx.vid.alt", { name: who, role: t(scene.role) })}
              onTimeUpdate={(e) => { const v = e.currentTarget; if (v.duration) setProgress(v.currentTime / v.duration); }}
              onEnded={() => setAt((i) => (i + 1) % SCENES.length)} />
            <span className="lx-vtag">{t("lx.vid.tag")}</span>
            <div className="lx-vcap">
              <div className="lx-who"><Companion id={face(scene).id} mood="talk" size={44} /><div><b>{who}</b><small>{t(scene.role)}</small></div></div>
              <ul className="lx-vlog" aria-live="off">{scene.steps.slice(0, steps).map((k) => <li key={k}>✓ {t(k)}</li>)}</ul>
            </div>
          </div>
          <div className="lx-vlist lx-clip" role="group" aria-label={t("lx.vid.pick")}>
            {SCENES.map((s, i) => (
              <button key={s.name} type="button" className={`lx-vt${i === at ? " is-on" : ""}`} aria-pressed={i === at}
                style={i === at ? ({ "--p": `${Math.round(progress * 100)}%` } as React.CSSProperties) : undefined} onClick={() => setAt(i)}>
                <img src={`${VIDEO_BASE}/${s.name}.jpg`} alt="" loading="lazy" decoding="async" width={240} height={180} />
                <span>{t(s.role)}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="lx-fine is-center">{t("lx.vid.note")}</p>
      </div>
    </section>
  );
}
